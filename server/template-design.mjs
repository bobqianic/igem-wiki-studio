import { Script } from 'node:vm';
import { createHash, randomUUID } from 'node:crypto';
import {
  mergeDesign,
  sameSnapshot,
  DESIGN,
  checkArt,
  emptyDesign,
  validateDesign,
  templateOutline,
  canContain,
  matchesScope,
  linkAllowed,
  pageRules,
} from './shared.mjs';
import { transaction } from './document-store.mjs';
import { installHistoryCompression, unpackHistory } from './project-storage.mjs';

const dataForMerge = (p) => () =>
  Object.fromEntries(
    Object.entries(p.snapshot()).map(([id, value]) => [id, { value }]),
  );

export function createTemplateDesign({ db, live, fail }) {
  db.exec(`CREATE TABLE IF NOT EXISTS studio_design_history (
 project_id TEXT NOT NULL, version INTEGER NOT NULL, value TEXT NOT NULL,
 author TEXT NOT NULL, saved INTEGER NOT NULL, PRIMARY KEY(project_id,version))`);
  installHistoryCompression(db,'studio_design_history');
  const previous = db.prepare(
    'SELECT version,author,saved FROM studio_design_history WHERE project_id=? ORDER BY version DESC LIMIT 30',
  );
  const revision = db.prepare(
    'SELECT value FROM studio_design_history WHERE project_id=? AND version=?',
  );
  const record = db.prepare(
    'INSERT OR REPLACE INTO studio_design_history VALUES(?,?,?,?,?)',
  );
  const trim = db.prepare(
    'DELETE FROM studio_design_history WHERE project_id=? AND version<=?',
  );
  // Review-only proposals survive restarts. Ordinary editor preview tokens
  // and direct-write MCP clients keep the short-lived apply protocol.
  db.exec(
    'CREATE TABLE IF NOT EXISTS studio_mcp_design_proposals (project TEXT NOT NULL, link TEXT NOT NULL, token TEXT UNIQUE NOT NULL, base TEXT NOT NULL, design TEXT NOT NULL, stamp INTEGER, updated INTEGER NOT NULL, PRIMARY KEY(project, link))',
  );
  if (
    !db
      .prepare('PRAGMA table_info(studio_mcp_design_proposals)')
      .all()
      .some((c) => c.name === 'original')
  )
    db.exec('ALTER TABLE studio_mcp_design_proposals ADD COLUMN original TEXT');
  const saved = db.prepare(
    'SELECT token, base, stamp, updated FROM studio_mcp_design_proposals WHERE project=? AND link=?',
  );
  const snapshot = db.prepare(
    'SELECT * FROM studio_mcp_design_proposals WHERE project=? AND link=? AND token=?',
  );
  const previews = new Map();
  const current = (p) =>
    p.select.get(DESIGN) || { value: '', version: 0, author: '' };
  const fingerprint = (p) =>
    createHash('sha256')
      .update(
        JSON.stringify(
          p.rows
            .all()
            .map((r) => [r.id, r.version])
            .sort(),
        ),
      )
      .digest('hex');
  const parse = (value) =>
    value ? validateDesign(JSON.parse(value)) : emptyDesign();
  function state(p) {
    if (!p.templateId) throw fail(400, 'Choose an active template project.');
    const row = current(p);
    return {
      version: row.version,
      design: parse(row.value),
      history: previous.all(p.id),
    };
  }
  function historical(p, v) {
    if (!Number.isSafeInteger(v) || v < 0)
      throw fail(400, 'Choose a saved revision.');
    const item = revision.get(p.id, v);
    if (!item)
      throw fail(404, 'That template revision is no longer available.');
    return parse(unpackHistory(item.value));
  }
  function validate(p, design, old) {
    try {
      validateDesign(design);
      for (const item of [
        ...design.rules,
        ...design.components.flatMap((c) => c.blocks),
        ...design.placements.flatMap((p) => Object.values(p.overrides || {})),
      ]) {
        if (item.artwork?.javascript)
          try {
            // Syntax only. Never evaluate project scripts on the server.
            new Script(item.artwork.javascript);
          } catch (e) {
            throw Error('Check your JavaScript. ' + e.message);
          }
      }
    } catch (error) {
      throw fail(400, error.message);
    }
    const paths = p.destinations(),
      pages = [...paths].map((s) => s.slice(1) || 'home');
    const originalRules = new Set(old.rules.map((r) => JSON.stringify(r)));
    const changed = design.rules.filter(
      (r) => !originalRules.has(JSON.stringify(r)),
    );
    const removed = old.rules.filter(
      (r) =>
        !design.rules.some((o) => o.scope === r.scope && o.target === r.target),
    );
    const positions = design.placements.filter(
      (r) =>
        !old.placements.some((o) => JSON.stringify(o) === JSON.stringify(r)),
    );
    const affected = new Set();
    const changedComponents = new Set(
      [...design.components, ...old.components]
        .map((c) => c.id)
        .filter(
          (id) =>
            JSON.stringify(design.components.find((c) => c.id === id)) !==
            JSON.stringify(old.components.find((c) => c.id === id)),
        ),
    );
    for (const p of design.placements)
      if (changedComponents.has(p.component) && !positions.includes(p))
        positions.push(p);
    const data = Object.fromEntries(
      Object.entries(p.snapshot()).map(([id, value]) => [id, { value }]),
    );
    const cache = new Map();
    function outline(page) {
      if (!cache.has(page))
        cache.set(
          page,
          new Map(templateOutline(data, page, design).map((i) => [i.key, i])),
        );
      return cache.get(page);
    }
    function canvasObject(key, index, rules, page) {
      if (!key.includes('/')) {
        const item = index.get(key);
        if (
          !item ||
          item.headerPart ||
          item.footerPart ||
          ['header', 'footer'].includes(item.region)
        )
          return;
        return {
          locked: item.locked,
          container: canContain(item.tag) || item.tag === 'layer',
          parent: rules.get(key)?.parent || item.parent,
        };
      }
      const [instance, id] = key.split('/');
      const place = design.placements.find(
        (v) => v.id === instance && matchesScope(v.scope, page),
      );
      const block = design.components
        .find((c) => c.id === place?.component)
        ?.blocks.find((b) => b.id === id);
      if (!block) return;
      return {
        locked: place.target && index.get(place.target)?.locked,
        container: ['stack', 'columns'].includes(block.kind),
        parent: block.parent
          ? instance + '/' + block.parent
          : place.slot === 'inside'
            ? place.target
            : undefined,
      };
    }
    const oldLevels = new Map(
      (old.stacking ?? []).map((r) => [r.page + '/' + r.source, r]),
    );
    const levelRules = new Map();
    for (const row of design.stacking ?? []) {
      const key = row.page + '/' + row.source;
      const before = oldLevels.get(key);
      oldLevels.delete(key);
      if (before?.rank === row.rank && before.relative === row.relative)
        continue;
      if (!pages.includes(row.page))
        throw fail(400, 'Choose an existing page for layer order.');
      if (!levelRules.has(row.page))
        levelRules.set(row.page, pageRules(design, row.page));
      const obj = canvasObject(
        row.source,
        outline(row.page),
        levelRules.get(row.page),
        row.page,
      );
      if (!obj)
        throw fail(400, 'Choose an editable object to change layer order.');
      if (obj.locked)
        throw fail(409, 'Unlock the frame before changing layer order.');
      affected.add(row.page);
    }
    for (const row of oldLevels.values())
      if (pages.includes(row.page)) affected.add(row.page);
    // Canvas moves are page-specific, including moves of shared placements.
    // Check the complete path through native and component parents before saving.
    const previous = new Set((old.mounts || []).map((m) => JSON.stringify(m)));
    const current = new Set(
      (design.mounts || []).map((m) => JSON.stringify(m)),
    );
    for (const m of old.mounts || [])
      if (!current.has(JSON.stringify(m)) && pages.includes(m.page))
        affected.add(m.page);
    for (const m of design.mounts || []) {
      if (previous.has(JSON.stringify(m))) continue;
      const { page, source, parent } = m;
      if (!pages.includes(page))
        throw fail(400, 'Choose an existing page for the move.');
      const index = outline(page);
      const rules = pageRules(design, page);
      const moved = new Map(
        design.mounts
          .filter((v) => v.page === page)
          .map((v) => [v.source, v.parent]),
      );
      const lookup = (key) => canvasObject(key, index, rules, page);
      const original = lookup(source),
        dest = parent && lookup(parent);
      if (!original || (parent && !dest?.container))
        throw fail(
          400,
          'Choose an editable object and a valid destination frame.',
        );
      if (original.locked || dest?.locked)
        throw fail(409, 'Unlock the frame before moving objects.');
      const seen = new Set([source]);
      for (let at = parent; at; at = moved.get(at) ?? lookup(at)?.parent) {
        if (seen.has(at) || seen.size > 100)
          throw fail(400, 'A frame cannot contain itself.');
        seen.add(at);
      }
      affected.add(page);
    }
    for (const item of [...changed, ...positions, ...removed]) {
      const restoring = removed.includes(item);
      let matched = false;
      for (const page of pages) {
        if (!matchesScope(item.scope, page)) continue;
        if (!item.target) {
          matched = true;
          affected.add(page);
          continue;
        }
        const index = outline(page),
          target = index.get(item.target);
        if (!target) continue;
        if (item.artwork && !restoring)
          try {
            checkArt(item, target.tag);
          } catch (e) {
            throw fail(400, e.message);
          }
        if (target.locked)
          throw fail(
            409,
            'Unlock ' + target.label + ' on ' + page + ' before editing it.',
          );
        if (item.parent && !canContain(index.get(item.parent)?.tag))
          throw fail(400, 'Choose a container in this section.');
        if (item.parent) {
          const rules = pageRules(design, page),
            seen = new Set([item.target]);
          let key = item.parent;
          while (key) {
            if (seen.has(key) || seen.size > 90)
              throw fail(
                400,
                'The template would contain a circular or excessively deep group.',
              );
            seen.add(key);
            key = rules.get(key)?.parent || index.get(key)?.parent;
          }
        }
        if (item.slot === 'inside' && target.depth && !canContain(target.tag))
          throw fail(400, 'Choose a container for this component.');
        if (
          (item.text !== undefined || item.textRuns !== undefined) &&
          target.text === undefined
        )
          throw fail(400, 'Choose a text element to change its words.');
        if (item.href !== undefined && target.href === undefined)
          throw fail(400, 'Choose a link or button.');
        if (
          ['navigation', 'headerLayout', 'headerGap', 'headerPadding'].some(
            (k) => item[k] !== undefined,
          ) &&
          target.headerPart !== 'header'
        )
          throw fail(
            400,
            'Choose the header container for navigation or layout.',
          );
        if (
          (item.textHeading !== undefined ||
            item.headingRuns !== undefined ||
            item.headingStyle !== undefined) &&
          target.textHeading === undefined
        )
          throw fail(400, 'Choose a text block with a heading.');
        if (
          (item.linkImage !== undefined || item.linkWidth !== undefined) &&
          target.footerPart !== 'action'
        )
          throw fail(400, 'Choose a footer link for the image.');
        if (item.footerRemoved !== undefined && target.footerPart !== 'action')
          throw fail(400, 'Choose a footer link to remove.');
        if (
          [
            'footerLinks',
            'footerOrder',
            'footerLayout',
            'footerAlign',
            'footerGap',
            'footerPadding',
          ].some((k) => item[k] !== undefined) &&
          target.footerPart !== 'footer'
        )
          throw fail(400, 'Choose the footer container for links and layout.');
        if (
          item.footerHeading !== undefined &&
          !['contact', 'copy'].includes(target.footerPart)
        )
          throw fail(400, 'Choose a footer text or contact block.');
        if (
          item.logoSize !== undefined &&
          target.headerPart !== 'logo' &&
          target.footerPart !== 'logo'
        )
          throw fail(
            400,
            'Choose a header logo or footer logo to change its size.',
          );
        if (item.src !== undefined && target.src === undefined)
          throw fail(400, 'Choose an image.');
        matched = true;
        affected.add(page);
      }
      if (!matched && !restoring)
        throw fail(
          400,
          'No matching page or element for ' +
            (item.target || item.scope) +
            '. Refresh the template structure.',
        );
    }
    for (const item of [
      ...changed,
      ...design.components.flatMap((c) => c.blocks),
      ...design.placements.flatMap((i) => Object.values(i.overrides || {})),
    ]) {
      for (const itemNav of item.navigation || [])
        for (const link of itemNav.links || [itemNav])
          if (!linkAllowed(link.href, paths))
            throw fail(
              400,
              'This navigation link is invalid or its page does not exist.',
            );
      for (const link of item.footerLinks || [])
        if (link.href !== undefined && !linkAllowed(link.href, paths))
          throw fail(
            400,
            'This footer link is invalid or its page does not exist.',
          );
      if (item.href && !linkAllowed(item.href, paths))
        throw fail(400, 'This link is invalid or its page does not exist.');
    }
    const { sidebarAppearance: beforeIndex, ...oldTheme } = old.theme;
    const { sidebarAppearance: afterIndex, ...nextTheme } = design.theme;
    if (JSON.stringify(oldTheme) !== JSON.stringify(nextTheme))
      pages.forEach((page) => affected.add(page));
    else if (JSON.stringify(beforeIndex) !== JSON.stringify(afterIndex)) {
      for (const slug of pages) {
        const layout = JSON.parse(data['layout:' + slug]?.value || '{}');
        if (
          !layout.pageIndex?.appearance &&
          (layout.pageIndex?.visible ??
            design.theme.sidebar ??
            layout.sidebar ??
            true)
        )
          affected.add(slug);
      }
    }
    for (const placement of [...old.placements, ...design.placements]) {
      if (
        changedComponents.has(placement.component) ||
        !design.placements.some(
          (v) => JSON.stringify(v) === JSON.stringify(placement),
        )
      )
        pages
          .filter((page) => matchesScope(placement.scope, page))
          .forEach((page) => affected.add(page));
    }
    return [...affected];
  }
  function find(p, owner, token, review) {
    const row =
      owner.startsWith('mcp:') &&
      typeof token === 'string' &&
      snapshot.get(p.id, owner.slice(4), token);
    const candidate = row
      ? {
          project: p.id,
          owner,
          base: row.base,
          design: JSON.parse(row.design),
          briefStamp: row.stamp ?? undefined,
        }
      : previews.get(token);
    if (
      !candidate ||
      candidate.project !== p.id ||
      candidate.owner !== owner ||
      candidate.expires <= Date.now()
    )
      throw fail(409, 'Preview expired. Preview the changes again.');
    if (row && row.base !== fingerprint(p)) {
      const conflicts = [];
      const live = state(p).design;
      const design = row.original
        ? mergeDesign(
            JSON.parse(row.original),
            live,
            candidate.design,
            conflicts,
            dataForMerge(p),false,review,
          )
        : candidate.design;
      if (!row.original)
        conflicts.push('Older proposal without a base snapshot');
      return { ...candidate, design, conflicts };
    }
    if (candidate.base !== fingerprint(p))
      throw fail(
        409,
        'Project changed after preview. Refresh and review the latest template.',
      );
    return candidate;
  }
  function run(
    p,
    owner,
    author,
    request,
    briefStamp,
    reviewGuard,
    persist = false,
  ) {
    if (!request || typeof request !== 'object')
      throw fail(400, 'Choose a template action.');
    const { action, token } = request;
    const s = state(p);
    let version = request.version;
    let merged;
    // A preview can be rebuilt from the caller's exact base. An apply token
    // still authorizes only the specific version that was actually reviewed.
    if (action === 'preview' && version !== s.version && !reviewGuard) {
      const base = parse(p.designRevision(version));
      const conflicts = [];
      merged = mergeDesign(
        base,
        s.design,
        request.design,
        conflicts,
        dataForMerge(p),
      );
      if (conflicts.length)
        throw Object.assign(fail(
          409,
          'Conflict. Template properties changed: ' +
            conflicts.slice(0, 8).join(', ') +
            '. Read the latest design.',
        ),{directEdit:{kind:'design',base,desired:request.design}});
      version = s.version;
    }
    if (action === 'read') return s;
    if (action === 'revision')
      return { design: historical(p, request.revision) };
    if (version !== s.version)
      throw fail(
        409,
        'The template has changed. Reload the latest revision before saving.',
      );
    if (action === 'preview') {
      reviewGuard?.();
      const design = merged ?? request.design;
      const affected = validate(p, design, s.design);
      const id = randomUUID();
      if (persist && owner.startsWith('mcp:')) {
        const updatedAt = Date.now();
        db.prepare(
          'INSERT OR REPLACE INTO studio_mcp_design_proposals (project,link,token,base,design,stamp,updated,original) VALUES (?,?,?,?,?,?,?,?)',
        ).run(
          p.id,
          owner.slice(4),
          id,
          fingerprint(p),
          JSON.stringify(design),
          briefStamp ?? null,
          updatedAt,
          JSON.stringify(s.design),
        );
        return { token: id, expires: null, updatedAt, version, affected };
      }
      const expires = Date.now() + 10 * 60 * 1000;
      for (const [key, item] of previews)
        if (item.expires <= Date.now()) previews.delete(key);
      while (previews.size >= 64) previews.delete(previews.keys().next().value);
      previews.set(id, {
        project: p.id,
        owner,
        design: structuredClone(design),
        expires,
        base: fingerprint(p),
        briefStamp,
        reviewGuard,
        source: reviewGuard && request.proposalSource,
      });
      return {
        token: id,
        expires,
        version,
        affected,
        ...(merged ? { design: merged } : {}),
      };
    }
    if (action !== 'apply' && action !== 'rollback')
      throw fail(400, 'Unknown template action.');
    const next = transaction(db, () => {
      const row = current(p);
      if (row.version !== version)
        throw fail(409, 'The template changed. Refresh before applying.');
      const proposal = action === 'apply' ? find(p, owner, token) : null;
      proposal?.reviewGuard?.();
      const design = proposal
        ? proposal.design
        : historical(p, request.revision);
      validate(p, design, s.design);
      // A repeated restore or identical save must not consume a history slot.
      // Still consume an approved proposal and enforce its version and guards.
      if (!sameSnapshot(design, s.design)) {
        const value = JSON.stringify(design);
        const change = row.version
          ? p.update.run(value, author, DESIGN, version)
          : p.insert.run(DESIGN, value, author);
        if (!change.changes) throw fail(409, 'Template version conflict.');
        record.run(
          p.id,
          version,
          row.value,
          row.author || 'Original template',
          Date.now(),
        );
        trim.run(p.id, version - 30);
      }
      if (proposal?.source)
        db.prepare(
          'DELETE FROM studio_mcp_design_proposals WHERE project=? AND link=? AND token=?',
        ).run(p.id, proposal.source.link, proposal.source.id);
      return state(p);
    });
    if (next.version === version) {
      if (action === 'apply') previews.delete(token);
      return next;
    }
    // Every preview of this project is based on the revision we just replaced.
    for (const [key, item] of previews)
      if (item.project === p.id) previews.delete(key);
    live.changed(p.id, [DESIGN], '');
    return next;
  }
  // Template assistants propose a draft. Only the signed-in owner can import
  // it and perform the ordinary review and apply flow with a fresh token.
  function pending(project, link) {
    const row = saved.get(project.id, link);
    if (row)
      return {
        stale: row.base !== fingerprint(project),
        token: row.token,
        expires: null,
        updatedAt: row.updated,
        briefStamp: row.stamp ?? undefined,
      };
    for (const [token, item] of [...previews].reverse()) {
      if (
        item.project === project.id &&
        item.owner === 'mcp:' + link &&
        item.expires > Date.now() &&
        item.base === fingerprint(project)
      )
        return { token, expires: item.expires, briefStamp: item.briefStamp };
    }
    return null;
  }
  function clearPending(projectId, link) {
    db.prepare(
      'DELETE FROM studio_mcp_design_proposals WHERE project=? AND link=?',
    ).run(projectId, link);
    clearPreviews(projectId, link);
  }
  function clearPreviews(projectId, link) {
    for (const [key, item] of previews)
      if (
        item.project === projectId &&
        (item.owner === 'mcp:' + link ||
          item.owner.startsWith('direct:' + link + ':'))
      )
        previews.delete(key);
  }
  function remember(p, row) {
    record.run(
      p.id,
      row.version,
      row.value,
      row.author || 'Original template',
      Date.now(),
    );
    trim.run(p.id, row.version - 30);
  }
  return {
    state,
    validate,
    run,
    find,
    pending,
    clearPending,
    clearPreviews,
    remember,
  };
}
