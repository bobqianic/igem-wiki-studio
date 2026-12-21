import { mergeField } from '../snapshot-merge.mjs';
import {
  sameSnapshot,
  readDesign,
  pageRules,
  reconcileEdits,
  nodeLocked,
  templateOutline,
} from '../shared.mjs';

export const str = { type: 'string' },
  bool = { type: 'boolean' },
  version = { type: 'integer', minimum: 0 };
export const choice = (...values) => ({ type: 'string', enum: values });
export const object = (properties, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
export function tool(description, properties, required, run, read = false) {
  return {
    description,
    inputSchema: object(properties, required),
    run,
    ...(read
      ? {
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        }
      : {}),
  };
}
const reconcile = (prev, patch) => {
  for (const [key, runs] of [
    ['text', 'textRuns'],
    ['textHeading', 'headingRuns'],
  ])
    if (
      typeof patch[key] === 'string' &&
      prev?.[runs]?.length &&
      patch[runs] === undefined
    )
      patch[runs] = reconcileEdits(prev[runs], patch[key]);
  return patch;
};
function references(n, field, out = [], path = '0') {
  if (!n || typeof n !== 'object') return out;
  if (n.f === field) out.push(path.slice(0, path.lastIndexOf('.')));
  else
    n.c?.forEach((child, i) => references(child, field, out, path + '.' + i));
  return out;
}
// A base value must never be reported as a visible edit when a design
// rule masks it. Keep identical text-run reconciliation to the canvas.
export function bindEdits({
  tools,
  project,
  link,
  fail,
  siteData,
  templateLayers,
  page,
  readLayout,
  writeLayout,
  node,
  seen,
  author,
  restorePage,
  designService,
  briefs,
  live,
}) {
  const state = () => {
    const row = project.select.get('site:design');
    return { design: readDesign(row?.value), version: row?.version || 0 };
  };
  // Page links never receive a general-purpose design tool. The only patches
  // here are derived from previously authorized fields on this exact page.
  function saveOverride(args, slug, s, rule) {
    if (args.designVersion === undefined)
      throw fail(
        409,
        'A formatted field needs designVersion from get_page as well as ifVersion. Refresh both versions.',
      );
    if (!link.page)
      return tools.update_template.run({
        version: s.version,
        page: slug,
        rule,
      });
    if (slug !== link.page || rule.scope !== slug || !designService)
      throw fail(
        403,
        'Ask a whole-project editor to change this shared design.',
      );
    const design = structuredClone(s.design);
    const index = design.rules.findIndex(
      (r) => r.scope === slug && r.target === rule.target,
    );
    if (index < 0) design.rules.push(rule);
    else design.rules[index] = { ...design.rules[index], ...rule };
    const owner = 'scoped:' + link.id;
    briefs?.beforeDesignChange(project, link.id, true);
    const preview = designService.run(project, owner, author, {
      action: 'preview',
      version: s.version,
      design,
    });
    return designService.run(project, owner, author, {
      action: 'apply',
      version: s.version,
      token: preview.token,
    });
  }
  // Reconstruct both sides of a visible text edit, including the inherited
  // value when the other editor just created the first override.
  function overrideEdit(s, slug, rule, original, patch) {
    if (!rule || rule.scope !== slug || !patch) return;
    const base = structuredClone(s.design);
    const row = base.rules.find(
      (r) => r.scope === slug && r.target === rule.target,
    );
    if (!row) return;
    Object.assign(row, reconcile(row, { ...original }));
    const desired = structuredClone(base);
    Object.assign(
      desired.rules.find((r) => r.scope === slug && r.target === rule.target),
      reconcile(row, { ...patch }),
    );
    return { kind: 'design', base, desired, page: slug, target: rule.target };
  }
  const fields = (n) => ({
    objectLink: 'objectLink',
    ...(n.kind === 'text'
      ? { body: 'text', title: 'textHeading' }
      : n.kind === 'image'
        ? {
            src: 'src',
            alt: 'alt',
            imageCrop: 'imageCrop',
            imageAspect: 'imageAspect',
          }
        : n.kind === 'button'
          ? { linkLabel: 'text', linkTo: 'href' }
          : {}),
  });
  const get = tools.get_page.run;
  tools.get_page.run = (args) => {
    const result = get(args),
      s = state(),
      rules = pageRules(s.design, args.page);
    result.designVersion = s.version;
    // Page titles and summaries are not necessarily displayed in a template layer.
    const defaults = project.defaults();
    result.pageFields = ['title', 'summary'].flatMap((key) => {
      const fieldId = args.page + ':' + key;
      if (!Object.hasOwn(defaults, fieldId)) return [];
      const row = project.select.get(fieldId);
      return [
        {
          fieldId,
          value: row?.value ?? defaults[fieldId],
          version: row?.version ?? 0,
        },
      ];
    });
    const bound = new Map();
    if ([...rules.values()].some((r) => r.text !== undefined))
      for (const item of templateOutline(siteData(), args.page)) {
        const rule = rules.get(item.key);
        if (item.fields?.length === 1 && rule?.text !== undefined)
          bound.set(item.fields[0], rule);
      }
    for (const n of result.sections) {
      for (const text of n.texts || []) {
        const active = bound.get(text.fieldId);
        if (active)
          Object.assign(text, {
            baseValue: text.value,
            value: active.text,
            designTarget: active.target,
            designVersion: s.version,
          });
      }
      const r = rules.get(n.id);
      if (!r) continue;
      if (r.groupId && r.groupLink) n.groupLink = r.groupLink;
      for (const [key, prop] of Object.entries(fields(n)))
        if (r[prop] !== undefined) {
          (n.baseValues ??= {})[key] = n[key];
          n[key] = r[prop];
        }
    }
    return result;
  };
  if (link.mode === 'readonly') return;
  const update = tools.update_section.run;
  for (const t of [tools.update_section, tools.update_text]) {
    const source =
      t === tools.update_text
        ? 'field version in texts or pageFields'
        : 'page version';
    t.description +=
      ' Required on every edit: ifVersion (' +
      source +
      ') and designVersion from get_page. Independent properties and distinct text or code ranges merge automatically. If pending_review returns a proposalId, direct the owner to AI proposals in Studio and do not retry. For other conflicts, read the named property again.';
    t.inputSchema.properties.ifVersion = {
      ...version,
      description: source + ' from get_page',
    };
    t.inputSchema.properties.designVersion = version;
    t.inputSchema.required.push('ifVersion', 'designVersion');
  }
  const requireRevisions = (a) => {
    if (
      ![a.ifVersion, a.designVersion].every(
        (n) => Number.isSafeInteger(n) && n >= 0,
      )
    )
      throw fail(
        409,
        'Conflict. Both ifVersion and designVersion from get_page are required. Read the current content before editing.',
      );
  };
  tools.update_section.run = (args) => {
    const slug = page(args.page),
      saved = readLayout(project, slug),
      s = state();
    requireRevisions(args);
    if (
      args.ifVersion !== saved.version &&
      !saved.layout.nodes.some((node) => node.id === args.id)
    )
      throw fail(
        409,
        'The object changed or was deleted. Read get_page again.',
      );
    const n = node(saved.layout, args.id);
    const original =
      saved.version === args.ifVersion
        ? n
        : node(readLayout(project, slug, args.ifVersion).layout, n.id);
    const r = pageRules(s.design, slug).get(n.id);
    const prior =
      args.designVersion === s.version
        ? r
        : pageRules(
            readDesign(project.designRevision(args.designVersion)),
            slug,
          ).get(n.id);
    const changes = { ...args.changes };
    const offer = () => {
      const mapping = fields(n),
        patch = {},
        previous = {};
      for (const [key, value] of Object.entries(args.changes ?? {})) {
        if (!Object.hasOwn(mapping, key) || typeof value !== 'string') return;
        patch[mapping[key]] = value;
        previous[mapping[key]] = prior?.[mapping[key]] ?? original[key];
      }
      return overrideEdit(s, slug, r, previous, patch);
    };
    for (const [field, value] of Object.entries(args.changes ?? {})) {
      const prop = fields(n)[field];
      if (!prop) continue;
      // A design override and the underlying layout can both supply the
      // visible value. Compare that field across both storage locations.
      const before = prior?.[prop] ?? original[field],
        now = r?.[prop] ?? n[field];
      if (
        ['text', 'textHeading', 'alt'].includes(prop) &&
        typeof value === 'string' &&
        typeof before === 'string' &&
        typeof now === 'string'
      ) {
        // Plain layout edits are merged by writeLayout. For a visible design
        // override merge against the visible text, then patch the live rule.
        if (r?.[prop] !== undefined || prior?.[prop] !== undefined)
          changes[field] = mergeField(
            before,
            now,
            value,
            n.id + '/' + field,
            fail,
            offer,
          );
        continue;
      }
      if (!sameSnapshot(before, now) && !sameSnapshot(now, value)) {
        if (r?.[prop] === undefined && prior?.[prop] === undefined) continue;
        throw Object.assign(
          fail(
            409,
            'Conflict. The page changed at ' +
              n.id +
              '/' +
              field +
              '. Read get_page again.',
          ),
          { directEdit: offer() },
        );
      }
    }
    if (
      args.changes &&
      typeof args.changes === 'object' &&
      !Array.isArray(args.changes)
    )
      args = { ...args, changes };
    if (
      !r ||
      !args.changes ||
      typeof args.changes !== 'object' ||
      Array.isArray(args.changes)
    )
      return update(args);
    if (nodeLocked(saved.layout, n.id))
      throw fail(423, 'That section is locked in Studio.');
    const mapping = fields(n),
      entries = Object.entries(args.changes);
    if (
      n.kind === 'html' &&
      r.artwork &&
      entries.some(([k]) => ['html', 'css', 'javascript'].includes(k))
    )
      throw fail(
        409,
        link.page
          ? 'Ask a whole-project editor to update the artwork.'
          : 'The visible code is controlled by an artwork override. Use update_template_artwork.',
      );
    if (
      !entries.some(
        ([k]) => Object.hasOwn(mapping, k) && r[mapping[k]] !== undefined,
      )
    )
      return update(args);
    if (
      (!tools.update_template && !link.page) ||
      !entries.every(
        ([k, v]) =>
          Object.hasOwn(mapping, k) &&
          (typeof v === 'string' || k === 'imageCrop' || k === 'imageAspect'),
      )
    )
      throw fail(
        409,
        link.page
          ? 'Update one formatted field at a time or ask a whole-project editor.'
          : 'A design override controls this field. Edit it separately with update_template using the same page and target.',
      );
    const patch = Object.fromEntries(entries.map(([k, v]) => [mapping[k], v]));
    const result = saveOverride(
      args,
      slug,
      s,
      reconcile(r, { target: n.id, scope: slug, ...patch }),
    );
    seen(slug, n.id, n.name);
    return {
      ok: true,
      id: n.id,
      designVersion: result.version,
      updated: 'design',
    };
  };
  const text = tools.update_text.run;
  tools.update_text.run = (args) => {
    const slug = page(args.page),
      s = state(),
      rules = pageRules(s.design, slug);
    requireRevisions(args);
    const prior =
      args.designVersion === s.version
        ? rules
        : pageRules(
            readDesign(project.designRevision(args.designVersion)),
            slug,
          );
    if ((!rules.size && !prior.size) || typeof args.fieldId !== 'string')
      return text(args);
    const found = [];
    const check = (key) => {
      const r = rules.get(key);
      if (prior.get(key)?.text !== undefined && r?.text === undefined)
        throw fail(
          409,
          'Conflict. Design changed at ' +
            key +
            '/text. The override was removed. Read get_page again.',
        );
      if (r?.text !== undefined) found.push(r);
    };
    for (const l of templateLayers(project, slug)) {
      for (const path of references(l.ast, args.fieldId)) {
        let key = l.id + ':' + path;
        while (key.includes(':')) {
          check(key);
          key = key.includes('.') ? key.slice(0, key.lastIndexOf('.')) : l.id;
        }
      }
    }
    const candidates = templateOutline(siteData(), slug).filter((x) =>
      x.fields?.includes(args.fieldId),
    );
    for (const item of candidates) check(item.key);
    if (!found.length) return text(args);
    const target = found[0].target,
      item = candidates.find((x) => x.key === target);
    if (
      (!tools.update_template && !link.page) ||
      !item ||
      item.fields.length !== 1 ||
      new Set(found.map((r) => r.target)).size !== 1
    )
      throw fail(
        409,
        link.page
          ? 'Ask a whole-project editor to update this shared formatted field.'
          : 'A formatted override controls this text. Use update_template on ' +
              target +
              ' with the complete visible text.',
      );
    if (typeof args.value !== 'string' || args.value.length > 2000)
      throw fail(400, 'Text must be at most 2000 characters.');
    const original = project.textRevision(args.fieldId, args.ifVersion);
    const visible = mergeField(
      prior.get(target)?.text ?? original,
      found[0].text,
      args.value,
      target + '/text',
      fail,
      (base, desired) =>
        overrideEdit(s, slug, found[0], { text: base }, { text: desired }),
    );
    if (visible.length > 2000)
      throw fail(400, 'The merged text exceeds 2000 characters.');
    if (link.page) {
      const layout = readLayout(project, slug).layout;
      const layer = layout.nodes.find(
        (n) => target === n.id || target.startsWith(n.id + ':'),
      );
      if (!layer || nodeLocked(layout, layer.id))
        throw fail(423, 'The target layer is locked or unavailable.');
    }
    const result = saveOverride(
      args,
      slug,
      s,
      reconcile(found[0], { target, scope: slug, text: visible }),
    );
    return {
      ok: true,
      fieldId: args.fieldId,
      value: visible,
      updated: 'design',
      designVersion: result.version,
    };
  };
  const guard = (a, fn) => {
    const slug = page(a.page);
    if (!Number.isSafeInteger(a.ifVersion) || a.ifVersion < 0)
      throw fail(409, 'Pass ifVersion from get_page.');
    writeLayout(slug, fn, a.ifVersion);
    seen(slug, a.id);
    return { ok: true, version: readLayout(project, slug).version };
  };
  tools.set_page_layout = tool(
    'Change page content width and section gap. Use get_page.version.',
    {
      page: str,
      ifVersion: version,
      width: choice('full', 'reading'),
      gap: { type: 'integer', minimum: 0, maximum: 80 },
    },
    ['page', 'ifVersion'],
    (a) =>
      guard(a, (layout) => {
        if (
          (a.width !== undefined && !['full', 'reading'].includes(a.width)) ||
          (a.gap !== undefined &&
            (!Number.isInteger(a.gap) || a.gap < 0 || a.gap > 80))
        )
          throw fail(400, 'Use full or reading and an integer gap of 0 to 80.');
        return {
          ...layout,
          width: a.width ?? layout.width,
          gap: a.gap ?? layout.gap,
        };
      }),
  );
  if (link.page) return;
  tools.set_layer_lock = tool(
    'Explicitly lock or unlock a layer. An ancestor lock takes precedence.',
    { page: str, id: str, locked: bool, ifVersion: version },
    ['page', 'id', 'locked', 'ifVersion'],
    (a) =>
      guard(a, (layout) => {
        const target = node(layout, a.id);
        if (
          typeof a.locked !== 'boolean' ||
          (target.parentId && nodeLocked(layout, target.parentId))
        )
          throw fail(409, 'Choose a lock state and unlock the parent first.');
        return {
          ...layout,
          nodes: layout.nodes.map((n) =>
            n === target ? { ...n, locked: a.locked } : n,
          ),
        };
      }),
  );
  tools.list_removed_pages = tool(
    'List page Trash, including saved custom pages and removed template pages.',
    {},
    [],
    () => ({
      pages: [
        ...new Set([
          ...project.removedPages(),
          ...project.trash().map((t) => t.slug),
        ]),
      ],
      trash: project.trash(),
    }),
    true,
  );
  tools.restore_page = tool(
    'Restore the latest saved page including content and design. Use original to reset a built-in page instead.',
    { slug: str, original: bool },
    ['slug'],
    ({ slug, original }) => {
      const x = restorePage(project, slug, author, !original);
      live.changed(project.id, x.ids, '');
      return { ok: true, slug };
    },
  );
}
export function keepFormatting(design, rule) {
  const previous = pageRules(design, rule.scope).get(rule.target);
  return reconcile(previous, rule);
}
