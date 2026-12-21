import { Animation, Graphic } from './effects';
import { ObjectLinkEditor, type LinkData } from '../object-link';
import { useState } from 'react';
import {
  ArrowDown,
  ArrowUpLeft,
  ArrowUp,
  ChevronLeft,
  Eye,
  EyeOff,
  LockKeyhole,
  RotateCcw,
} from 'lucide-react';
import {
  pageRules,
  tags,
  type Rule,
  type Design,
} from '../../document/template-design';
import { canContain, type OutlineItem } from '../../document/template-tree';
import { Group, ContentFields, Looks, Select, change } from './controls';
export function Structure({
  linkData,
  layout,
  nested,
  filter,
  items,
  design,
  edit,
  scope,
  current,
  setCurrent,
  page,
}: {
  layout?: React.ReactNode;
  linkData?: LinkData;
  nested?: boolean;
  filter: string;
  items: OutlineItem[];
  design: Design;
  edit: (d: Design) => void;
  scope: string;
  current: string;
  setCurrent: (v: string) => void;
  page: string;
}) {
  const [query, setQuery] = useState('');
  const selected = items.find((it) => it.key === current);
  const rules = pageRules(design, page);
  const at = (target: string) =>
    design.rules.find((it) => it.scope === scope && it.target === target);
  const mounts = new Map(
    design.mounts
      ?.filter((m) => m.page === page)
      .map((m) => [m.source, m.parent]),
  );
  const parentOf = (it: OutlineItem) =>
    mounts.get(it.key) ?? rules.get(it.key)?.parent ?? it.parent;
  const siblings = items
    .filter(
      (it) =>
        parentOf(it) === (selected ? parentOf(selected) : undefined) &&
        (!selected || selected.depth !== 0 || it.region === selected.region),
    )
    .sort(
      (a, b) =>
        (rules.get(a.key)?.order ?? a.index) -
        (rules.get(b.key)?.order ?? b.index),
    );
  const editRules = (changes: Rule[]) =>
    edit({
      ...design,
      rules: [
        ...design.rules.filter(
          (r) =>
            r.scope !== scope || !changes.some((c) => c.target === r.target),
        ),
        ...changes,
      ],
    });
  const update = (patch: Partial<Rule>) =>
    editRules([change<Rule>(at(current) || { target: current, scope }, patch)]);
  const move = (delta: number) => {
    if (!selected) return;
    const index = siblings.indexOf(selected);
    const other = siblings[index + delta];
    if (!other) return;
    const rank = (it: OutlineItem) => rules.get(it.key)?.order ?? it.index;
    editRules([
      { ...at(current), target: current, scope, order: rank(other) },
      { ...at(other.key), target: other.key, scope, order: rank(selected) },
    ]);
  };
  const row = (it: OutlineItem) => (
    <button className="ds-row" key={it.key} onClick={() => setCurrent(it.key)}>
      <span>{it.label}</span>
      {it.locked ? (
        <LockKeyhole size={13} />
      ) : rules.get(it.key)?.hidden ? (
        <EyeOff size={13} />
      ) : rules.has(it.key) ? (
        <i className="ds-dot" />
      ) : null}
      <small>{it.tag}</small>
    </button>
  );
  if (!selected) {
    const svgOnly = filter === 'svg';
    const term = query.trim().toLowerCase();
    const results = items.filter((it) => {
      if (
        svgOnly &&
        it.tag !== 'svg' &&
        !it.artwork &&
        !/\.svg(?:[?#]|$)/i.test(it.src || '')
      )
        return false;
      return (it.tag + ' ' + it.key + ' ' + it.label)
        .toLowerCase()
        .includes(term);
    });
    return (
      <>
        <input
          aria-label="Filter template elements"
          placeholder={svgOnly ? 'Search SVGs' : 'Search this page'}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {term || svgOnly ? (
          <div className="ds-list">
            {results.map(row)}
            {!results.length && items.length > 0 && (
              <p>
                {term ? 'No matches on this page.' : 'No SVGs on this page.'}
              </p>
            )}
          </div>
        ) : (
          ['header', 'main', 'footer'].map((region) => {
            const rows = items
              .filter((it) => !it.depth && it.region === region)
              .sort(
                (a, b) =>
                  (rules.get(a.key)?.order ?? a.index) -
                  (rules.get(b.key)?.order ?? b.index),
              );
            return rows.length ? (
              <Group
                key={region}
                label={
                  region === 'main'
                    ? 'Page body'
                    : region === 'header'
                      ? 'Header'
                      : 'Footer'
                }
              >
                {rows.map(row)}
              </Group>
            ) : null;
          })
        )}
        {!items.length && (
          <p>
            This page has no sections yet. Add a component or insert a section
            in the page editor.
          </p>
        )}
      </>
    );
  }
  const rule = at(current) || { scope, target: current },
    effective = rules.get(current);
  const nativeLink = selected.href !== undefined && effective?.objectLink === undefined;
  const destination = nativeLink ? effective?.href ?? selected.href : effective?.objectLink ?? selected.objectLink;
  const children = items
    .filter((it) => parentOf(it) === current)
    .sort(
      (a, b) =>
        (rules.get(a.key)?.order ?? a.index) -
        (rules.get(b.key)?.order ?? b.index),
    );
  const containers = items.filter(
    (it) =>
      it.key.startsWith(current.split(':')[0] + ':') &&
      canContain(it.tag) &&
      it.key !== current &&
      !it.key.startsWith(current + '.'),
  );
  const parent = parentOf(selected);

  const advanced = (
    <>
      <div className="ds-inline">
        <button
          title="Move earlier"
          disabled={
            siblings.indexOf(selected) <= 0 ||
            siblings[siblings.indexOf(selected) - 1]?.locked
          }
          onClick={() => move(-1)}
        >
          <ArrowUp size={14} />
        </button>
        <button
          title="Move later"
          disabled={
            siblings.at(-1) === selected ||
            siblings[siblings.indexOf(selected) + 1]?.locked
          }
          onClick={() => move(1)}
        >
          <ArrowDown size={14} />
        </button>
        <button onClick={() => update({ hidden: !effective?.hidden })}>
          {effective?.hidden ? (
            <>
              <Eye size={14} />
              Show
            </>
          ) : (
            <>
              <EyeOff size={14} />
              Hide
            </>
          )}
        </button>
        <button
          title="Reset element in this scope"
          disabled={!at(current)}
          onClick={() =>
            edit({
              ...design,
              rules: design.rules.filter((r) => r !== at(current)),
            })
          }
        >
          <RotateCcw size={14} />
        </button>
      </div>

      <Animation
        part={rule}
        base={{ motion: effective?.motion }}
        update={update}
      />
      {layout}
      {selected.depth > 0 && (
        <Group label="Element & position" open={false}>
          {selected.depth > 0 &&
            (tags as readonly string[]).includes(selected.tag) && (
              <Select
                label="Element"
                value={rule.tag || ''}
                items={[
                  ['', 'Original ' + selected.tag],
                  ...tags.map((t): [string, string] => [t, t]),
                ]}
                onChange={(tag) => update({ tag: tag || undefined })}
              />
            )}
          {mounts.has(current) && (
            <button
              type="button"
              className="ds-back"
              onClick={() =>
                edit({
                  ...design,
                  mounts: design.mounts?.filter(
                    (m) => m.page !== page || m.source !== current,
                  ),
                })
              }
            >
              Restore original parent
            </button>
          )}
          {!mounts.has(current) &&
            selected.depth > 1 &&
            containers.length > 0 && (
              <Select
                label="Move into"
                value={rule.parent || ''}
                items={[
                  ['', 'Original group'],
                  ...containers.map((it): [string, string] => [
                    it.key,
                    it.tag + ' · ' + it.label,
                  ]),
                ]}
                onChange={(p) => update({ parent: p || undefined })}
              />
            )}
        </Group>
      )}
      {children.length > 0 && (
        <Group label={'Child elements · ' + children.length} open={false}>
          <div className="ds-list">{children.map(row)}</div>
        </Group>
      )}
    </>
  );
  return (
    <>
      {selected.locked && <p>Locked in Layers</p>}
      {effective && effective.scope !== scope && (
        <p>
          Inherited settings come from{' '}
          {effective.scope === '*'
            ? 'all pages'
            : effective.scope === ':content'
              ? 'content pages'
              : 'a page override'}
          . Page overrides take priority.
        </p>
      )}
      <fieldset disabled={selected.locked}>
        <ContentFields
          part={{...rule, textRuns:effective?.textRuns}}
          text={effective?.text ?? selected.text}
          src={effective?.src ?? selected.src}
          alt={effective?.alt ?? selected.alt}
          update={update}
        />
        {linkData && (
          <Group label="Link" open={!!destination}>
            <ObjectLinkEditor
              key={current + scope}
              data={linkData}
              page={page}
              disabled={selected.locked}
              value={destination}
              onChange={href => update(nativeLink ? { href } : { objectLink: href })}
            />
          </Group>
        )}
        {selected.fields?.length && effective?.text !== undefined ? (
          <p>
            Template text overrides saved page text. Reset this element to show
            the original fields again.
          </p>
        ) : null}
        <Graphic
          key={current + scope}
          kind={selected.tag}
          src={effective?.src || selected.src}
          part={rule}
          base={{
            artwork: effective?.artwork || selected.artwork,
          }}
          update={update}
        />
        <Looks
          textFirst={selected.text !== undefined}
          style={rule.style || {}}
          onChange={(style) => update({ style })}
        />

        {nested ? (
          advanced
        ) : (
          <Group key={current} label="Advanced settings" open={false}>
            {advanced}
          </Group>
        )}
      </fieldset>
      <div className="ds-inline ds-element-nav">
        <button className="ds-back" onClick={() => setCurrent('')}>
          <ChevronLeft size={14} />
          Browse elements
        </button>
        {parent && !parent.includes('/') && (
          <button className="ds-back" onClick={() => setCurrent(parent)}>
            <ArrowUpLeft size={14} /> Parent
          </button>
        )}
      </div>
    </>
  );
}
