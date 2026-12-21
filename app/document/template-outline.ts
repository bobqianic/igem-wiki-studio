import { mergeSnapshot } from './property-merge';
import { nativeNavigation } from './navigation';
import { isSiteHeader } from '../site-header-layer';
import { DESIGN, type Design, pageRules, readDesign } from './template-design';
import { partAttributes } from './canvas-parts';
import { lucaNavigation } from '../site-menu';
import { layerOutline, type OutlineItem } from './template-tree';
import { pageLayers } from '../template-transform';
import { materialize } from './operations';
import { parseSavedLayout, nodeLocked } from './schema';

export function templateOutline(
  data: Record<string, { value: string }>,
  page: string,
  proposed?: Design,
): OutlineItem[] {
  const clean = { ...data, [DESIGN]: { value: '' } };
  const layers = pageLayers(clean, page).layers;
  const raw = parseSavedLayout(data['layout:' + page]?.value);
  if (!raw) return [];
  const layout = materialize(raw, layers);
  const items = layerOutline(layers, clean);
  const result: OutlineItem[] = [];
  const native = new Map<string, OutlineItem['headerPart']>();
  for (const n of layout.nodes) {
    if (n.deleted || !isSiteHeader(n, layout.nodes)) continue;
    native.set(n.id, 'header');
    for (const key of nativeNavigation(layout.nodes, n.id).ids)
      native.set(key, 'navigation');
    const children = layout.nodes.filter(
      (c) => c.parentId === n.id && !c.deleted,
    );
    const logo =
      children.find(
        (c) =>
          (c.vector || ['image', 'html'].includes(c.kind)) &&
          /logo/i.test(c.name || ''),
      ) || children.find((c) => c.kind === 'image' || c.vector);
    const name =
      children.find(
        (c) =>
          c.kind === 'button' && (c.linkTo === '/' || c.linkTo === '/home'),
      ) ||
      children.find(
        (c) => c.kind === 'button' && /brand|name/i.test(c.name || ''),
      ) ||
      (logo && children.find((c) => c.kind === 'button'));
    if (logo) native.set(logo.id, 'logo');
    if (name) native.set(name.id, 'name');
  }
  const footer = new Map<string, OutlineItem['footerPart']>();
  const section = layout.nodes.find(
    (n) =>
      !n.deleted &&
      n.kind === 'section' &&
      (n.siteRole === 'footer' ||
        n.id.startsWith('luca-footer-') ||
        /^footer$/i.test(n.name?.trim() || '')),
  );
  if (section) {
    footer.set(section.id, 'footer');
    const text = layout.nodes.filter(
      (n) => !n.deleted && n.parentId === section.id && n.kind === 'text',
    );
    const contact = text.find((n) => /contact/i.test(n.name || ''));
    const copy =
      text.find((n) => /brand/i.test(n.name || '')) ||
      text.find((n) => n !== contact);
    if (copy) footer.set(copy.id, 'copy');
    if (contact) footer.set(contact.id, 'contact');
  }
  for (const [index, id] of layout.order.entries()) {
    const node = layout.nodes.find((n) => n.id === id);
    if (!node || node.deleted) continue;
    const locked = nodeLocked(layout, id);
    const found = items.filter(
      (it) => it.key === id || it.key.startsWith(id + ':'),
    );
    if (found.length) {
      found[0].index = index;
      result.push(...found.map((item) => ({ ...item, locked })));
    } else {
      result.push({
        key: id,
        label: node.name || node.title || node.kind,
        parent: node.parentId || undefined,
        tag: node.kind,
        objectLink: node.objectLink,
        ...(node.vector ? { vectorDrawing: true } : {}),
        depth: 0,
        index,
        locked,
        region: 'main',
        ...(footer.has(id)
          ? {
              footerPart: footer.get(id),
              ...(node.kind === 'text'
                ? { footerHeading: node.title || '' }
                : {}),
            }
          : {}),
        ...(native.has(id) ? { headerPart: native.get(id) } : {}),
        ...(native.get(id) === 'logo' && (node.kind === 'html' || node.vector)
          ? { src: '', alt: node.alt || '' }
          : {}),
        ...(node.kind === 'html' && !node.vector
          ? {
              artwork: {
                markup: node.html || '',
                css: node.css || '',
                javascript: node.javascript || '',
              },
            }
          : {}),
        ...(node.kind === 'accordion' ? { textHeading: node.title || '' } : {}),
        ...(node.kind === 'text'
          ? { text: node.body || '', textHeading: node.title || '' }
          : {}),
        ...(node.kind === 'button'
          ? {
              text: node.linkLabel || node.title || '',
              href: node.linkTo || '',
            }
          : {}),
        ...(node.kind === 'image'
          ? {
              src: node.src || '',
              alt: node.alt || '',
              imageCrop: node.imageCrop,
              imageAspect: node.imageAspect,
            }
          : {}),
      });
      if (data['site:template']?.value === 'luca') {
        // These are real, independently addressable descendants. Build them
        // from the same IDs as the renderer, including pending menu changes.
        const part = (
          kind: Parameters<typeof partAttributes>[1],
          key: string,
          text: string,
          tag: string,
        ) => {
          result.push({
            key: partAttributes(id, kind, key)['data-template-key'],
            parent: id,
            label: text.slice(0, 80) || kind,
            tag,
            text,
            index,
            depth: 1,
            locked,
            region: 'main',
            ...(kind === 'nav' ? { headerPart: 'navigation' as const } : {}),
          });
        };
        if (node.caption) part('caption', '', node.caption, 'p');
        if (node.kind === 'accordion') {
          for (const entry of node.items || []) {
            part(
              'summary',
              entry.id,
              entry.title || 'Untitled section',
              'summary',
            );
            part('body', entry.id, entry.body, 'div');
          }
        }
        if (native.get(id) === 'header') {
          const rules = pageRules(
            proposed ?? readDesign(data[DESIGN]?.value),
            page,
          );
          const entries = rules.get(id)?.navigation ?? lucaNavigation(data);
          for (const entry of entries) {
            part(
              'nav',
              entry.id,
              entry.label,
              'links' in entry ? 'details' : 'a',
            );
            if ('links' in entry)
              for (const link of entry.links)
                part('nav', link.id, link.label, 'a');
          }
        }
      }
    }
  }
  return result;
}
export function resolvedOutline(items: OutlineItem[], d: Design, page: string) {
  const rules = pageRules(d, page);
  const mounts = new Map(
    d.mounts?.filter((m) => m.page === page).map((m) => [m.source, m]),
  );
  return items.map((it) => ({
    ...it,
    ...(mounts.has(it.key)
      ? {
          parent: mounts.get(it.key)!.parent || undefined,
          mount: mounts.get(it.key),
        }
      : {}),
    override: rules.get(it.key),
  }));
}

// Design overrides are sparse. Resolve inherited text lazily only when
// two editors both create an override on the same page for the first time.
export function mergeDesign(
  base: Design,
  live: Design,
  local: Design,
  conflicts: string[],
  data: () => Record<string, { value: string }>,
  preferLive = false,
  review?: import('./merge-review').MergeReview,
) {
  const outlines = new Map<string, Map<string, OutlineItem>>();
  return mergeSnapshot(
    base,
    live,
    local,
    conflicts,
    'design',
    preferLive,
    (scope, target) => {
      if (scope === '*' || scope.startsWith(':')) return;
      if (!outlines.has(scope))
        outlines.set(
          scope,
          new Map(
            templateOutline(data(), scope).map((item) => [item.key, item]),
          ),
        );
      const item = outlines.get(scope)?.get(target);
      return item
        ? { ...item, ...pageRules(base, scope).get(target) }
        : undefined;
    },
    review,
  );
}
