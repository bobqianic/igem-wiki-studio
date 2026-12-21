import { joinRuns } from './text-runs';
import type { TextRun } from './template-design';
import { navigationAst } from './navigation';
import { footerContents, linkPicture } from './footer';
import {
  DESIGN,
  readDesign,
  matchesScope,
  hasBox,
  pageRules,
  declarations,
  type Design,
  type Placement,
  type Rule,
  type Tile,
} from './template-design';
import { fromSvg } from './artwork';
import { motionAttrs } from './motion';
import type { Artwork } from './template-design';
import type { TemplateAst } from '../templates';
import type { AstNode, PageLayer } from '../template-transform';
function wordNodes(text?: string, runs?: TextRun[]): TemplateAst[] | undefined {
  if (text === undefined) return;
  const valid = runs?.length && joinRuns(runs) === text;
  if (!valid && !text.includes('\n')) return;
  return (valid ? runs! : [{ text }]).map((run): TemplateAst => {
    const style = declarations(run.style);
    if (!style && !run.text.includes('\n')) return run.text;
    return {
      t: 'span',
      a: {
        'data-word-style': '1',
        style: style + (run.text.includes('\n') ? ';white-space:pre-wrap' : ''),
      },
      c: [run.text],
    };
  });
}
type Data = Record<string, { value: string } | undefined>;
export const isElement = (n: TemplateAst): n is AstNode =>
  typeof n === 'object' && 't' in n;
const richText = (node: AstNode): boolean =>
  ![
    'img',
    'br',
    'hr',
    'input',
    'video',
    'audio',
    'source',
    'canvas',
    'iframe',
    'svg',
    'path',
    'script',
    'style',
    'math',
  ].includes(node.t) &&
  node.c.every(
    (n) =>
      !isElement(n) ||
      n.t === 'br' ||
      ([
        'span',
        'strong',
        'em',
        'b',
        'i',
        'small',
        'sub',
        'sup',
        'mark',
        'code',
      ].includes(n.t) &&
        richText(n)),
  );
export const canContain = (tag: string) =>
  [
    'div',
    'article',
    'section',
    'main',
    'aside',
    'header',
    'footer',
    'nav',
    'li',
    'blockquote',
    'figure',
    'figcaption',
    'details',
    'td',
    'form',
  ].includes(tag);
export function componentTree(
  design: Design,
  place: Placement,
  page = place.scope,
): AstNode {
  const hidden = new Set(
    place.hiddenOn && Object.hasOwn(place.hiddenOn, page)
      ? place.hiddenOn[page]
      : [],
  );
  const component = design.components.find((c) => c.id === place.component)!;
  const mounted = design.mounts?.some((m) => m.page === page);
  const roots = component.blocks.filter(
    (b) => !b.parent && (mounted || !hidden.has(b.id)),
  );
  const copies = roots.flatMap((b) => b.canvas ?? []);
  // A new page has no matching parent. Reserve a row below its header.
  const flow = place.slot === 'start' && copies.length > 0;
  const extent = Math.max(1, ...copies.map((v) => v.x + v.w - 24));
  // Keep page-level copies within the available width on narrower screens.
  const within = (n: number) =>
    'min(' + n + 'px, calc((100% - 48px) * ' + n / extent + '))';
  const draw = (tile: Tile): AstNode => {
    const custom = place.overrides?.[tile.id];
    const b = {
      ...tile,
      ...custom,
      style: { ...tile.style, ...custom?.style },
    };
    const destination = (b.groupId && b.groupLink) || b.objectLink;
    const imageAnchor = b.kind === 'image' && b.canvas && b.href && b.src;
    if (destination && (b.kind === 'button' || imageAnchor)) b.href = destination;
    const tag = {
      heading: 'h2',
      text: 'p',
      button: 'a',
      image: 'img',
      divider: 'hr',
      stack: 'div',
      columns: 'div',
      quote: 'blockquote',
      spacer: 'div',
      svg: 'div',
      widget: 'div',
    }[b.kind];
    const metrics = b.canvas;
    const base = metrics
      ? [
          'position:absolute',
          'box-sizing:border-box',
          'margin:0',
          'max-width:none',
          flow && !b.parent && metrics.x >= 24
            ? 'left:calc(24px + ' + within(metrics.x - 24) + ')'
            : 'left:' + metrics.x + 'px',
          'top:' + metrics.y + 'px',
          flow && !b.parent
            ? 'width:' + within(metrics.w)
            : 'width:' + metrics.w + 'px',
          'height:' + metrics.h + 'px',
          metrics.family && !b.style.font
            ? 'font-family:' + metrics.family
            : '',
          metrics.leading !== undefined
            ? 'line-height:' + metrics.leading + 'px'
            : '',
          metrics.tracking !== undefined
            ? 'letter-spacing:' + metrics.tracking + 'px'
            : '',
          metrics.uppercase ? 'text-transform:uppercase' : '',
        ]
          .filter(Boolean)
          .join(';') + ';'
      : '';
    const a: Record<string, string> = {
      'data-design-block': b.id,
      ...(destination && tag !== 'a' && !imageAnchor
        ? { 'data-object-href': destination, role: 'link', tabindex: '0',
            'aria-label': b.alt || b.text?.slice(0, 120) || component.name }
        : {}),
      'data-block-owner': place.id,
      ...(hidden.has(b.id) ? { 'data-canvas-omit': '1' } : {}),
      ...(metrics ? { 'data-canvas-copy': '1' } : {}),
      ...(hasBox(b) || metrics ? { 'data-fit-child': '1' } : {}),
      ...motionAttrs(b.motion),
      class: 'dt-' + b.kind,
      style: base + declarations(b.style),
    };
    if (b.artwork)
      return {
        t: 'studio-visual',
        a: {
          ...a,
          'data-visual': JSON.stringify(b.artwork),
          'aria-label': b.alt || component.name,
        },
        c: [],
      };
    if (tag === 'img') {
      if (metrics?.styles && !b.src)
        return {
          t: 'div',
          a: { ...a, class: 'dt-image media-block' },
          c: [{ t: 'studio-image-slot', a: {}, c: [] }],
        };
      if (imageAnchor && b.href && b.src) {
        return {
          t: 'a',
          a: { ...a, href: b.href },
          c: [
            {
              t: 'img',
              a: {
                src: b.src,
                alt: b.alt || '',
                style:
                  'width:100%;height:100%;object-fit:contain;display:block',
              },
              c: [],
            },
          ],
        };
      }
      if (b.src) a.src = b.src;
      a.alt = b.alt || '';
    }
    if (tag === 'a' && b.href) a.href = b.href;
    const styled = wordNodes(b.text, b.textRuns);
    if (tag === 'a' && metrics?.buttonFace) {
      const content: TemplateAst[] = [
        { t: 'span', a: {}, c: styled || [b.text || ''] },
      ];
      if (b.href)
        content.push({
          t: 'span',
          a: { 'aria-hidden': 'true' },
          c: ['\u2197'],
        });
      return {
        t: tag,
        a,
        c: [{ t: 'span', a: { 'data-copy-content': '1' }, c: content }],
      };
    }
    if (styled && (b.textRuns !== undefined || !metrics?.runs))
      return { t: tag, a, c: styled };
    // Once a user replaces the wording, the new text supersedes the
    // captured inline styles, just as it does for a template heading.
    const runs = b.textRuns === undefined ? metrics?.runs : undefined;
    if (
      runs &&
      b.text !== undefined &&
      runs.map((v) => v.text).join('') === b.text
    ) {
      return {
        t: tag,
        a,
        c: runs.map(
          (v): TemplateAst =>
            metrics?.styles && v.text === '\n'
              ? { t: 'br', a: {}, c: [] }
              : v.style || metrics?.styles
                ? {
                    t: 'span',
                    a: { style: declarations(v.style) },
                    c: [v.text],
                  }
                : v.text,
        ),
      };
    }
    const c: TemplateAst[] =
      b.kind === 'stack' || b.kind === 'columns'
        ? component.blocks
            .filter(
              (child) =>
                child.parent === b.id && (mounted || !hidden.has(child.id)),
            )
            .map(draw)
        : ['img', 'hr', 'div'].includes(tag)
          ? []
          : [b.text || ''];
    return { t: tag, a, c };
  };
  return {
    t: 'section',
    a: {
      class: 'dt-instance',
      ...(flow
        ? {
            style:
              'height:' +
              (Math.max(...copies.map((v) => v.y + v.h)) + 20) +
              'px',
          }
        : {}),
      'data-design-instance': place.id,
      ...(copies.length
        ? { 'data-canvas-instance': flow ? 'flow' : 'overlay' }
        : {}),
    },
    c: roots.map(draw),
  };
}
export function placed(
  d: Design,
  page: string,
  slot: Placement['slot'],
  target?: string,
) {
  return d.placements
    .filter(
      (p) =>
        matchesScope(p.scope, page) &&
        p.slot === slot &&
        (!target || target === p.target),
    )
    .map((p) => componentTree(d, p, page))
    .filter((tree) => tree.c.length > 0);
}
export function effectiveLayerOrder(ids: string[], rules: Map<string, Rule>) {
  return ids
    .map((id, i) => ({ id, k: rules.get(id)?.order ?? i }))
    .sort((a, b) => a.k - b.k)
    .map((a) => a.id);
}
// Keys refer to original, immutable child indices. Reordering siblings must
// never redirect an existing field binding or a saved link to another node.
export function designLayers(layers: PageLayer[], data: Data, page: string) {
  const inspect = !!data['studio:inspect'];
  // The published index needs the same original heading paths as the editor.
  const indexed = data['layout:' + page]?.value.includes('"pageIndex"');
  if (!inspect && !indexed && !data[DESIGN]?.value) return layers;
  const d = readDesign(data[DESIGN]?.value),
    rules = pageRules(d, page);
  const mounted = d.mounts?.some((m) => m.page === page);
  const stacked = new Set(
    d.stacking?.filter((v) => v.page === page).map((v) => v.source),
  );
  return layers.map((l) => {
    const prefix = l.id + ':0';
    if (
      !isElement(l.ast) ||
      (!inspect &&
        !mounted &&
        !stacked.size &&
        !indexed &&
        ![...rules.keys()].some((k) => k.startsWith(prefix)) &&
        !d.placements.some((p) => p.target?.startsWith(prefix)))
    )
      return l;
    const fitting =
      [...rules].some(([key, v]) => key.startsWith(prefix) && hasBox(v)) ||
      d.placements.some(
        (p) => p.target?.startsWith(prefix) && matchesScope(p.scope, page),
      );
    const nodes = new Map<string, AstNode>(),
      parents = new Map<string, string>();
    function scan(n: AstNode, key: string) {
      nodes.set(key, n);
      n.c.forEach((child, i) => {
        if (isElement(child)) {
          const sub = key + '.' + i;
          parents.set(sub, key);
          scan(child, sub);
        }
      });
    }
    scan(l.ast, prefix);
    const moved = new Map<string, string[]>();
    for (const [key, rule] of rules) {
      if (
        !rule.parent ||
        !parents.has(key) ||
        !canContain(nodes.get(rule.parent)?.t || '')
      )
        continue;
      let dest: string | undefined = rule.parent,
        depth = 0;
      while (dest && dest !== key && depth++ < 100) dest = parents.get(dest);
      if (dest || parents.get(key) === rule.parent) continue;
      parents.set(key, rule.parent);
      moved.set(rule.parent, [...(moved.get(rule.parent) || []), key]);
    }
    function build(key: string, depth = 0): TemplateAst[] {
      const original = nodes.get(key)!;
      const r = rules.get(key);
      if ((r?.hidden && !mounted) || r?.footerRemoved || depth > 100) return [];
      const a = { ...original.a, ...motionAttrs(r?.motion) };
      if (
        inspect ||
        mounted ||
        stacked.has(key) ||
        fitting ||
        r ||
        (l.region === 'footer' && original.t === 'a' && rules.has(prefix)) ||
        (indexed && /^h[123]$/.test(original.t))
      )
        a['data-template-key'] = key;
      if (r?.hidden) a['data-canvas-omit'] = '1';
      if (hasBox(r)) a['data-fit-child'] = '1';
      const destination = (r?.groupId && r.groupLink) || r?.objectLink;
      if (destination && original.t !== 'a') {
        a['data-object-href'] = destination;
        a.role = 'link';
        a.tabindex = '0';
        if (!a['aria-label'] && (a.alt || !original.c.length))
          a['aria-label'] = a.alt || destination;
      }
      if (original.t === 'a') {
        a['data-design-link-path'] =
          (l.linkPath || 'link-0') +
          key.slice(prefix.length).replaceAll('.', '-');
        if (destination || r?.href !== undefined) {
          const href = destination || r?.href;
          if (href) a.href = href;
          else delete a.href;
          if (href?.startsWith('/') || href?.startsWith('#')) delete a.target;
        }
      }
      if (original.t === 'img') {
        if (r?.src) {
          a.src = r.src;
          delete a.srcset;
          delete a.sizes;
        }
        if (r?.alt !== undefined) a.alt = r.alt;
      }
      if (r?.style) a.style = (a.style || '') + ';' + declarations(r.style);
      const children: { order: number; items: TemplateAst[] }[] = [];
      for (const [i, child] of original.c.entries()) {
        const sub = key + '.' + i;
        if (!isElement(child)) children.push({ order: i, items: [child] });
        else if (parents.get(sub) === key)
          children.push({
            order: rules.get(sub)?.order ?? i,
            items: build(sub, depth + 1),
          });
      }
      for (const other of moved.get(key) || [])
        children.push({
          order: rules.get(other)?.order ?? children.length,
          items: build(other, depth + 1),
        });
      let ordered = children
        .sort((x, y) => x.order - y.order)
        .flatMap((c) => c.items);
      if (
        original.t === 'footer' &&
        r &&
        (r.footerOrder || r.footerLinks || r.footerLayout === 'columns')
      )
        ordered = footerContents(ordered, r);
      const brandName =
        (l.region === 'header' || l.region === 'footer') &&
        original.a.class?.split(/\s+/).includes('brand-word');
      // Brand names can be split across several styled spans. A separate
      // tagline remains editable when replacing the name with plain text.
      const nav =
        l.region === 'header' ? rules.get(prefix)?.navigation : undefined;
      if (
        nav &&
        original.t === 'nav' &&
        original.a.class?.split(/\s+/).includes('wiki-nav')
      ) {
        a['data-studio-navigation'] = '';
        a['data-template-key'] = key;
        ordered = navigationAst(nav);
      }
      if (
        nav?.length === 0 &&
        original.a.class?.split(/\s+/).includes('menu-toggle')
      )
        return [];
      const contents =
        r?.linkImage && original.t === 'a'
          ? [
              linkPicture(
                r.linkImage,
                r.text ||
                  a['aria-label'] ||
                  original.c
                    .map((v) =>
                      typeof v === 'string'
                        ? v
                        : 'f' in v
                          ? data[v.f]?.value
                          : '',
                    )
                    .join('') ||
                  'Link',
                r.linkWidth,
              ),
            ]
          : r?.text !== undefined && richText(original)
            ? [
                ...(wordNodes(r.text, r.textRuns) || [r.text]),
                ...(brandName
                  ? ordered.filter((c) => isElement(c) && c.t === 'small')
                  : []),
              ]
            : ordered;
      if (
        (l.region === 'header' || l.region === 'footer') &&
        original.t === 'a' &&
        original.a.class?.split(/\s+/).includes('wiki-brand')
      ) {
        const word = original.c.findIndex(
          (c) => isElement(c) && c.a.class?.split(/\s+/).includes('brand-word'),
        );
        const name = rules.get(key + '.' + word);
        if (name?.text || name?.hidden)
          a['aria-label'] = name.hidden ? 'Home' : name.text!;
      }
      if (
        l.region === 'footer' &&
        original.t === 'a' &&
        original.a['aria-label'] &&
        r?.text !== undefined
      )
        a['aria-label'] = r.text;
      if (canContain(original.t))
        contents.push(...placed(d, page, 'inside', key));
      const tag =
        r?.tag &&
        ![
          'img',
          'br',
          'input',
          'hr',
          'source',
          'svg',
          'path',
          'a',
          'button',
          'video',
        ].includes(original.t)
          ? r.tag
          : original.t;
      return [
        ...placed(d, page, 'before', key),
        r?.artwork
          ? {
              t: 'studio-visual',
              a: {
                ...a,
                'data-visual': JSON.stringify(r.artwork),
                'aria-label':
                  r.alt ||
                  original.a['aria-label'] ||
                  original.a.alt ||
                  'Template graphic',
              },
              c: [],
            }
          : { t: tag, a, c: contents },
        ...placed(d, page, 'after', key),
      ];
    }
    const result = build(prefix);
    return {
      ...l,
      ast:
        result.length === 1
          ? result[0]
          : ({
              t: 'div',
              a: { style: 'display:contents' },
              c: result,
            } as AstNode),
    };
  });
}
export type HeaderPart =
  | 'layer'
  | 'header'
  | 'navigation'
  | 'link'
  | 'mark'
  | 'logo'
  | 'name'
  | 'tagline'
  | 'detail';
export type FooterPart =
  | Exclude<HeaderPart, 'header' | 'navigation'>
  | 'footer'
  | 'action'
  | 'copy'
  | 'contact';
export type OutlineItem = import('./image-frame').ImageFrame & {
  vectorDrawing?: boolean;
  footerPart?: FooterPart;
  footerHeading?: string;
  textHeading?: string;
  headerPart?: HeaderPart;
  key: string;
  label: string;
  tag: string;
  depth: number;
  parent?: string;
  index: number;
  region: string;
  text?: string;
  fields?: string[];
  href?: string;
  objectLink?: string;
  src?: string;
  alt?: string;
  locked?: boolean;
  artwork?: Artwork;
};
export function layerOutline(layers: PageLayer[], data: Data) {
  const output: OutlineItem[] = [];
  for (const [index, l] of layers.entries()) {
    output.push({
      key: l.id,
      label: l.label,
      region: l.region,
      ...(l.region === 'header' ? { headerPart: 'layer' as const } : {}),
      ...(l.region === 'footer' ? { footerPart: 'layer' as const } : {}),
      tag: 'layer',
      depth: 0,
      index,
    });
    function walk(
      n: TemplateAst,
      key: string,
      depth: number,
      i: number,
      parent: string,
      owner?: HeaderPart | FooterPart,
    ) {
      if (!isElement(n)) return;
      let part: HeaderPart | FooterPart | undefined;
      if (l.region === 'header' || l.region === 'footer') {
        const cls = (n.a.class || '').split(/\s+/);
        if (l.region === 'footer' && n.t === 'footer') part = 'footer';
        else if (l.region === 'header' && n.t === 'header') part = 'header';
        else if (
          l.region === 'header' &&
          (n.t === 'nav' ||
            owner === 'navigation' ||
            cls.includes('menu-toggle'))
        )
          part = 'navigation';
        else if (
          n.t === 'a' &&
          cls.some((c) => c === 'brand' || c === 'wiki-brand')
        )
          part = 'link';
        else if (cls.includes('brand-word')) part = 'name';
        else if (cls.includes('brand-mark')) part = 'mark';
        else if (owner === 'name' && n.t === 'small') part = 'tagline';
        else if ((owner === 'link' || owner === 'mark') && n.t === 'img')
          part = 'logo';
        else if (l.region === 'footer')
          part = n.t === 'a' ? 'action' : 'detail';
        else if (owner === 'name' || owner === 'detail') part = 'detail';
      }
      const fields = n.c.flatMap((c) =>
        typeof c === 'object' && 'f' in c ? [c.f] : [],
      );
      function plain(c: TemplateAst): string {
        return typeof c === 'string'
          ? c
          : 'f' in c
            ? data[c.f]?.value || ''
            : c.t === 'br'
              ? ' '
              : c.c.map(plain).join('');
      }
      const text = richText(n)
        ? plain(n)
        : n.c
            .map((c) =>
              typeof c === 'string'
                ? c
                : 'f' in c
                  ? data[c.f]?.value || ''
                  : '',
            )
            .join('');
      const leaf = richText(n);
      const label = (
        text.trim() ||
        n.a.alt ||
        n.a['aria-label'] ||
        n.a.class ||
        n.t
      ).slice(0, 100);
      output.push({
        key,
        depth,
        ...(l.region === 'footer'
          ? { footerPart: part as FooterPart }
          : part
            ? { headerPart: part as HeaderPart }
            : {}),
        parent,
        index: i,
        tag: n.t,
        region: l.region,
        label,
        ...(leaf ? { text, fields } : {}),
        ...(n.t === 'svg'
          ? {
              artwork: fromSvg(
                n,
                (k) => data[k]?.value || '',
                data['site:template']?.value,
                data['site:appearance']?.value,
              ),
            }
          : {}),
        ...(n.t === 'a' ? { href: n.a.href || '' } : {}),
        ...(n.t === 'img' ? { src: n.a.src || '', alt: n.a.alt || '' } : {}),
      });
      if (
        ![
          'svg',
          'math',
          'video',
          'audio',
          'canvas',
          'iframe',
          'script',
          'style',
        ].includes(n.t)
      )
        n.c.forEach((child, j) =>
          walk(child, key + '.' + j, depth + 1, j, key, part),
        );
    }
    walk(l.ast, l.id + ':0', 1, 0, l.id);
  }
  return output;
}
