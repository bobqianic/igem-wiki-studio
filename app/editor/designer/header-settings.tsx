import { ToolPicker } from '../pickers';
import { useState } from 'react';
import {
  AlignCenter,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  LayoutTemplate,
  ListPlus,
  PanelLeft,
  PanelRight,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { nativeNavigation } from '../../document/navigation';
import { lucaNavigation, resolveMenu } from '../../site-menu';
import type { NavEntry, NavLink, Rule } from '../../document/template-design';
import type { OutlineItem } from '../../document/template-tree';
import { parseSavedLayout } from '../../document/schema';
import { uid } from './controls';
import { LinkDestination } from './footer-settings';

type Props = {
  data: Parameters<typeof resolveMenu>[0];
  page: string;
  pages: { slug: string; title: string }[];
  root: OutlineItem;
  items: OutlineItem[];
  value?: Rule;
  local?: Rule;
  effective: (it: OutlineItem) => Rule | undefined;
  patch: (change: Partial<Rule>) => void;
};
function defaultEntries({
  data,
  page,
  root,
  items,
  effective,
  pages,
}: Props): NavEntry[] {
  if (!root.key.includes(':')) {
    if (data['site:template']?.value === 'luca' && data['site:menu']?.value)
      return lucaNavigation(data);
    const layout = parseSavedLayout(data['layout:' + page]?.value);
    return layout
      ? nativeNavigation(
          layout.order.flatMap((id) => layout.nodes.filter((n) => n.id === id)),
          root.key,
        ).items
      : [];
  }
  const nav = items.find(
    (it) => it.headerPart === 'navigation' && it.tag === 'nav',
  );
  const entries: NavEntry[] = [];
  const menu = resolveMenu(data);
  const visible = (it: OutlineItem) => !effective(it)?.hidden;
  const text = (it: OutlineItem) =>
    (effective(it)?.text || it.text || it.label).trim();
  const link = (it: OutlineItem): NavLink => ({
    id: 'link-' + it.key.replace(/[^a-z0-9-]/gi, '-'),
    label: text(it),
    href: effective(it)?.href || it.href || '/',
  });
  const present = (l: NavLink) =>
    !l.href.startsWith('/') ||
    l.href === '/' ||
    pages.some((p) => '/' + p.slug === l.href.split('#')[0]);
  for (const it of items.filter(
    (i) => nav && i.parent === nav.key && visible(i),
  )) {
    if (it.tag === 'a') entries.push(link(it));
    if (it.tag !== 'details' || menu.custom) continue;
    const descendants = items.filter(
      (i) => i.key.startsWith(it.key + '.') && visible(i),
    );
    const summary = descendants.find((i) => i.tag === 'summary');
    const links = descendants
      .filter((i) => i.tag === 'a')
      .map(link)
      .filter(present);
    if (links.length)
      entries.push({
        id: 'group-' + entries.length,
        label: summary
          ? text(summary)
              .replace(/\s*[\u2304\u25be\u25bc\u2228]\s*$/u, '')
              .trim()
          : 'Menu',
        links,
      });
  }
  if (menu.custom || !entries.some((it) => 'links' in it))
    for (const g of menu.groups) {
      if (g.pages.length)
        entries.push({
          id: 'group-' + entries.length,
          label: g.label,
          links: g.pages.map((p) => ({
            id: 'link-' + p.slug,
            label: p.title,
            href: '/' + p.slug,
          })),
        });
    }
  return entries;
}
const layouts = [
  ['template', 'Template', LayoutTemplate],
  ['row', 'Logo left', PanelLeft],
  ['center', 'Centered', AlignCenter],
  ['reverse', 'Logo right', PanelRight],
] as const;
export function HeaderSettings(props: Props) {
  const { page, pages, value, local, patch } = props;
  const entries = value?.navigation ?? defaultEntries(props);
  const [expanded, expand] = useState('');
  const [nested, open] = useState('');
  const [fresh, focus] = useState('');
  const update = (navigation: NavEntry[]) => patch({ navigation });
  const newLink = (): NavLink => ({ id: uid(), label: 'New link', href: '/' });
  function add(group = false) {
    const entry = group
      ? { id: uid(), label: 'New dropdown', links: [newLink()] }
      : newLink();
    update([...entries, entry]);
    expand(entry.id);
    open('links' in entry ? entry.links[0].id : '');
    focus(entry.id);
  }
  const groups = entries.filter((item) => 'links' in item);
  function transfer(link: NavLink, destination: string) {
    const next = entries
      .filter((it) => it.id !== link.id)
      .map((it) => {
        if (!('links' in it)) return it;
        const links = it.links.filter((v) => v.id !== link.id);
        if (it.id === destination) links.push(link);
        return { ...it, links };
      });
    if (!destination) next.push(link);
    update(next);
    expand(destination || link.id);
    open(destination ? link.id : '');
  }
  function rows(
    list: NavEntry[],
    save: (items: NavEntry[]) => void,
    child = false,
  ) {
    const toggle = child ? open : expand;
    return list.map((item, i) => {
      const isOpen = item.id === (child ? nested : expanded);
      const replace = (v: NavEntry) =>
        save(list.map((it) => (it.id === item.id ? v : it)));
      const move = (delta: number) => {
        const next = [...list];
        next.splice(i + delta, 0, ...next.splice(i, 1));
        save(next);
      };
      return (
        <div
          key={item.id}
          className="identity-action"
          data-expanded={isOpen || undefined}
        >
          <div className="footer-link-row">
            <button
              type="button"
              className="footer-edit"
              aria-expanded={isOpen}
              onClick={() => toggle(isOpen ? '' : item.id)}
            >
              <ChevronDown size={14} />
              <span>{item.label || 'Untitled'}</span>
              {'links' in item && (
                <small>
                  {item.links.length}{' '}
                  {item.links.length === 1 ? 'link' : 'links'}
                </small>
              )}
            </button>
            <button
              type="button"
              aria-label={'Move ' + item.label + ' up'}
              title="Move up"
              disabled={!i}
              onClick={() => move(-1)}
            >
              <ArrowUp size={14} />
            </button>
            <button
              type="button"
              aria-label={'Move ' + item.label + ' down'}
              title="Move down"
              disabled={i === list.length - 1}
              onClick={() => move(1)}
            >
              <ArrowDown size={14} />
            </button>
            <button
              type="button"
              aria-label={'Remove ' + item.label}
              title="Remove"
              onClick={() => save(list.filter((it) => it.id !== item.id))}
            >
              <Trash2 size={14} />
            </button>
          </div>
          {isOpen && (
            <div className="footer-link-fields navigation-fields">
              <label className="identity-field">
                <span>{'links' in item ? 'Dropdown name' : 'Link label'}</span>
                <input
                  type="text"
                  maxLength={160}
                  value={item.label}
                  autoFocus={item.id === fresh}
                  onFocus={(e) => {
                    if (fresh === item.id) {
                      e.target.select();
                      focus('');
                    }
                  }}
                  onChange={(e) => replace({ ...item, label: e.target.value })}
                />
              </label>
              {'links' in item ? (
                <div className="nav-children">
                  <button
                    className="footer-add"
                    type="button"
                    onClick={() => {
                      const v = newLink();
                      replace({ ...item, links: [...item.links, v] });
                      open(v.id);
                      focus(v.id);
                    }}
                  >
                    <Plus size={14} />
                    Add link to dropdown
                  </button>
                  {rows(
                    item.links,
                    (links) => replace({ ...item, links: links as NavLink[] }),
                    true,
                  )}
                </div>
              ) : (
                <>
                  <LinkDestination
                    label="Destination"
                    linkName={item.label}
                    pages={pages}
                    page={page}
                    footer={false}
                    href={item.href}
                    canReset={false}
                    onChange={(href) => replace({ ...item, href: href ?? '/' })}
                  />
                  {!!groups.length && (
                    <div className="identity-field">
                      <span>Menu</span>
                      <ToolPicker
                        showLabel
                        name="Move link to menu"
                        className="ds-choice"
                        options={[
                          { label: 'Top level', value: '@top' },
                          ...groups.map((g) => ({
                            label: g.label || 'Untitled',
                            value: g.id,
                          })),
                        ]}
                        value={child ? expanded : '@top'}
                        onChange={(v) => transfer(item, v === '@top' ? '' : v)}
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      );
    });
  }
  return (
    <section className="header-settings">
      <div className="identity-heading">
        <strong>Navigation</strong>
        <button
          type="button"
          className="identity-reset"
          aria-label="Reset navigation"
          title="Restore inherited menu"
          disabled={!local?.navigation}
          onClick={() => patch({ navigation: undefined })}
        >
          <RotateCcw size={14} />
        </button>
      </div>
      <div className="link-create">
        <button type="button" className="footer-add" onClick={() => add()}>
          <Plus size={15} />
          Add link
        </button>
        <button type="button" className="footer-add" onClick={() => add(true)}>
          <ListPlus size={16} />
          Add dropdown
        </button>
      </div>
      {rows(entries, update)}
      <div className="identity-heading">
        <strong>Header layout</strong>
        <button
          type="button"
          className="identity-reset"
          aria-label="Reset header layout"
          disabled={
            !local?.headerLayout &&
            local?.headerGap === undefined &&
            local?.headerPadding === undefined
          }
          onClick={() =>
            patch({
              headerLayout: undefined,
              headerGap: undefined,
              headerPadding: undefined,
            })
          }
        >
          <RotateCcw size={14} />
        </button>
      </div>
      <div
        className="footer-layout-options"
        role="group"
        aria-label="Header layout"
      >
        {layouts.map(([mode, label, Icon]) => (
          <button
            key={mode}
            type="button"
            aria-pressed={(value?.headerLayout || 'template') === mode}
            onClick={() => patch({ headerLayout: mode })}
          >
            <Icon size={19} strokeWidth={1.6} />
            {label}
          </button>
        ))}
      </div>
      <details className="footer-spacing">
        <summary>
          Spacing
          <ChevronDown size={14} />
        </summary>
        {(['headerGap', 'headerPadding'] as const).map((key, i) => (
          <div key={key} className="identity-row identity-size">
            <span>{i ? 'Padding' : 'Gap'}</span>
            <input
              type="range"
              min={0}
              max={96}
              value={value?.[key] ?? 16}
              aria-label={i ? 'Header padding' : 'Header gap'}
              onChange={(e) => patch({ [key]: e.target.valueAsNumber })}
            />
            <output>
              {value?.[key] === undefined ? 'Auto' : value[key] + ' px'}
            </output>
            <button
              className="identity-reset"
              type="button"
              aria-label={i ? 'Reset header padding' : 'Reset header gap'}
              disabled={local?.[key] === undefined}
              onClick={() => patch({ [key]: undefined })}
            >
              <RotateCcw size={14} />
            </button>
          </div>
        ))}
      </details>
    </section>
  );
}
