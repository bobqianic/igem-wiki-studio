import { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Columns2,
  FileText,
  Monitor,
  Smartphone,
  Tablet,
} from 'lucide-react';
import { diffWordsWithSpace, diffLines } from 'diff';
import type { CanvasContextValue } from '../../page-canvas';
import {
  DESIGN,
  matchesScope,
  pageRules,
  type Design,
} from '../../document/template-design';
import { templateOutline } from '../../document/template-outline';
import { sameSnapshot } from '../../document/property-merge';
import {
  designChanges,
  restoreElements,
  type Side,
  type VersionChange,
} from '../../document/design-history';
import { ToolPicker } from '../pickers';
import { DesignPreview, type CompareCanvas } from './preview';
import './version-comparison.css';

type Saved = {
  version: number;
  design: Design;
  history: { version: number; author: string; saved: number }[];
};
type Pair = [Design, Design];
type Page = { slug: string; title: string };
const sides = [0, 1] as const;
const nice = (s: string) =>
  s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (x) => x.toUpperCase());
const title = (n: number) => (n === 0 ? 'Original design' : 'Revision ' + n);
function summary(c: VersionChange, pageName: (id: string) => string) {
  if (c.id.startsWith('theme:')) return 'Site theme';
  if (c.scope === ':shared')
    return (
      'Shared block · ' +
      c.targets.length +
      ' linked ' +
      (c.targets.length === 1 ? 'copy' : 'copies')
    );
  if (c.scope === ':library') return 'Component library';
  if (c.scope === '*') return 'All pages';
  if (c.scope === ':content') return 'All except home';
  return pageName(c.scope);
}
function plain(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function renderValue(v: unknown) {
  if (v === undefined) return 'Not set';
  if (v === null) return 'None';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'string') return v || 'Empty';
  return JSON.stringify(v, null, 2);
}
function fields(change: VersionChange, inherit: Record<string, unknown>[]) {
  const list: { path: string; a: unknown; b: unknown }[] = [];
  function walk(a: unknown, b: unknown, path: string[]) {
    if (sameSnapshot(a, b)) return;
    if ((plain(a) || a === undefined) && (plain(b) || b === undefined)) {
      const old = a ?? {},
        next = b ?? {};
      const keys = new Set([...Object.keys(old), ...Object.keys(next)]);
      if (keys.size) {
        for (const key of keys) walk(old[key], next[key], [...path, key]);
        return;
      }
    }
    const label =
      path
        .filter((k) => k !== 'settings')
        .map(nice)
        .join(' / ') ||
      (change.id.startsWith('hidden:') ? 'Visible' : nice(change.label));
    const inherited = (i: Side) => {
      if (path[0] !== 'settings') return;
      let value: unknown = inherit[i];
      for (const key of path.slice(1))
        value = plain(value) ? value[key] : undefined;
      return value;
    };
    function shown(v: unknown, i: Side) {
      const original = inherited(i);
      return v === undefined && original !== undefined
        ? renderValue(original) + ' (inherited)'
        : v;
    }
    list.push({ path: label, a: shown(a, 0), b: shown(b, 1) });
  }
  walk(change.values[0], change.values[1], []);
  return list;
}

function Delta({ a, b }: { a: unknown; b: unknown }) {
  const before = renderValue(a),
    after = renderValue(b);
  const chunks = useMemo(() => {
    if (
      before.length + after.length > 80000 ||
      a === undefined ||
      b === undefined
    )
      return;
    return (
      diffWordsWithSpace(before, after, { maxEditLength: 384 }) ??
      diffLines(before, after, { maxEditLength: 256 })
    );
  }, [before, after, a, b]);
  return (
    <div className="vc-delta">
      {sides.map((i) => {
        const value = i ? after : before;
        return (
          <div key={i} data-side={i}>
            {/^#[0-9a-f]{6}$/i.test(value) && (
              <i style={{ background: value }} />
            )}
            {chunks ? (
              chunks.map((part, k) => {
                if (i ? part.removed : part.added) return null;
                return part.added || part.removed ? (
                  <mark key={k}>{part.value}</mark>
                ) : (
                  part.value
                );
              })
            ) : (
              <mark>{value}</mark>
            )}
          </div>
        );
      })}
    </div>
  );
}

function SidePreview({
  design,
  version,
  ctx,
  page,
  comparison,
}: {
  design: Design;
  version: number;
  ctx: CanvasContextValue;
  page: string;
  comparison: CompareCanvas;
}) {
  const data = useMemo(
    () => ({
      ...ctx.data,
      [DESIGN]: { value: JSON.stringify(design), version, author: '' },
    }),
    [ctx.data, design, version],
  );
  return (
    <DesignPreview ctx={ctx} page={page} data={data} comparison={comparison} />
  );
}

export function VersionComparison({
  ctx,
  pages,
  page: initialPage,
  current,
  start,
  blocked,
  load,
  save,
  close,
}: {
  ctx: CanvasContextValue;
  pages: Page[];
  page: string;
  current: Saved;
  start: { version: number | null; design: Design; base: number };
  blocked: boolean;
  load: (v: number) => Promise<Design>;
  save: (design: Design) => Promise<void>;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const [baseline] = useState(current);
  const stale = start.base !== current.version;
  const [pair, setPair] = useState<Pair>([start.design, baseline.design]);
  const [versions, setVersions] = useState<[number, number]>([
    start.version ?? -1,
    baseline.version,
  ]);
  const [page, setPage] = useState(initialPage);
  const [width, setWidth] = useState(0);
  const [focus, setFocus] = useState('');
  const [choices, setChoices] = useState(new Map<string, Side>());
  const [review, setReview] = useState(false);
  const [pending, setPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const scroll = useRef<CompareCanvas['scroll']>({
    panes: [],
    ignore: [-1, -1],
  });
  const changes = useMemo(() => designChanges(...pair), [pair]);
  const proposal = useMemo(() => {
    if (!choices.size) return {};
    try {
      const next = restoreElements(baseline.design, changes, choices);
      const diff = designChanges(baseline.design, next);
      if (!diff.length)
        return { error: 'These values already match the current design.' };
      return { next, diff };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [baseline, changes, choices]);
  const examining = review && !!proposal.next;
  const showing = useMemo<Pair>(
    () => (examining ? [baseline.design, proposal.next!] : pair),
    [baseline, pair, examining, proposal.next],
  );
  const items = examining ? proposal.diff! : changes;
  const active = items.find((c) => c.id === focus);
  // A block may be archived inside a whole component in one pair and
  // individually changed in another. Check the actual action against live data.
  const alreadyCurrent = useMemo(
    () =>
      sides.map((side) => {
        if (!active || examining) return false;
        if (pair[side] === baseline.design) return true;
        try {
          const next = restoreElements(
            baseline.design,
            [active],
            new Map([[active.id, side]]),
          );
          return !designChanges(baseline.design, next).length;
        } catch {
          // The user may need to select a dependent item in the same restore.
          return false;
        }
      }),
    [active, examining, baseline, pair],
  );
  const outlines = useMemo(
    () => new Map(templateOutline(ctx.data, page).map((o) => [o.key, o])),
    [ctx.data, page],
  );
  const inherited = useMemo(() => {
    if (!active || !active.id.startsWith('element:')) return [{}, {}];
    const key = active.targets[0];
    return showing.map((d) => {
      const without = {
        ...d,
        rules: d.rules.filter(
          (r) =>
            active.scope !== '*' &&
            r.target === key &&
            r.scope !== active.scope &&
            (r.scope === '*' ||
              (r.scope === ':content' && active.scope !== ':content')),
        ),
      };
      return { ...outlines.get(key), ...pageRules(without, page).get(key) };
    });
  }, [active, showing, page, outlines]);
  const pageName = (id: string) =>
    pages.find((p) => p.slug === id)?.title || id;
  function label(c: VersionChange) {
    if (c.id.startsWith('theme:')) return nice(c.label);
    if (c.label) return c.label;
    const target = c.targets[0];
    const local = matchesScope(c.scope, page) && outlines.get(target);
    for (const entry of c.values)
      if (
        plain(entry) &&
        plain(entry.settings) &&
        typeof entry.settings.text === 'string'
      )
        return entry.settings.text.slice(0, 60);
    return local ? local.label || local.tag : target;
  }
  function pageFor(c: VersionChange) {
    if (c.scope === ':library' || c.scope === ':shared') {
      const refs = showing.flatMap((d) =>
        d.placements.filter((p) =>
          c.targets.some((t) => t === p.id || t.startsWith(p.id + '/')),
        ),
      );
      if (refs.some((p) => matchesScope(p.scope, page))) return page;
      return (
        pages.find((item) => refs.some((p) => matchesScope(p.scope, item.slug)))
          ?.slug ?? page
      );
    }
    return matchesScope(c.scope, page)
      ? page
      : (pages.find((p) => matchesScope(c.scope, p.slug))?.slug ?? page);
  }
  function open(c: VersionChange) {
    setFocus(c.id);
    setPage(pageFor(c));
  }
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = list.current?.querySelector<HTMLElement>(
      '[data-expanded="true"]',
    );
    if (row && list.current) {
      const container = list.current;
      const offset =
        row.getBoundingClientRect().top - container.getBoundingClientRect().top;
      if (offset < 0 || offset + row.offsetHeight > container.clientHeight)
        container.scrollTop += offset - 5;
    }
  }, [focus, examining]);
  const highlights = useMemo(() => {
    const byTarget = new Map<string, VersionChange[]>();
    for (const c of items) {
      if (
        ![':shared', ':library'].includes(c.scope) &&
        !matchesScope(c.scope, page)
      )
        continue;
      for (const key of c.targets) {
        const rows = byTarget.get(key) ?? [];
        rows.push(c);
        byTarget.set(key, rows);
      }
    }
    const targets = new Set(byTarget.keys());
    return sides.map(
      (side): CompareCanvas => ({
        title: side ? 'Right version' : 'Left version',
        side,
        width,
        targets,
        focus: active?.targets ?? [],
        scroll: scroll.current,
        pick: (key) => {
          const rows = byTarget.get(key);
          if (!rows) return;
          const next =
            (rows.findIndex((c) => c.id === active?.id) + 1) % rows.length;
          setQuery('');
          setFocus(rows[next].id);
        },
      }),
    );
  }, [items, active, page, width]);

  const options = [
    {
      value: String(baseline.version),
      label: title(baseline.version) + ' (current)',
    },
    ...baseline.history.map((h) => ({
      value: String(h.version),
      label: title(h.version),
      hint: new Date(h.saved).toLocaleDateString(),
    })),
    ...(start.version === null
      ? [{ value: '-1', label: 'Original template' }]
      : []),
  ];
  async function changeVersion(i: Side, n: number) {
    if (pending || versions[i] === n) return;
    setError('');
    setPending(true);
    try {
      let next: Pair;
      let numbers: [number, number];
      if (n === versions[1 - i]) {
        next = [pair[1], pair[0]];
        numbers = [versions[1], versions[0]];
      } else {
        const value =
          n === baseline.version
            ? baseline.design
            : n === -1
              ? start.design
              : await load(n);
        next = [...pair];
        numbers = [...versions];
        next[i] = value;
        numbers[i] = n;
      }
      setPair(next);
      setVersions(numbers);
      setChoices(new Map());
      setFocus('');
      setQuery('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  async function apply() {
    if (saving || blocked || stale || !proposal.next || !examining) return;
    setError('');
    setSaving(true);
    try {
      await save(proposal.next);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }
  function toggleReview() {
    setReview(!examining);
    setQuery('');
    const first = examining
      ? changes.find((c) => choices.has(c.id))
      : proposal.diff?.[0];
    if (first) open(first);
    else setFocus('');
    setError('');
    if (list.current) list.current.scrollTop = 0;
  }
  function back() {
    if (saving) return;
    if (examining) toggleReview();
    else close();
  }
  const filter = query.toLowerCase().trim();
  const visible = filter
    ? items.filter((c) =>
        [label(c), summary(c, pageName), ...c.targets]
          .join(' ')
          .toLowerCase()
          .includes(filter),
      )
    : items;
  const message = stale
    ? 'The design changed. Reopen the comparison to restore against the latest version.'
    : error ||
      proposal.error ||
      (blocked && !saving
        ? 'Finish saving your current edits before restoring.'
        : '');
  return createPortal(
    <dialog
      className="ds vc"
      aria-label="Compare versions"
      ref={dialog}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        back();
      }}
    >
      <div className="vc-shell">
        <header className="vc-top">
          <button
            onClick={back}
            disabled={saving}
            aria-label={examining ? 'Back to comparison' : 'Back to history'}
          >
            <ArrowLeft size={16} />
          </button>
          <strong>{examining ? 'Review restore' : 'Compare versions'}</strong>
          <div className="vc-spacer" />
          <ToolPicker
            name="Comparison page"
            options={pages.map((p) => ({
              value: p.slug,
              label: p.title || p.slug,
              icon: FileText,
            }))}
            value={page}
            onChange={(v) => {
              setPage(v);
              setFocus('');
            }}
          />
          <ToolPicker
            name="Comparison width"
            value={String(width)}
            onChange={(v) => setWidth(Number(v))}
            options={[
              { label: 'Fit', value: '0', icon: Columns2 },
              { label: 'Desktop', value: '1440', icon: Monitor },
              { label: 'Tablet', value: '820', icon: Tablet },
              { label: 'Phone', value: '390', icon: Smartphone },
            ]}
          />
        </header>
        <div className="vc-body">
          {sides.map((i) => (
            <section className="vc-pane" data-side={i} key={i}>
              <div className="vc-caption">
                <i />
                {examining ? (
                  <strong>{i ? 'After restore' : 'Current design'}</strong>
                ) : (
                  <ToolPicker
                    name={i ? 'Right revision' : 'Left revision'}
                    value={String(versions[i])}
                    options={options}
                    disabled={pending}
                    onChange={(n) => void changeVersion(i, Number(n))}
                  />
                )}
              </div>
              <SidePreview
                ctx={ctx}
                page={page}
                comparison={highlights[i]}
                design={showing[i]}
                version={
                  examining ? baseline.version : Math.max(0, versions[i])
                }
              />
            </section>
          ))}
          <aside className="vc-changes">
            <div className="vc-heading">
              <strong>
                {items.length} {items.length === 1 ? 'change' : 'changes'}
              </strong>
              {!examining && choices.size > 0 && (
                <button
                  className="vc-clear"
                  onClick={() => setChoices(new Map())}
                >
                  Clear selection
                </button>
              )}
            </div>
            {!examining && (
              <p>
                Both designs use current page content. Choose which changes to
                restore.
              </p>
            )}
            {items.length > 5 && (
              <input
                type="search"
                aria-label="Filter changes"
                placeholder="Find an element or page"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            )}
            <div className="vc-list" ref={list}>
              {!visible.length && (
                <p>
                  {items.length
                    ? 'No matching elements.'
                    : 'These designs are identical.'}
                </p>
              )}
              {visible.map((c) => {
                const expanded = c === active;
                const choice = choices.get(c.id);
                return (
                  <section
                    key={c.id}
                    data-expanded={expanded}
                    data-picked={!examining && choice !== undefined}
                    className="vc-row"
                  >
                    <button
                      className="vc-item"
                      aria-expanded={expanded}
                      onClick={() => (expanded ? setFocus('') : open(c))}
                    >
                      <span>
                        <strong>{label(c)}</strong>
                        <small>
                          {summary(c, pageName)}
                          {!examining && choice !== undefined
                            ? ' · ' +
                              (choice ? 'Right selected' : 'Left selected')
                            : ''}
                        </small>
                      </span>
                      {!examining && choice !== undefined ? (
                        <Check size={16} />
                      ) : (
                        <ChevronRight size={15} />
                      )}
                    </button>
                    {expanded && (
                      <div className="vc-details">
                        {fields(c, inherited).map(({ path, a, b }, index) => (
                          <div key={index}>
                            <strong>{path}</strong>
                            <Delta a={a} b={b} />
                          </div>
                        ))}
                        {!examining && (
                          <div className="vc-options">
                            {sides.map((i) => {
                              const same = alreadyCurrent[i];
                              return (
                                <button
                                  key={i}
                                  data-side={i}
                                  disabled={blocked || stale || pending || same}
                                  aria-pressed={choice === i}
                                  onClick={() => {
                                    setChoices((prev) => {
                                      const next = new Map(prev);
                                      if (choice === i) next.delete(c.id);
                                      else next.set(c.id, i);
                                      return next;
                                    });
                                    setError('');
                                  }}
                                >
                                  {choice === i && <Check size={14} />}
                                  {same
                                    ? 'Current'
                                    : i
                                      ? 'Use right'
                                      : 'Use left'}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
            <footer>
              {message && <div role="status">{message}</div>}
              {examining ? (
                <button
                  className="ds-primary"
                  disabled={saving || stale || blocked}
                  onClick={() => void apply()}
                >
                  {saving ? 'Restoring…' : 'Restore selected'}
                </button>
              ) : (
                <button
                  className="ds-primary"
                  disabled={!proposal.next || blocked || stale || pending}
                  onClick={toggleReview}
                >
                  Review restore{choices.size ? ' (' + choices.size + ')' : ''}
                  <ArrowRight size={15} />
                </button>
              )}
            </footer>
          </aside>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
