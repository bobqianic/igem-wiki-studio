import type { CanvasLayout, CanvasNode, SidebarAppearance } from './schema';
import { sectionAnchor } from '../section-links';

type Link = { key: string; label: string };
type Menu = { id: string; name: string; links: Link[] };

const compact: SidebarAppearance = {
  preset: 'minimal',
  start: 'compact',
  placement: 'overlay',
  side: 'right',
  markers: 'hexagons',
  preview: 'title',
  spacing: 9,
  color: '#514331',
  accent: '#c58011',
};

function label(node: CanvasNode) {
  return (node.indexLabel || node.title || node.name || 'Section')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

// Studio, the published page and MCP must agree even before a browser renders
// the site. Only take over dedicated chapter lists, never mixed navigation,
// dropdowns, header logos, external URLs, or arbitrary custom HTML.
export function sidebarPlan(
  layout: CanvasLayout,
  enabled: boolean,
  appearance?: SidebarAppearance,
  page = 'home',
) {
  const settings = layout.pageIndex;
  const nodes = new Map(layout.nodes.map((n) => [n.id, n]));
  const children = new Map<string, CanvasNode[]>();
  const anchors = new Map<string, CanvasNode>();
  const candidates: CanvasNode[] = [];
  const sections: Link[] = [];
  for (const id of layout.order) {
    const n = nodes.get(id);
    if (!n || n.deleted || n.hidden) continue;
    if (n.parentId) {
      if (!children.has(n.parentId)) children.set(n.parentId, []);
      children.get(n.parentId)!.push(n);
    }
    if (
      n.kind !== 'section' ||
      n.siteRole ||
      id === 'custom-content'
    )
      continue;
    if (n.behavior === 'navigation') {
      if (!n.parentId) candidates.push(n);
      continue;
    }
    if (n.parentId && n.parentId !== 'custom-content') continue;
    anchors.set('#' + sectionAnchor(id), n);
    if (
      n.behavior !== 'marquee' &&
      !/\b(header|footer|navigation)\b/i.test(n.name || '')
    )
      sections.push({ key: 'section:' + id, label: label(n) });
  }
  const menus: Menu[] = [];
  for (const node of candidates) {
    const buttons = children.get(node.id) || [];
    const links = new Map<string, Link>();
    const bound = node.id === settings?.navigationId;
    if ((!bound && buttons.length < 2) || buttons.length > 512) continue;
    const dedicated = buttons.every((button) => {
      if (
        button.kind !== 'button' ||
        button.behavior ||
        children.has(button.id)
      )
        return false;
      const href = button.objectLink || button.linkTo || '';
      const fragment = href.indexOf('#section-');
      if (fragment < 0) return false;
      const route = href.slice(0, fragment);
      if (
        route &&
        route !== '/' + page &&
        route !== '/' + page + '/' &&
        !(page === 'home' && route === '/')
      )
        return false;
      const target = anchors.get(href.slice(fragment));
      if (!target) return bound;
      const key = 'section:' + target.id;
      if (links.has(key)) return false;
      links.set(key, {
        key,
        label: (
          button.linkLabel?.trim() ||
          button.title ||
          label(target)
        ).slice(0, 160),
      });
      return true;
    });
    if (dedicated && (links.size >= 2 || bound))
      menus.push({
        id: node.id,
        name: node.name || 'Chapter menu',
        links: [...links.values()],
      });
  }
  const suggested = menus.length === 1 ? menus[0] : undefined;
  const menu = settings?.navigationId
    ? menus.find((m) => m.id === settings.navigationId)
    : enabled
      ? suggested
      : undefined;
  const source = settings?.source || (menu ? 'menu' : 'headings');
  const links =
    source === 'menu'
      ? menu?.links
      : source === 'sections'
        ? sections
        : source === 'manual'
          ? []
          : undefined;
  return {
    menus,
    suggested,
    menu,
    sections,
    source,
    links,
    appearance: appearance || (menu ? compact : undefined),
  };
}
