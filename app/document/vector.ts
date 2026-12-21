// No markup injection. Only these geometric primitives are rendered by React.
export const tags = [
  'g',
  'path',
  'circle',
  'ellipse',
  'rect',
  'polygon',
  'polyline',
  'line',
  'text',
] as const;
export type Part = {
  id: string;
  parent?: string;
  tag: (typeof tags)[number];
  name?: string;
  d?: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  transform?: string;
  opacity?: number;
  hidden?: boolean;
  points?: string;
  text?: string;
  x?: number;
  y?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  cx?: number;
  cy?: number;
  r?: number;
  rx?: number;
  ry?: number;
  width?: number;
  height?: number;
  fontSize?: number;
  fontWeight?: number;
  strokeLinecap?: string;
  strokeLinejoin?: string;
  fillRule?: string;
  strokeDasharray?: string;
};
export type Vector = { viewBox: string; parts: Part[] };
const finite = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e6;
const safeId = (v: unknown) =>
  typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v);
const numeric = [
  'x',
  'y',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'width',
  'height',
  'x1',
  'y1',
  'x2',
  'y2',
  'strokeWidth',
  'opacity',
  'fontWeight',
  'fontSize',
];
const numbers = /^[0-9eE.,+\s-]+$/;
export function validVector(v: Vector) {
  if (
    !v ||
    Object.keys(v).some((k) => !['viewBox', 'parts'].includes(k)) ||
    typeof v.viewBox !== 'string' ||
    v.viewBox.length > 128 ||
    !numbers.test(v.viewBox) ||
    !Array.isArray(v.parts) ||
    !v.parts.length ||
    v.parts.length > 300
  )
    return false;
  const view = v.viewBox.trim().split(/[ ,]+/).map(Number);
  if (view.length !== 4 || !view.every(finite) || view[2] <= 0 || view[3] <= 0)
    return false;
  const groups = new Map<string, number>(),
    ids = new Set<string>();
  let total = 0;
  for (const p of v.parts) {
    if (
      !p ||
      !tags.includes(p.tag) ||
      !safeId(p.id) ||
      ids.has(p.id) ||
      (p.parent !== undefined && !groups.has(p.parent))
    )
      return false;
    if (p.tag === 'path' && !p.d) return false;
    ids.add(p.id);
    const depth = 1 + (groups.get(p.parent || '') || 0);
    if (depth > 16) return false;
    if (p.tag === 'g') groups.set(p.id, depth);
    for (const [k, x] of Object.entries(p)) {
      if (['id', 'parent', 'tag'].includes(k)) continue;
      if (numeric.includes(k)) {
        if (!finite(x) || (k === 'opacity' && (Number(x) < 0 || Number(x) > 1)))
          return false;
        continue;
      }
      if (k === 'hidden' && typeof x === 'boolean') continue;
      if (typeof x !== 'string' || (total += x.length) > 125000) return false;
      if (['name', 'text'].includes(k) && x.length <= 256) continue;
      if (
        ['fill', 'stroke'].includes(k) &&
        /^(?:#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|none|transparent|currentColor|white|black)$/i.test(
          x,
        )
      )
        continue;
      if (k === 'd' && /^[Mm][MmLlHhVvZzQqSsCcAaTt0-9eE.,+\s-]+$/.test(x))
        continue;
      if (['points', 'strokeDasharray'].includes(k) && numbers.test(x))
        continue;
      if (
        k === 'transform' &&
        x.length <= 320 &&
        /^(?:(?:matrix|translate|scale|rotate|skewX|skewY)\([0-9eE.,+\s-]+\)[,\s]*)+$/.test(
          x,
        )
      )
        continue;
      if (
        ['strokeLinecap', 'strokeLinejoin', 'fillRule'].includes(k) &&
        /^(round|square|butt|bevel|miter|nonzero|evenodd)$/.test(x)
      )
        continue;
      return false;
    }
  }
  return true;
}
export const initialVector: Vector = {
  viewBox: '0 0 100 100',
  parts: [
    {
      tag: 'path',
      id: 'star',
      name: 'Star',
      fill: '#7253dc',
      d: 'M50 5L63 35L97 38L71 60L79 94L50 76L21 94L29 60L3 38L37 35Z',
    },
  ],
};
// Strict, portable subset for both editor and MCP. Refuse unsupported artwork
// intact instead of dropping clipping paths, filters, external links or code.
export function importVector(src: string): Vector {
  const fail = () => {
    throw Error(
      'Use a standalone SVG with a viewBox and simple paths, shapes or groups. Complex artwork can stay in the code editor.',
    );
  };
  if (typeof src !== 'string' || src.length > 128000) fail();
  const v: Vector = { viewBox: '', parts: [] };
  const open: { tag: string; id: string }[] = [];
  const tokens = src.trim().match(/<[^<>]*>|[^<>]+/g) || [];
  if (tokens.join('') !== src.trim()) fail();
  for (const token of tokens) {
    if (!token.trim()) continue;
    if (!token.startsWith('<')) {
      if (open.at(-1)?.tag !== 'text') fail();
      v.parts.at(-1)!.text = token;
      continue;
    }
    if (token.startsWith('</')) {
      const tag = open.pop()?.tag;
      if (
        (!open.length && tag === 'g' ? 'svg' : tag) !==
        token.slice(2, -1).trim()
      )
        fail();
      continue;
    }
    const m = /^<([a-z]+)([\s\S]*?)(\/?)>$/.exec(token);
    if (!m) throw Error('Unsupported SVG element');
    const [, tag, attrs, closed] = m;
    const parent = open.at(-1);
    const id = 'part' + (v.parts.length + 1);
    if (!parent && (tag !== 'svg' || v.viewBox)) fail();
    if (
      parent &&
      (!['svg', 'g'].includes(parent.tag) || !tags.includes(tag as Part['tag']))
    )
      fail();
    const p: Part = {
      tag: tag as Part['tag'],
      id,
      ...(parent?.tag === 'g' ? { parent: parent.id } : {}),
    };
    const extra = attrs.replace(
      /([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
      (_, raw, a, b) => {
        const name = raw.replace(/-([a-z])/g, (_: string, s: string) =>
          s.toUpperCase(),
        );
        const val = (a ?? b).trim();
        if (name === 'viewBox' && tag === 'svg') v.viewBox = val;
        else if (name === 'id') p.name = val;
        else if (['xmlns', 'ariaLabel', 'role', 'fontFamily'].includes(name)) {
        } else if (tag === 'svg' && ['width', 'height'].includes(name)) {
        } else if (
          [
            'd',
            'points',
            'strokeDasharray',
            'fill',
            'stroke',
            'strokeLinejoin',
            'strokeLinecap',
            'transform',
            'fillRule',
            ...numeric,
          ].includes(name)
        )
          Object.assign(p, {
            [name]: numeric.includes(name) ? Number(val) : val,
          });
        else fail();
        return '';
      },
    );
    if (extra.trim()) fail();
    if (tag !== 'svg' || Object.keys(p).length > 2) {
      if (tag === 'svg') p.tag = 'g';
      v.parts.push(p);
    }
    if (!closed)
      open.push({ tag: tag === 'svg' && p.tag === 'g' ? 'g' : tag, id });
  }
  if (open.length || !validVector(v)) fail();
  return v;
}
