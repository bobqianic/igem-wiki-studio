import { keepFormatting } from './editing.mjs';
import { sidebarStyleSchema } from './sections.mjs';
import {
  readDesign,
  templateOutline,
  resolvedOutline,
  bounds,
  fonts,
  uploadedId,
  googleId,
  tags,
  slots,
  blockKinds,
  motions,
} from '../shared.mjs';
const text = { type: 'string' },
  flag = { type: 'boolean' },
  num = { type: 'integer', minimum: 0 };
const obj = (properties, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const list = (items) => ({ type: 'array', items });
const choices = (values) => ({ type: 'string', enum: values });
const look = {
  italic: flag,
  underline: flag,
  color: text,
  background: text,
  border: text,
  font: {
    description: 'Installed family name or ID from list_fonts.',
    anyOf: [
      { type: 'string', minLength: 1, maxLength: 64 },
      choices(Object.keys(fonts)),
      { type: 'string', pattern: uploadedId.source },
      { type: 'string', pattern: googleId.source },
    ],
  },
  align: choices(['left', 'center', 'right', 'justify']),
  ...Object.fromEntries(
    Object.entries(bounds)
      .filter(([k]) => !['lineHeight', 'headingSize'].includes(k))
      .map(([k, [minimum, maximum]]) => [
        k,
        { type: 'integer', minimum, maximum },
      ]),
  ),
};
const theme = obj({
  ...look,
  accent: text,
  heading: text,
  headingFont: look.font,
  headingSize: num,
  lineHeight: { type: 'number' },
  sidebar: flag,
  sidebarAppearance: {
    anyOf: [sidebarStyleSchema, { type: 'null' }],
    description:
      'Project-wide default for pages with no local style. Use null for native template styling.',
  },
});
const motion = obj(
  {
    preset: choices(motions),
    duration: { type: 'integer', minimum: 100, maximum: 60000 },
    delay: num,
    trigger: choices(['load', 'hover', 'click', 'view']),
    loop: flag,
  },
  ['preset'],
);
const artwork = obj(
  {
    markup: text,
    css: text,
    javascript: text,
    height: num,
    speed: { type: 'number', minimum: 0, maximum: 5 },
  },
  ['markup'],
);
const angle = { type: 'number', minimum: -360, maximum: 360 };
const box = {
  rotation: angle,
  groupRotation: angle,
  flipX: flag,
  flipY: flag,
  offsetX: { type: 'integer', minimum: -4000, maximum: 4000 },
  offsetY: { type: 'integer', minimum: -4000, maximum: 4000 },
  boxWidth: { type: 'integer', minimum: 1, maximum: 6000 },
  boxHeight: { type: 'integer', minimum: 1, maximum: 60000 },
};
const wordRuns = {
  ...list(
    obj(
      {
        text,
        style: obj({
          font: look.font,
          size: look.size,
          color: text,
          weight: look.weight,
          italic: flag,
          underline: flag,
        }),
      },
      ['text'],
    ),
  ),
  maxItems: 500,
  description:
    'Optional inline formatting. Concatenated run text must equal the corresponding plain text. Use an empty array to reset.',
};
const fraction = { type: 'number', minimum: 0, maximum: 1 };
const part = {
  imageAspect: { type: 'number', exclusiveMinimum: 0, maximum: 10000 },
  imageCrop: {
    anyOf: [
      { type: 'null' },
      obj({ x: fraction, y: fraction, width: fraction, height: fraction }, [
        'x',
        'y',
        'width',
        'height',
      ]),
    ],
    description: 'Fractions of the original image. Use null to clear.',
  },
  textRuns: wordRuns,
  groupId: {
    type: ['string', 'null'],
    description:
      'Members sharing a group ID on this page move and resize together. Set null to ungroup.',
  },
  ...box,
  compactBox: {
    ...obj(box),
    description:
      'Position offsets and dimensions in pixels for canvases up to 760px wide. The outer fields apply on wider canvases.',
  },
  motion,
  artwork,
  text,
  href: text,
  objectLink: text,
  groupLink: text,
  src: text,
  alt: text,
  style: obj(look),
};
const scope = {
  type: 'string',
  description:
    '* for all pages, :content for all except home, or a single page slug.',
};
const target = {
  type: 'string',
  description: 'Stable key from get_template_structure.',
};
const navLink = obj({ id: text, label: text, href: text }, [
  'id',
  'label',
  'href',
]);
const linkImage = {
  linkImage: text,
  linkWidth: { type: 'integer', minimum: 12, maximum: 480 },
};
const rules = list(
  obj(
    {
      ...part,
      scope,
      target,
      order: { type: 'integer' },
      hidden: flag,
      navigation: {
        ...list({
          oneOf: [
            navLink,
            obj({ id: text, label: text, links: list(navLink) }, [
              'id',
              'label',
              'links',
            ]),
          ],
        }),
        description:
          'Ordered header links and dropdowns. Replaces the inherited menu for this scope. Use unique IDs across the entire menu.',
      },
      headerLayout: choices(['template', 'row', 'center', 'reverse']),
      headerGap: { type: 'integer' },
      headerPadding: { type: 'integer' },
      textHeading: text,
      headingRuns: wordRuns,
      headingStyle: obj(look),
      ...linkImage,
      footerLinks: {
        ...list(
          obj(
            {
              id: text,
              text: { type: 'string', maxLength: 200 },
              href: text,
              color: text,
              ...linkImage,
              hidden: flag,
              removed: flag,
            },
            ['id'],
          ),
        ),
        description:
          'On the footerPart footer, list added links for this scope. Use stable IDs, text and href for new links. Include all local entries. More specific scopes override individual fields by ID.',
      },
      footerOrder: {
        ...list(text),
        description:
          'On the footer, list imported action keys and added link IDs in display order. Unlisted links follow.',
      },
      footerRemoved: {
        type: 'boolean',
        description:
          'Remove an imported footerPart action without changing other link keys.',
      },
      footerLayout: choices(['template', 'row', 'stack', 'columns']),
      footerAlign: choices(['start', 'center', 'end']),
      footerGap: { ...num, maximum: 96 },
      footerPadding: { ...num, maximum: 96 },
      footerHeading: {
        type: 'string',
        maxLength: 160,
        description:
          'Heading of a native footerPart copy or contact block. Use text for its body.',
      },
      logoSize: {
        type: 'integer',
        minimum: 16,
        maximum: 96,
        description:
          'Size in pixels for a headerPart or footerPart logo target.',
      },
      tag: choices(tags),
      parent: target,
    },
    ['scope', 'target'],
  ),
);
const capturedStyles = list(
  obj(
    {
      path: text,
      values: { type: 'object', additionalProperties: text },
    },
    ['path', 'values'],
  ),
);
const blocks = list(
  obj(
    {
      ...part,
      id: text,
      kind: choices(blockKinds),
      parent: text,
      canvas: obj(
        {
          x: { type: 'number' },
          y: { type: 'number' },
          w: { type: 'number' },
          h: { type: 'number' },
          family: text,
          leading: { type: 'number' },
          tracking: { type: 'number' },
          uppercase: flag,
          buttonFace: flag,
          styles: capturedStyles,
          keyframes: list(
            obj(
              {
                name: text,
                steps: list(
                  obj(
                    {
                      offset: fraction,
                      values: { type: 'object', additionalProperties: text },
                    },
                    ['offset', 'values'],
                  ),
                ),
              },
              ['name', 'steps'],
            ),
          ),
          runs: list(obj({ text, style: obj(look) }, ['text'])),
        },
        ['x', 'y', 'w', 'h'],
      ),
    },
    ['id', 'kind'],
  ),
);
const component = obj({ id: text, name: text, blocks }, [
  'id',
  'name',
  'blocks',
]);
const placement = obj(
  {
    id: text,
    component: text,
    scope,
    slot: choices(slots),
    target,
    overrides: { type: 'object', additionalProperties: obj(part) },
    hiddenOn: { type: 'object', additionalProperties: list(text) },
  },
  ['id', 'component', 'scope', 'slot'],
);
const placements = list(placement);
const metric = { type: 'number' };
const mounts = list(
  obj(
    {
      page: text,
      source: text,
      parent: text,
      x: metric,
      y: metric,
      w: metric,
      h: metric,
      slot: list(metric),
      baseline: metric,
      styles: capturedStyles,
      size: metric,
      weight: metric,
      family: text,
      leading: metric,
      tracking: metric,
      color: text,
    },
    ['page', 'source', 'parent', 'x', 'y', 'w', 'h'],
  ),
);
const stacking = list(
  obj(
    {
      page: text,
      source: text,
      rank: { type: 'integer', minimum: 1, maximum: 100000 },
      relative: flag,
    },
    ['page', 'source', 'rank'],
  ),
);
const draft = {
  theme,
  rules,
  placements,
  components: list(component),
  mounts,
  stacking,
};
const base = { version: num, page: text, previewOnly: flag };
const tool = (description, properties, required, run, read = false) => ({
  description,
  inputSchema: obj(properties, required),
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
});
export function designTools({
  owner,
  service,
  project,
  link,
  author,
  fail,
  siteData,
  page,
  previewURL,
  getSvg,
  briefs,
}) {
  const request = (args) => {
    // Check and stage synchronously. A second agent cannot slip a conflicting
    // preview between the availability check and registration of this one.
    const stamp = ['preview', 'apply', 'rollback'].includes(args.action)
      ? briefs?.beforeDesignChange(project, link.id, link.mode !== 'template')
      : undefined;
    return service.run(
      project,
      owner ?? 'mcp:' + link.id,
      author,
      args,
      stamp,
      undefined,
      link.mode === 'template',
    );
  };
  const read = () => {
    const state = request({ action: 'read' });
    if (link.mode !== 'template') return state;
    const pending = service.pending(project, link.id);
    if (!pending) return state;
    const candidate = service.find(project, 'mcp:' + link.id, pending.token);
    if (candidate.conflicts?.length)
      throw fail(
        409,
        'This proposal is stale and contains overlapping edits. Open it in Studio to compare changes before continuing.',
      );
    return {
      ...state,
      draftExpires: pending.expires,
      draftSavedAt: pending.updatedAt,
      design: structuredClone(candidate.design),
    };
  };
  function original(version) {
    const s = read();
    if (version === s.version) return structuredClone(s.design);
    if (s.draftSavedAt)
      throw fail(409, 'The draft changed. Read get_template_structure again.');
    return readDesign(project.designRevision(version));
  }
  function edit(args, kind) {
    const design = original(args.version);
    const p = page(args.page || 'home');
    if (kind === 'theme') {
      if (!args.theme) throw fail(400, 'Provide a theme patch.');
      design.theme = { ...(args.replace ? {} : design.theme), ...args.theme };
    } else if (kind === 'create' || kind === 'update') {
      const i = design.components.findIndex((c) => c.id === args.component?.id);
      if (!args.component || i >= 0 === (kind === 'create'))
        throw fail(
          400,
          'Choose a unique ID to create a component or an existing ID to update.',
        );
      if (i >= 0) design.components[i] = args.component;
      else design.components.push(args.component);
      if (args.placement) design.placements.push(args.placement);
    } else {
      for (const field of Object.keys(draft))
        if (Object.hasOwn(args, field)) design[field] = args[field];
      if (args.rule) {
        const r = keepFormatting(design, args.rule);
        if (!r.scope || !r.target)
          throw fail(400, 'Provide rule.scope and rule.target.');
        const i = design.rules.findIndex(
          (o) => o.scope === r.scope && o.target === r.target,
        );
        if (i < 0) design.rules.push(r);
        else {
          const prior = design.rules[i];
          for (const key of ['style', 'headingStyle']) {
            if (
              r[key] &&
              typeof r[key] === 'object' &&
              !Array.isArray(r[key]) &&
              Object.keys(r[key]).length
            )
              r[key] = { ...prior[key], ...r[key] };
          }
          design.rules[i] = { ...prior, ...r };
        }
      }
    }
    const result = request({
      action: 'preview',
      version: args.version,
      design,
    });
    if (kind === 'preview' || args.previewOnly || link.mode === 'template')
      return {
        ...result,
        previewURL:
          previewURL(p) + '&draft=' + encodeURIComponent(result.token),
        note:
          link.mode === 'template'
            ? 'Preview staged for review in the template editor. The owner applies it.'
            : 'Private link. Apply with apply_template_changes and the same version and token.',
      };
    return request({
      action: 'apply',
      version: result.version,
      token: result.token,
    });
  }
  const change = { ...base, ...draft, rule: rules.items };
  function visualEdit(args, field) {
    const { version, previewOnly, scope, target, page, reset } = args;
    const initial = original(version);
    const props = initial.rules.find(
      (r) => r.scope === scope && r.target === target,
    );
    if (reset) {
      const rules = initial.rules.flatMap((r) => {
        if (r.scope !== scope || r.target !== target) return [r];
        delete r[field];
        return Object.keys(r).length === 2 ? [] : [r];
      });
      if (!props) throw fail(400, 'Choose an existing override.');
      return edit({ version, page, previewOnly, rules }, 'save');
    }
    if (!args[field]) throw fail(400, 'Provide ' + field + ' or reset.');
    return edit(
      {
        version,
        page,
        previewOnly,
        rule: { scope, target, [field]: args[field] },
      },
      'save',
    );
  }
  return {
    get_template_artwork: tool(
      'Read the active SVG or interactive HTML block, its JavaScript and CSS. Use a target from get_template_structure. Editing a bundled graphic creates a project override.',
      { page: text, target },
      ['target'],
      (args) => {
        const slug = page(args.page || 'home'),
          s = read();
        const item = resolvedOutline(
          templateOutline(siteData(), slug),
          s.design,
          slug,
        ).find((n) => n.key === args.target);
        if (!item) throw fail(400, 'Choose an element on this page.');
        const artwork =
          item.override?.artwork ||
          item.artwork ||
          getSvg(item.override?.src || item.src);
        if (!artwork)
          throw fail(
            400,
            'Choose an SVG, uploaded SVG override or custom HTML element.',
          );
        return {
          version: s.version,
          page: slug,
          target: args.target,
          artwork,
          motion: item.override?.motion,
        };
      },
      true,
    ),
    update_template_artwork: tool(
      'Replace an entire SVG or HTML visual including its CSS and custom JavaScript. Read get_template_artwork first to keep existing behavior. Scripts run inside a self-contained sandbox with root as the container. Use previewOnly to stage or reset to restore the original.',
      { ...base, target, scope, artwork, reset: flag },
      ['version', 'scope', 'target'],
      (a) => visualEdit(a, 'artwork'),
    ),
    update_template_animation: tool(
      'Set an animation on a layer or element. Duration and delay are in milliseconds. Use reset to remove the override. Use previewOnly to stage.',
      { ...base, target, scope, motion, reset: flag },
      ['version', 'scope', 'target'],
      (a) => visualEdit(a, 'motion'),
    ),
    get_template_structure: tool(
      'Read editable template design, version, stable element keys, history and a page tree. Use a layer ID to narrow the tree. Scope * applies on matching pages. Text overrides retain original field bindings underneath. Use get_template_artwork on hasArtwork targets. Colors are #RRGGBB. Use parent to group children after their stack or columns block.',
      { page: text, layer: text, revision: num },
      [],
      (a) => {
        const slug = page(a.page || 'home'),
          s = read();
        if (a.revision !== undefined)
          s.design = request({
            action: 'revision',
            revision: a.revision,
          }).design;
        const tree = resolvedOutline(
          templateOutline(siteData(), slug),
          s.design,
          slug,
        );
        const compact = tree.map(({ artwork, ...item }) => ({
          ...item,
          ...(artwork || item.override?.artwork || item.src?.endsWith('.svg')
            ? { hasArtwork: true }
            : {}),
        }));
        return {
          ...s,
          page: slug,
          tree: a.layer
            ? compact.filter(
                (n) => n.key === a.layer || n.key.startsWith(a.layer + ':'),
              )
            : compact,
        };
      },
      true,
    ),
    update_theme: tool(
      'Patch global typography, colors, width, sidebar and spacing. Set theme.sidebarAppearance to a card or minimal style for all inheriting pages or null to use template defaults. Set replace to reset unspecified properties. Use previewOnly to stage without saving.',
      { ...base, theme, replace: flag },
      ['version', 'theme'],
      (a) => edit(a, 'theme'),
    ),
    update_template: tool(
      'Patch an element rule or replace supplied design sections. Non-empty style and headingStyle patches preserve other properties. Pass an empty style object to clear it. Omitted sections stay unchanged. Array fields are full replacements. Use rules to move, restyle, hide, relabel or reparent elements. Use placements to insert or remove linked components. Canvas mounts keep the original source key or placementId/blockId and set parent to a container key or empty string for the page. Coordinates are relative to the parent. Use stacking for page-local paint order with the same source IDs, positive rank (higher is in front) and relative true for static flow elements. Set previewOnly to stage.',
      change,
      ['version'],
      (a) => edit(a, 'save'),
    ),
    create_component: tool(
      'Create a reusable component from ordered blocks. Use kind svg or widget with artwork containing markup, optional css, javascript and height. Add motion to animate any block. Create this component and optionally insert a first linked instance. Place children after their parent. Use previewOnly to stage.',
      { ...base, component, placement },
      ['version', 'component'],
      (a) => edit(a, 'create'),
    ),
    update_component: tool(
      'Replace a component by ID across all its placements. Keep stable block IDs for instance overrides. Use previewOnly to stage.',
      { ...base, component },
      ['version', 'component'],
      (a) => edit(a, 'update'),
    ),
    preview_changes: tool(
      'Stage template changes. Private proposals are saved on the server until approved or discarded. Ordinary apply tokens last ten minutes. Use the returned private URL for visual review. Supplied arrays and theme replace their existing sections. The rule property patches a single element.',
      change,
      ['version'],
      (a) => edit(a, 'preview'),
    ),
    apply_template_changes: tool(
      'Apply the exact template preview. Rejected if the project changed or the preview belongs to another link.',
      { version: num, token: text },
      ['version', 'token'],
      (a) => request({ action: 'apply', version: a.version, token: a.token }),
    ),
    rollback_changes: tool(
      'Restore a design revision from get_template_structure.history as a new version, preserving page content.',
      { version: num, revision: num },
      ['version', 'revision'],
      (a) =>
        request({
          action: 'rollback',
          version: a.version,
          revision: a.revision,
        }),
    ),
  };
}
