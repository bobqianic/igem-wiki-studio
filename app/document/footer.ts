import type { TemplateAst } from '../templates';
import type { AstNode } from '../template-transform';
import type { Rule, FooterLink } from './template-design';

export function orderFooterLinks<T extends { key: string }>(
  items: T[],
  order?: string[],
) {
  if (!order?.length) return items;
  const positions = new Map(order.map((key, i) => [key, i]));
  return [...items].sort(
    (a, b) =>
      (positions.get(a.key) ?? order.length) -
      (positions.get(b.key) ?? order.length),
  );
}

export function activeFooterLinks(rule?: Rule) {
  return (rule?.footerLinks ?? []).filter(
    (l): l is FooterLink & { text: string; href: string } =>
      !l.removed && !l.hidden && !!l.href && !!l.text,
  );
}

// Sort the link slots only. The logo and any inserted blocks retain their positions.
export function linkPicture(src: string, label: string, width = 80): AstNode {
  return {
    t: 'img',
    a: {
      src,
      alt: label,
      style:
        'width:' +
        width +
        'px;max-width:100%;height:auto;object-fit:contain;display:block',
    },
    c: [],
  };
}
export function footerContents(children: TemplateAst[], rule: Rule) {
  const isLink = (n: TemplateAst): n is AstNode =>
    typeof n === 'object' &&
    't' in n &&
    n.t === 'a' &&
    !!n.a['data-template-key'] &&
    !n.a.class?.split(/\s+/).some((c) => c === 'brand' || c === 'wiki-brand');
  const items = children
    .filter(isLink)
    .map((node) => ({ key: node.a['data-template-key'], node }));
  for (const link of activeFooterLinks(rule)) {
    items.push({
      key: link.id,
      node: {
        t: 'a',
        a: {
          href: link.href,
          'data-footer-link': link.id,
          'data-design-link-path': 'footer-' + link.id,
          ...(link.color ? { style: 'color:' + link.color } : {}),
        },
        c: [
          link.linkImage
            ? linkPicture(link.linkImage, link.text, link.linkWidth)
            : link.text,
        ],
      },
    });
  }
  const ordered = orderFooterLinks(items, rule.footerOrder);
  // A full-width brand would keep every empty auto-fit track alive. Keep
  // the responsive link grid independent of the brand and other blocks.
  if (rule.footerLayout === 'columns' && ordered.length) {
    const grid: AstNode = {
      t: 'div',
      a: {
        'data-footer-grid': '',
        role: 'navigation',
        'aria-label': 'Footer links',
      },
      c: ordered.map((item) => item.node),
    };
    const first = children.findIndex(isLink);
    const rest: TemplateAst[] = children.filter((n) => !isLink(n));
    rest.splice(first < 0 ? rest.length : first, 0, grid);
    return rest;
  }
  let i = 0;
  return [
    ...children.map((n) => (isLink(n) ? ordered[i++].node : n)),
    ...ordered.slice(i).map((v) => v.node),
  ];
}
