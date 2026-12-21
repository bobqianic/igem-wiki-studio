import type { CanvasNode } from '../canvas-schema';
import type { AstNode } from '../template-transform';
import type { NavEntry, NavLink } from './template-design';
import { partAttributes } from './canvas-parts';

export function nativeNavigation(nodes: CanvasNode[], header: string) {
  const children = (id: string) =>
    nodes.filter((n) => !n.deleted && n.parentId === id);
  const top = children(header);
  const brand =
    top.find(
      (c) => c.kind === 'button' && ['/', '/home'].includes(c.linkTo || ''),
    ) ||
    top.find((c) => c.kind === 'button' && /brand|name/i.test(c.name || '')) ||
    top.find((c) => c.kind === 'button');
  const ids = new Set<string>();
  const items: NavEntry[] = [];
  const link = (c: CanvasNode): NavLink => ({
    id: 'nav-' + ids.size,
    label: c.linkLabel || c.title || c.name || 'Link',
    href: c.linkTo || '/',
  });
  for (const c of top) {
    if (c === brand) continue;
    if (c.kind === 'button' && c.linkTo) {
      ids.add(c.id);
      items.push(link(c));
    }
    if (c.kind !== 'section') continue;
    const group = children(c.id);
    const nested = group.flatMap((v) => [v, ...children(v.id)]);
    const links = nested.filter((v) => v.kind === 'button' && v.linkTo);
    if (!links.length) continue;
    ids.add(c.id);
    const title = group.find((v) => v.kind === 'text');
    items.push({
      id: 'nav-' + ids.size,
      label:
        title?.title ||
        title?.body ||
        c.name?.replace(/^menu\s+/i, '') ||
        'Menu',
      links: links.map((n) => {
        ids.add(n.id);
        return link(n);
      }),
    });
    nested.forEach((v) => ids.add(v.id));
  }
  return { items, ids };
}

export function navigationAst(menu: NavEntry[], owner?: string): AstNode[] {
  const label = (v: NavEntry): AstNode | string =>
    owner
      ? { t: 'span', a: { 'data-part-label': '' }, c: [{ f: v.id }] }
      : v.label;
  const link = (v: NavLink): AstNode => ({
    t: 'a',
    a: {
      href: v.href,
      'data-nav-id': v.id,
      'data-design-link-path': 'nav-' + v.id,
      ...(owner && partAttributes(owner, 'nav', v.id)),
    },
    c: [label(v)],
  });
  return menu.map(
    (v): AstNode =>
      'links' in v
        ? {
            t: 'details',
            a: {
              class: 'nav-group',
              name: 'studio-navigation',
              'data-nav-id': v.id,
              ...(owner && partAttributes(owner, 'nav', v.id)),
            },
            c: [
              {
                t: 'summary',
                a: {},
                c: [
                  label(v),
                  { t: 'span', a: { 'aria-hidden': 'true' }, c: ['\u2304'] },
                ],
              },
              { t: 'div', a: { class: 'nav-dropdown' }, c: v.links.map(link) },
            ],
          }
        : link(v),
  );
}
