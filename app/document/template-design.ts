import { designFonts, resolveFont } from '../studio-fonts';
import { safeMoveValue, validMoveStyle, type MoveStyle } from './move-style';
import { validImageFrame, type ImageFrame } from './image-frame';
import { validSidebarAppearance, type SidebarAppearance } from './schema';
import { safeLink } from '../link-url';
import { artworkMedia, isMediaPreview, isTicketedMedia, containsMediaTicket } from '../frame-references';
export const DESIGN = 'site:design';
export const designLimit = 512 * 1024;
export const fonts = designFonts;
export const tags = [
  'div',
  'section',
  'article',
  'span',
  'p',
  'strong',
  'em',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'small',
  'li',
  'ul',
  'ol',
] as const;
export const blockKinds = [
  'heading',
  'text',
  'button',
  'image',
  'divider',
  'stack',
  'columns',
  'quote',
  'spacer',
  'svg',
  'widget',
] as const;
export const slots = [
  'top',
  'start',
  'end',
  'bottom',
  'before',
  'after',
  'inside',
] as const;
export type Look = {
  color?: string;
  background?: string;
  font?: string;
  size?: number;
  weight?: number;
  italic?: boolean;
  underline?: boolean;
  align?: string;
  gap?: number;
  padding?: number;
  margin?: number;
  radius?: number;
  maxWidth?: number;
  columns?: number;
  border?: string;
};
export type WordStyle = Pick<Look, 'font' | 'size' | 'weight' | 'color' | 'italic' | 'underline'>;
export type TextRun = {text:string; style?:WordStyle};
export type Theme = Look & {
  accent?: string;
  heading?: string;
  headingFont?: string;
  headingSize?: number;
  sidebar?: boolean;
  sidebarAppearance?: SidebarAppearance | null;
  lineHeight?: number;
};
export const motions = [
  'none',
  'fade',
  'rise',
  'slide',
  'zoom',
  'float',
  'pulse',
  'spin',
  'bounce',
] as const;
export type Motion = {
  preset: (typeof motions)[number];
  duration?: number;
  delay?: number;
  trigger?: 'load' | 'hover' | 'click' | 'view';
  loop?: boolean;
};
export type Artwork = {
  markup: string;
  css?: string;
  javascript?: string;
  height?: number;
  speed?: number;
};
export type BoxGeometry = {
  rotation?: number;
  flipX?: boolean;
  flipY?: boolean;
  // Orientation of the shared bounding frame after a multiple selection turns.
  groupRotation?: number;
  offsetX?: number;
  offsetY?: number;
  boxWidth?: number;
  boxHeight?: number;
};
export type Part = BoxGeometry &
  ImageFrame & {
    groupId?: string | null;
    /** A group destination temporarily takes precedence over each member's link. */
    groupLink?: string;
    objectLink?: string;
    compactBox?: BoxGeometry;
    motion?: Motion;
    artwork?: Artwork;
    text?: string;
    textRuns?: TextRun[];
    src?: string;
    alt?: string;
    href?: string;
    style?: Look;
  };
// Both moved objects and independent copies keep checked paint and text
// properties. Content and behavior stay in the editable component model.
export type CanvasBox = {
  x: number;
  y: number;
  w: number;
  h: number;
  family?: string;
  leading?: number;
  tracking?: number;
  uppercase?: boolean;
  buttonFace?: boolean;
  keyframes?: {
    name: string;
    steps: { offset: number; values: Record<string, string> }[];
  }[];
  styles?: MoveStyle[];
  runs?: { text: string; style?: Look }[];
};
export function hasBox(part?: Part) {
  return part &&
    (part.rotation ||
      part.flipX ||
      part.flipY ||
      part.compactBox ||
      part.offsetX !== undefined ||
      part.offsetY !== undefined ||
      part.boxWidth ||
      part.boxHeight)
    ? '1'
    : undefined;
}
export type Tile = Part & {
  canvas?: CanvasBox;
  id: string;
  kind: (typeof blockKinds)[number];
  parent?: string;
};
export type Component = { id: string; name: string; blocks: Tile[] };
export type Placement = {
  id: string;
  component: string;
  scope: string;
  slot: (typeof slots)[number];
  target?: string;
  overrides?: Record<string, Part>;
  hiddenOn?: Record<string, string[]>;
};
// Added links merge by ID across scopes. Imported links keep their original
// element keys and rules, even when the footer displays them in another order.
export type NavLink = { id: string; label: string; href: string };
export type NavEntry =
  | NavLink
  | { id: string; label: string; links: NavLink[] };
export const headerLayouts = ['template', 'row', 'center', 'reverse'] as const;
type LinkImage = { linkImage?: string; linkWidth?: number };
export type FooterLink = LinkImage & {
  id: string;
  text?: string;
  href?: string;
  hidden?: boolean;
  removed?: boolean;
  color?: string;
};
export const footerLayouts = ['template', 'row', 'stack', 'columns'] as const;
export type Rule = Part &
  LinkImage & {
    navigation?: NavEntry[];
    headerLayout?: (typeof headerLayouts)[number];
    headerGap?: number;
    headerPadding?: number;
    textHeading?: string;
    headingRuns?: TextRun[];
    headingStyle?: Look;
    footerLinks?: FooterLink[];
    footerOrder?: string[];
    footerRemoved?: boolean;
    footerLayout?: (typeof footerLayouts)[number];
    footerAlign?: 'start' | 'center' | 'end';
    footerGap?: number;
    footerPadding?: number;
    logoSize?: number;
    footerHeading?: string;
    target: string;
    scope: string;
    hidden?: boolean;
    tag?: string;
    order?: number;
    parent?: string;
  };
// A page-local canvas move references the original element. A block key is
// qualified by its placement ID, so editing one instance cannot move others.
export type CanvasMount = {
  page: string;
  source: string;
  parent: string; // empty means the page itself
  x: number;
  y: number;
  w: number;
  h: number;
  // Reserve the original flow slot so other frames stay put on drop.
  slot?: number[];
  baseline?: number;
  styles?: MoveStyle[];
  family?: string;
  size?: number;
  weight?: number;
  leading?: number;
  tracking?: number;
  color?: string;
};
// Paint order is page-specific, independent of layout and reading order.
// IDs match canvas mounts, including placement/block for shared components.
export type CanvasLevel = {
  page: string;
  source: string;
  rank: number;
  relative?: boolean;
};
export type Design = {
  stacking?: CanvasLevel[];
  mounts?: CanvasMount[];
  schema: 1;
  theme: Theme;
  rules: Rule[];
  components: Component[];
  placements: Placement[];
};
export const emptyDesign = (): Design => ({
  schema: 1,
  theme: {},
  rules: [],
  components: [],
  placements: [],
});
export const matchesScope = (scope: string, page: string) =>
  scope === '*' || scope === page || (scope === ':content' && page !== 'home');
export const scopePriority = (s: string) =>
  s === '*' ? 0 : s === ':content' ? 1 : 2;
export function pageRules(d: Design, page: string) {
  const result = new Map<string, Rule>();
  for (const rule of d.rules
    .filter((r) => matchesScope(r.scope, page))
    .sort((a, b) => scopePriority(a.scope) - scopePriority(b.scope))) {
    const old = result.get(rule.target);
    const combined =
      old?.footerLinks && rule.footerLinks
        ? new Map(old.footerLinks.map((l) => [l.id, l]))
        : undefined;
    if (combined)
      for (const l of rule.footerLinks!)
        combined.set(l.id, { ...combined.get(l.id), ...l });
    result.set(rule.target, {
      ...old,
      ...rule,
      ...(combined ? { footerLinks: [...combined.values()] } : {}),
      ...(rule.compactBox
        ? { compactBox: { ...old?.compactBox, ...rule.compactBox } }
        : {}),
      ...(rule.headingStyle
        ? { headingStyle: { ...old?.headingStyle, ...rule.headingStyle } }
        : {}),
      style: { ...old?.style, ...rule.style },
    });
  }
  return result;
}
const color = /^#[\da-f]{6}$/i;
const ident = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/;
const target = /^[a-zA-Z0-9_-]{1,160}(?::0(?:\.\d{1,5}){0,85})?$/;
const own = (o: object, s: string) => Object.hasOwn(o, s);
function check(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new Error(msg);
}
function object(v: unknown, allowed: string[]) {
  check(
    v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      Object.keys(v).every((k) => allowed.includes(k)),
    'Unexpected setting. Check the available design properties.',
  );
}
function string(v: unknown, max: number) {
  return typeof v === 'string' && v.length <= max;
}
function unique(rows: { id: string }[], max: number) {
  check(Array.isArray(rows) && rows.length <= max, 'Too many design entries.');
  const ids = new Set<string>();
  for (const r of rows) {
    check(
      r &&
        typeof r.id === 'string' &&
        ident.test(r.id) &&
        !ids.has(r.id) &&
        !['constructor', 'prototype', '__proto__'].includes(r.id),
      'Give each item a unique ID using letters, digits, underscores or dashes.',
    );
    ids.add(r.id);
  }
  return ids;
}
function validateScope(s: string) {
  check(
    typeof s === 'string' &&
      (s === '*' || s === ':content' || /^[a-z][a-z0-9-]{0,59}$/.test(s)),
    'Use *, :content, or a page slug for scope.',
  );
}
export const bounds: Record<string, [number, number]> = {
  size: [8, 168],
  weight: [100, 900],
  gap: [0, 180],
  padding: [0, 200],
  margin: [0, 200],
  radius: [0, 200],
  maxWidth: [80, 3000],
  columns: [1, 6],
  headingSize: [10, 180],
  lineHeight: [1, 3],
};
const lookKeys = [
  'color',
  'background',
  'font',
  'size',
  'weight',
  'italic',
  'underline',
  'align',
  'gap',
  'padding',
  'margin',
  'radius',
  'maxWidth',
  'columns',
  'border',
];
function validateLook(style: Theme, theme = false) {
  object(
    style,
    theme
      ? [
          ...lookKeys,
          'accent',
          'heading',
          'headingFont',
          'headingSize',
          'sidebar',
          'sidebarAppearance',
          'lineHeight',
        ]
      : lookKeys,
  );
  for (const [key, v] of Object.entries(style)) {
    if (own(bounds, key)) {
      const [min, max] = bounds[key];
      check(
        typeof v === 'number' &&
          Number.isFinite(v) &&
          v >= min &&
          v <= max &&
          (key === 'lineHeight' || Number.isInteger(v)),
        key + ' must be between ' + min + ' and ' + max + '.',
      );
    } else if (key === 'italic' || key === 'underline')
      check(typeof v === 'boolean', 'Invalid text format.');
    else if (key === 'sidebarAppearance') {
      check(v === null || validSidebarAppearance(v), 'Invalid sidebar style.');
    } else if (key === 'sidebar')
      check(typeof v === 'boolean', 'Invalid sidebar.');
    else if (key === 'font' || key === 'headingFont')
      check(typeof v === 'string' && !!resolveFont(v), 'Choose a listed font.');
    else if (key === 'align')
      check(
        typeof v === 'string' &&
          ['left', 'right', 'center', 'justify'].includes(v),
        'Choose a text alignment.',
      );
    else
      check(
        typeof v === 'string' && color.test(v),
        'Use six-digit hex colors.',
      );
  }
}
const boxKeys = [
  'offsetX',
  'offsetY',
  'boxWidth',
  'boxHeight',
  'rotation',
  'groupRotation',
  'flipX',
  'flipY',
];
// A flow container can span an entire long-form page, especially on phones.
export const maxBoxHeight = 60000;
function validateBox(box: BoxGeometry) {
  for (const angle of [box.rotation, box.groupRotation])
    if (angle !== undefined)
      check(
        Number.isFinite(angle) && Math.abs(angle) <= 360,
        'Choose a rotation between -360 and 360 degrees.',
      );
  for (const flip of [box.flipX, box.flipY])
    if (flip !== undefined)
      check(typeof flip === 'boolean', 'Invalid flip setting.');
  for (const n of [box.offsetX, box.offsetY])
    if (n !== undefined)
      check(
        Number.isInteger(n) && Math.abs(n) <= 4000,
        'Move the element within 4000 px of its original position.',
      );
  for (const [name, n, limit] of [
    ['width', box.boxWidth, 6000],
    ['height', box.boxHeight, maxBoxHeight],
  ] as const)
    if (n !== undefined)
      check(
        Number.isInteger(n) && n >= 1 && n <= limit,
        'Set the ' + name + ' between 1 and ' + limit + ' pixels.',
      );
}
const partKeys = [
  ...boxKeys,
  'imageCrop',
  'imageAspect',
  'groupId',
  'groupLink',
  'objectLink',
  'compactBox',
  'motion',
  'artwork',
  'text',
  'textRuns',
  'src',
  'alt',
  'href',
  'style',
];
export function validateRuns(runs: TextRun[], limit: number) {
  check(Array.isArray(runs) && runs.length <= 500, 'Too many text styles.');
  let length = 0;
  for (const run of runs) {
    object(run, ['text', 'style']);
    check(string(run.text, limit), 'Invalid formatted text.');
    length += run.text.length;
    if (run.style !== undefined) {
      object(run.style, ['font', 'size', 'weight', 'color', 'italic', 'underline']);
      validateLook(run.style);
    }
  }
  check(length <= limit, 'Formatted text exceeds its length limit.');
}
function validatePart(p: Part) {
  if (p.textRuns !== undefined) validateRuns(p.textRuns, 12000);
  check(validImageFrame(p), 'Invalid image crop or frame ratio.');
  if (p.groupId !== undefined && p.groupId !== null)
    check(
      typeof p.groupId === 'string' && ident.test(p.groupId),
      'Invalid canvas group ID.',
    );
  validateBox(p);
  if (p.compactBox !== undefined) {
    object(p.compactBox, boxKeys);
    validateBox(p.compactBox);
  }
  if (p.motion !== undefined) {
    const m = p.motion;
    object(m, ['preset', 'duration', 'delay', 'loop', 'trigger']);
    check(motions.includes(m.preset), 'Choose an animation preset.');
    if (m.trigger !== undefined)
      check(
        ['load', 'hover', 'click', 'view'].includes(m.trigger),
        'Invalid animation trigger.',
      );
    if (m.loop !== undefined)
      check(typeof m.loop === 'boolean', 'Invalid repeat option.');
    for (const [n, min] of [
      [m.duration, 100],
      [m.delay, 0],
    ] as const)
      if (n !== undefined)
        check(
          Number.isInteger(n) && n >= min && n <= 60000,
          'Check the animation duration and delay.',
        );
  }
  if (p.artwork !== undefined) {
    const a = p.artwork;
    object(a, ['markup', 'css', 'javascript', 'height', 'speed']);
    check(
      string(a.markup, 160000) &&
        [a.javascript, a.css].every(
          (v) => v === undefined || string(v, 120000),
        ),
      'A visual can have up to 160,000 markup and 120,000 script or CSS characters.',
    );
    if (a.height !== undefined)
      check(
        Number.isInteger(a.height) && a.height >= 24 && a.height <= 2400,
        'Choose a height between 24 and 2400 pixels.',
      );
    if (a.speed !== undefined)
      check(
        typeof a.speed === 'number' &&
          Number.isFinite(a.speed) &&
          a.speed >= 0 &&
          a.speed <= 5,
        'Choose a playback speed between 0 and 5.',
      );
  }
  if (p.style !== undefined) validateLook(p.style);
  if (p.text !== undefined)
    check(string(p.text, 12000), 'Text exceeds 12,000 characters.');
  if (p.alt !== undefined)
    check(string(p.alt, 500), 'Image description exceeds 500 characters.');
  for (const href of [p.href, p.objectLink, p.groupLink])
    if (href !== undefined && href !== '')
      check(safeLink(href), 'Use a page path, section link or safe web address.');
  if (p.src !== undefined && p.src !== '')
    check(
      string(p.src, 2048) &&
        ((/^\/(?:api\/media|templates)\/[A-Za-z0-9_./-]+$/.test(p.src) &&
          !p.src.includes('..')) ||
          isTicketedMedia(p.src) ||
          (p.src.startsWith('https://') && safeLink(p.src))),
      'Use an uploaded image, template asset or HTTPS image URL.',
    );
}
export function checkArt(part: Part, kind: string) {
  if (!part.artwork) return;
  check(
    ['svg', 'image', 'img', 'widget', 'html'].includes(kind),
    'Choose an SVG, image or interactive block for this visual.',
  );
  if (['svg', 'img', 'image'].includes(kind))
    check(
      /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(
        part.artwork.markup,
      ) && /<\/svg\s*>\s*$/i.test(part.artwork.markup),
      'Enter an SVG with an opening and closing svg tag.',
    );
}
export function validateDesign(d: Design) {
  object(d, [
    'schema',
    'theme',
    'rules',
    'components',
    'placements',
    'mounts',
    'stacking',
  ]);
  check(d.schema === 1, 'Unsupported design version.');
  const encoded = JSON.stringify(d);
  check(
    isMediaPreview() || !containsMediaTicket(encoded),
    'Use the permanent media URL instead of a temporary preview link.',
  );
  check(
    encoded.length <= designLimit,
    'Template edits exceed 512 KiB.',
  );
  validateLook(d.theme, true);
  const validKey = (k: string) =>
    typeof k === 'string' &&
    (target.test(k) ||
      (k.split('/').length === 2 &&
        k.split('/').every((id) => ident.test(id))));
  if (d.stacking !== undefined) {
    check(
      Array.isArray(d.stacking) && d.stacking.length <= 3000,
      'Too many layer positions.',
    );
    const used = new Set<string>();
    for (const row of d.stacking) {
      object(row, ['page', 'source', 'rank', 'relative']);
      validateScope(row.page);
      const key = row.page + '/' + row.source;
      check(
        row.page !== '*' &&
          row.page !== ':content' &&
          validKey(row.source) &&
          !used.has(key),
        'Choose a unique object on one page for layer order.',
      );
      check(
        Number.isInteger(row.rank) &&
          row.rank >= 1 &&
          row.rank <= 100000 &&
          (row.relative === undefined || typeof row.relative === 'boolean'),
        'Invalid layer position.',
      );
      used.add(key);
    }
  }
  if (d.mounts !== undefined) {
    check(
      Array.isArray(d.mounts) && d.mounts.length <= 1500,
      'Too many canvas moves.',
    );
    const positions = new Map<string, string>();
    const coordinate = (n: number) =>
      Number.isFinite(n) && Math.abs(n) <= 1000000;
    for (const m of d.mounts) {
      object(m, [
        'page',
        'source',
        'parent',
        'x',
        'y',
        'w',
        'h',
        'slot',
        'baseline',
        'styles',
        'family',
        'size',
        'weight',
        'leading',
        'tracking',
        'color',
      ]);
      validateScope(m.page);
      const key = m.page + '/' + m.source;
      check(
        m.page !== '*' &&
          m.page !== ':content' &&
          validKey(m.source) &&
          (m.parent === '' || validKey(m.parent)) &&
          !positions.has(key),
        'Choose a valid, unique object on one page.',
      );
      check(
        [m.x, m.y, m.w, m.h].every(coordinate) && m.w > 0 && m.h > 0,
        'Invalid canvas bounds.',
      );
      if (m.baseline !== undefined)
        check(coordinate(m.baseline), 'Invalid line baseline.');
      if (m.styles !== undefined)
        check(validMoveStyle(m.styles), 'Invalid moved object appearance.');
      if (m.slot !== undefined)
        check(
          Array.isArray(m.slot) &&
            m.slot.length === 6 &&
            m.slot.every(coordinate),
          'Invalid original frame.',
        );
      if (m.family !== undefined)
        check(
          string(m.family, 240) && /^[\p{L}\p{N} ,'"_-]+$/u.test(m.family),
          'Invalid canvas font.',
        );
      if (m.color !== undefined)
        check(
          string(m.color, 7) && color.test(m.color),
          'Invalid canvas color.',
        );
      for (const n of [m.size, m.weight, m.leading, m.tracking])
        if (n !== undefined)
          check(coordinate(n) && Math.abs(n) <= 5000, 'Invalid text metrics.');
      positions.set(key, m.parent && m.page + '/' + m.parent);
    }
    for (const key of positions.keys()) {
      let p = positions.get(key),
        depth = 0;
      while (p) {
        check(p !== key && ++depth <= 90, 'A frame cannot contain itself.');
        p = positions.get(p);
      }
    }
  }
  const components = unique(d.components, 120);
  for (const c of d.components) {
    object(c, ['id', 'name', 'blocks']);
    check(string(c.name, 90) && c.name.trim(), 'Name your component.');
    unique(c.blocks, 200);
    const parents = new Map<string, number>();
    for (const b of c.blocks) {
      object(b, [...partKeys, 'kind', 'parent', 'id', 'canvas']);
      if (b.canvas !== undefined) {
        const v = b.canvas;
        object(v, [
          'x',
          'y',
          'w',
          'h',
          'family',
          'leading',
          'tracking',
          'uppercase',
          'buttonFace',
          'keyframes',
          'styles',
          'runs',
        ]);
        check(
          [v.x, v.y, v.w, v.h].every(
            (n) => Number.isFinite(n) && Math.abs(n) <= 100000,
          ) &&
            v.w > 0 &&
            v.h > 0,
          'Invalid canvas copy dimensions.',
        );
        if (v.family !== undefined)
          check(
            string(v.family, 240) && /^[\p{L}\p{N} ,'"_-]+$/u.test(v.family),
            'Invalid font family.',
          );
        if (v.buttonFace !== undefined)
          check(
            b.kind === 'button' && typeof v.buttonFace === 'boolean',
            'Invalid button face.',
          );
        if (v.styles !== undefined)
          check(validMoveStyle(v.styles), 'Invalid copied object appearance.');
        if (v.keyframes !== undefined) {
          const invalid = 'Invalid copied animation.';
          check(
            Array.isArray(v.keyframes) && v.keyframes.length <= 16,
            invalid,
          );
          for (const animation of v.keyframes) {
            object(animation, ['name', 'steps']);
            check(
              string(animation.name, 160) && /^[\w-]+$/.test(animation.name),
              invalid,
            );
            check(
              Array.isArray(animation.steps) && animation.steps.length <= 200,
              invalid,
            );
            for (const step of animation.steps) {
              object(step, ['offset', 'values']);
              check(
                Number.isFinite(step.offset) &&
                  step.offset >= 0 &&
                  step.offset <= 1,
                invalid,
              );
              check(
                step.values &&
                  typeof step.values === 'object' &&
                  !Array.isArray(step.values) &&
                  Object.entries(step.values).every(([k, v]) =>
                    safeMoveValue(k, v),
                  ),
                invalid,
              );
            }
          }
        }
        if (v.runs !== undefined) {
          check(
            Array.isArray(v.runs) && v.runs.length <= 500,
            'Invalid text spans.',
          );
          for (const run of v.runs) {
            object(run, ['text', 'style']);
            check(string(run.text, 12000), 'Invalid text span.');
            if (run.style !== undefined) validateLook(run.style);
          }
        }
        if (v.uppercase !== undefined)
          check(typeof v.uppercase === 'boolean', 'Invalid text case.');
        for (const n of [v.leading, v.tracking])
          if (n !== undefined)
            check(
              Number.isFinite(n) && Math.abs(n) <= 2000,
              'Invalid font spacing.',
            );
      }
      validatePart(b);
      checkArt(b, b.kind);
      check(blockKinds.includes(b.kind), 'Invalid block type.');
      const depth =
        b.parent === undefined ? 0 : (parents.get(b.parent) ?? 100) + 1;
      check(
        depth <= 8,
        'Place children below a stack or columns block. Maximum nesting depth is eight.',
      );
      if (b.kind === 'columns' || b.kind === 'stack') parents.set(b.id, depth);
    }
  }
  unique(d.placements, 250);
  let count = 0;
  for (const p of d.placements) {
    object(p, [
      'id',
      'component',
      'scope',
      'slot',
      'target',
      'overrides',
      'hiddenOn',
    ]);
    validateScope(p.scope);
    check(
      components.has(p.component) && slots.includes(p.slot),
      'Choose an existing component and position.',
    );
    if (
      ['before', 'after', 'inside'].includes(p.slot) ||
      p.target !== undefined
    )
      check(
        typeof p.target === 'string' && target.test(p.target),
        'Choose an anchor in the template.',
      );
    const component = d.components.find((c) => c.id === p.component)!;
    count += component.blocks.length;
    if (p.hiddenOn !== undefined) {
      const pages = Object.keys(p.hiddenOn || {});
      object(p.hiddenOn, pages);
      for (const page of pages) {
        const ids = p.hiddenOn[page];
        check(
          /^[a-z][a-z0-9-]{0,59}$/.test(page) &&
            Array.isArray(ids) &&
            ids.length <= 200 &&
            ids.every((id) => typeof id === 'string' && ident.test(id)),
          'Invalid page visibility for this component.',
        );
      }
    }
    if (p.overrides !== undefined) {
      object(
        p.overrides,
        component.blocks.map((b) => b.id),
      );
      for (const [id, v] of Object.entries(p.overrides)) {
        const block = component.blocks.find((b) => b.id === id)!;
        object(v, partKeys);
        validatePart(v);
        checkArt(v, block.kind);
      }
    }
  }
  check(count <= 5000, 'Too many component blocks on one site.');
  check(
    Array.isArray(d.rules) && d.rules.length <= 1500,
    'Too many template overrides.',
  );
  const keys = new Set<string>();
  for (const r of d.rules) {
    object(r, [
      ...partKeys,
      'scope',
      'target',
      'hidden',
      'logoSize',
      'linkImage',
      'linkWidth',
      'navigation',
      'headerLayout',
      'headerGap',
      'headerPadding',
      'textHeading',
      'headingStyle',
      'headingRuns',
      'footerHeading',
      'footerLinks',
      'footerRemoved',
      'footerOrder',
      'footerLayout',
      'footerAlign',
      'footerGap',
      'footerPadding',
      'parent',
      'order',
      'tag',
    ]);
    validatePart(r);
    validateScope(r.scope);
    function validateImage(link: LinkImage) {
      if (link.linkImage !== undefined) validatePart({ src: link.linkImage });
      const w = link.linkWidth;
      if (w !== undefined)
        check(
          Number.isInteger(w) && w >= 12 && w <= 480,
          'Choose an image width between 12 and 480 pixels.',
        );
    }
    validateImage(r);
    if (r.textHeading !== undefined)
      check(string(r.textHeading, 500), 'Heading exceeds 500 characters.');
    if (r.headingRuns !== undefined) validateRuns(r.headingRuns, 500);
    if (r.headingStyle !== undefined) validateLook(r.headingStyle);
    if (r.headerLayout !== undefined)
      check(headerLayouts.includes(r.headerLayout), 'Choose a header layout.');
    for (const n of [r.headerGap, r.headerPadding])
      if (n !== undefined)
        check(
          Number.isInteger(n) && n >= 0 && n <= 96,
          'Header spacing must be between 0 and 96 pixels.',
        );
    if (r.navigation !== undefined) {
      unique(r.navigation, 100);
      const ids: NavEntry[] = [];
      function entry(v: NavEntry, group = false) {
        ids.push(v);
        object(v, ['id', 'label', group ? 'links' : 'href']);
        check(
          string(v.label, 160) && !!v.label.trim(),
          'Give each navigation item a label.',
        );
        if (!group)
          check(
            'href' in v && safeLink(v.href),
            'Choose a destination for every navigation link.',
          );
      }
      for (const item of r.navigation) {
        if ('links' in item) {
          entry(item, true);
          unique(item.links, 100);
          check(
            item.links.length > 0,
            'Add a link to the empty dropdown or remove it.',
          );
          for (const child of item.links) entry(child);
        } else entry(item);
      }
      unique(ids, 400);
    }
    if (r.footerLinks !== undefined) {
      unique(r.footerLinks, 100);
      for (const l of r.footerLinks) {
        object(l, [
          'id',
          'text',
          'href',
          'hidden',
          'removed',
          'color',
          'linkImage',
          'linkWidth',
        ]);
        validateImage(l);
        if (l.text !== undefined)
          check(
            string(l.text, 200) && !!l.text.trim(),
            'Enter a footer link label (up to 200 characters).',
          );
        if (l.href !== undefined)
          check(
            safeLink(l.href),
            'Use a page path, section link or safe web address for the footer.',
          );
        if (l.color !== undefined)
          check(
            typeof l.color === 'string' && color.test(l.color),
            'Choose a valid footer link color.',
          );
        for (const v of [l.removed, l.hidden])
          if (v !== undefined)
            check(typeof v === 'boolean', 'Invalid footer link state.');
      }
    }
    if (r.footerOrder !== undefined)
      check(
        Array.isArray(r.footerOrder) &&
          r.footerOrder.length <= 350 &&
          new Set(r.footerOrder).size === r.footerOrder.length &&
          r.footerOrder.every(
            (id) => typeof id === 'string' && target.test(id),
          ),
        'Use each footer link ID only once.',
      );
    if (r.footerRemoved !== undefined)
      check(typeof r.footerRemoved === 'boolean', 'Invalid footer link state.');
    if (r.footerLayout !== undefined)
      check(footerLayouts.includes(r.footerLayout), 'Choose a footer layout.');
    if (r.footerAlign !== undefined)
      check(
        ['start', 'center', 'end'].includes(r.footerAlign),
        'Choose a footer alignment.',
      );
    for (const n of [r.footerGap, r.footerPadding])
      if (n !== undefined)
        check(
          Number.isInteger(n) && n >= 0 && n <= 96,
          'Footer spacing must be between 0 and 96 pixels.',
        );
    if (r.footerHeading !== undefined)
      check(
        string(r.footerHeading, 160),
        'Footer headings can have up to 160 characters.',
      );
    if (r.logoSize !== undefined)
      check(
        Number.isInteger(r.logoSize) && r.logoSize >= 16 && r.logoSize <= 96,
        'Logo size must be between 16 and 96 pixels.',
      );
    check(
      typeof r.target === 'string' &&
        target.test(r.target) &&
        !keys.has(r.scope + '/' + r.target),
      'Choose a unique template target in this scope.',
    );
    keys.add(r.scope + '/' + r.target);
    if (r.order !== undefined)
      check(
        Number.isInteger(r.order) && Math.abs(r.order) <= 1e6,
        'Invalid position.',
      );
    if (r.tag !== undefined)
      check(
        (tags as readonly string[]).includes(r.tag),
        'Invalid element type.',
      );
    if (r.hidden !== undefined)
      check(typeof r.hidden === 'boolean', 'Invalid visibility.');
    if (r.parent !== undefined)
      check(
        typeof r.parent === 'string' &&
          target.test(r.parent) &&
          r.parent.split(':')[0] === r.target.split(':')[0] &&
          r.parent.includes(':') &&
          r.target.includes('.') &&
          r.parent !== r.target &&
          !r.parent.startsWith(r.target + '.'),
        'Choose a different parent inside this section.',
      );
  }
  return d;
}
export function readDesign(value?: string): Design {
  if (!value) return emptyDesign();
  try {
    return validateDesign(JSON.parse(value));
  } catch {
    return emptyDesign();
  }
}
export function designMedia(d: Design) {
  return [
    ...new Set(
      [
        ...d.rules,
        ...d.components.flatMap((c) => c.blocks),
        ...d.placements.flatMap((p) => Object.values(p.overrides || {})),
      ]
        .flatMap((b) => [
          b.src,
          ...(b.artwork ? artworkMedia(b.artwork) : []),
          (b as Rule).linkImage,
          ...((b as Rule).footerLinks || []).map((l) => l.linkImage),
        ])
        .filter((s): s is string => !!s),
    ),
  ];
}
export function declarations(s: Look = {}) {
  const px = (n?: number) => (n == null ? undefined : n + 'px');
  return Object.entries({
    color: s.color,
    background: s.background,
    'border-radius': px(s.radius),
    'font-family': resolveFont(s.font),
    'font-size': px(s.size),
    'font-weight': s.weight,
    'font-style':
      s.italic === undefined ? undefined : s.italic ? 'italic' : 'normal',
    'text-decoration':
      s.underline === undefined
        ? undefined
        : s.underline
          ? 'underline'
          : 'none',
    'text-align': s.align,
    padding: px(s.padding),
    'margin-block': px(s.margin),
    gap: px(s.gap),
    'max-width': px(s.maxWidth),
    'margin-inline': s.maxWidth ? 'auto' : undefined,
    border: s.border ? '1px solid ' + s.border : undefined,
    display: s.columns ? 'grid' : undefined,
    'grid-template-columns': s.columns
      ? 'repeat(' + s.columns + ',minmax(0,1fr))'
      : undefined,
  })
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => k + ':' + v)
    .join(';');
}
