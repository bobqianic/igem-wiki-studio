'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Pencil,
  GitMerge,
  Cloud,
  PenLine,
  Bot,
  ArrowRight,
  X,
} from 'lucide-react';
import {
  excerptContext,
  type ExcerptContext,
  type Choice,
  type Choices,
  type Conflict,
} from '../document/merge-review';
import './conflict-review.css';

type Props = {
  items: Conflict[];
  revision: string | number;
  proposal?: boolean;
  disabled?: boolean;
  onResolve: (choices: Choices) => void | Promise<void>;
};

export function fieldName(path: string) {
  const fields = path.split('/').filter(Boolean);
  const last = fields.at(-1) ?? 'Field';
  const names: Record<string, string> = {
    text: 'Text',
    textHeading: 'Heading',
    body: 'Body text',
    javascript: 'JavaScript',
    css: 'CSS',
    html: 'HTML',
    customJs: 'JavaScript',
    customHtml: 'HTML',
    markup: 'SVG',
    source: 'Page CSS',
    title: 'Title',
  };
  return Object.hasOwn(names, last)
    ? names[last]
    : last.charAt(0).toUpperCase() +
        last
          .slice(1)
          .replace(/([a-z])([A-Z])/g, (_, a, b) => a + ' ' + b.toLowerCase());
}

function sectionName(field: string) {
  const pieces = field.split('/').filter(Boolean);
  const section =
    pieces[0] === 'design' && pieces[1] === 'rules'
      ? pieces[2]
      : pieces[0]?.startsWith('layout:')
        ? pieces[0].slice(7)
        : pieces[0] === 'design'
          ? pieces[1]
          : undefined;
  if (!section) return '';
  if (section === '*') return 'All pages';
  if (section === ':content') return 'Content pages';
  return (
    section.charAt(0).toUpperCase() + section.slice(1).replaceAll('-', ' ')
  );
}

function resultPreview(items: Conflict[], active: Conflict, choices: Choices) {
  const parts: string[] = [];
  let start = 0,
    end = 0,
    length = 0;
  for (const item of items) {
    if (item.field !== active.field || item.kind !== 'text') continue;
    const c = choices[item.id];
    const replacement = !c
      ? item.original
      : c.side === 'manual'
        ? c.text
        : item[c.side];
    parts.push(item.gap ?? '', replacement, item.tail ?? '');
    length += item.gap?.length ?? 0;
    if (item === active) {
      start = length;
      end = start + replacement.length;
    }
    length += replacement.length;
  }
  const text = parts.join('');
  return {
    context: excerptContext(text, start, end),
    value: text.slice(start, end),
  };
}

function Excerpt({
  item,
  value,
  original = false,
}: {
  item: ExcerptContext;
  value: string;
  original?: boolean;
}) {
  return (
    <div className="mr-excerpt" dir="auto">
      {item.before}
      <mark data-empty={!value}>
        {value || (original ? 'Insertion point' : 'Deleted')}
      </mark>
      {item.after}
    </div>
  );
}

export function ReviewConflicts(props: Props) {
  const [snapshot, open] = useState<Pick<Props, 'items' | 'revision'>>();
  if (!props.items.length && !snapshot) return null;
  return (
    <>
      <button
        type="button"
        className="mr-open"
        disabled={props.disabled}
        onClick={() => open({ items: props.items, revision: props.revision })}
      >
        <Columns2 size={16} /> Review{' '}
        {props.items.length === 1
          ? 'conflict'
          : props.items.length + ' conflicts'}
      </button>
      {snapshot && (
        <Comparison
          {...props}
          items={snapshot.items}
          stale={
            snapshot.revision !== props.revision ||
            JSON.stringify(snapshot.items) !== JSON.stringify(props.items)
          }
          close={() => open(undefined)}
        />
      )}
    </>
  );
}

export function Comparison({
  items,
  proposal,
  onResolve,
  disabled,
  stale,
  close,
  initial,
}: Props & {
  stale: boolean;
  close: (resolved?: boolean) => void;
  initial?: Choices;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [index, go] = useState(0);
  const [choices, setChoices] = useState<Choices>(initial ?? {});
  const [manual, remember] = useState<Record<string, string>>({});
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const item = items[index];
  const choice = choices[item.id];
  const result =
    choice && item.kind === 'text'
      ? resultPreview(items, item, choices)
      : undefined;
  const code =
    /\/(javascript|customJs|css|customCss|source|html|customHtml|markup|latex)$/i.test(
      item.field,
    );
  const remaining = items.length - Object.keys(choices).length;
  const manualValue =
    manual[item.id] ??
    (choice?.side === 'manual'
      ? choice.text
      : choice?.side === 'theirs'
        ? item.theirs
        : item.mine);
  const line =
    item.line &&
    (item.line === item.lastLine
      ? 'Line ' + item.line + ' · Column ' + item.column
      : 'Lines ' + item.line + '–' + item.lastLine);
  const pick = (value: Choice) => {
    fail('');
    setChoices((prev) => ({ ...prev, [item.id]: value }));
    if (value.side === 'manual')
      remember((prev) => ({ ...prev, [item.id]: value.text }));
  };
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  async function apply() {
    if (busy || remaining || stale || disabled) return;
    wait(true);
    try {
      await onResolve(choices);
      close(true);
    } catch (e) {
      fail((e as Error).message);
      wait(false);
    }
  }
  function next() {
    for (let i = 1; i <= items.length; i++) {
      const n = (index + i) % items.length;
      if (!choices[items[n].id]) {
        go(n);
        return;
      }
    }
  }
  return (
    <dialog
      ref={ref}
      className="mr-dialog"
      aria-label="Resolve conflicts"
      onCancel={(e) => {
        e.stopPropagation();
        e.preventDefault();
        if (!busy) close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="mr-title">
        <span className="mr-emblem">
          <GitMerge size={21} />
        </span>
        <div className="mr-identity">
          <h2>Resolve conflicts</h2>
          <div className="mr-location" title={item.field}>
            {[sectionName(item.field), fieldName(item.field), line]
              .filter(Boolean)
              .join('  /  ')}
          </div>
        </div>
        <button
          type="button"
          className="mr-icon"
          disabled={busy}
          aria-label="Close comparison"
          onClick={() => close()}
        >
          <X size={18} />
        </button>
      </div>
      <div className="mr-toolbar">
        <div className="mr-nav">
          <button
            type="button"
            className="mr-icon"
            aria-label="Previous conflict"
            disabled={!index}
            onClick={() => go(index - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          <strong aria-live="polite">
            Conflict {index + 1} of {items.length}
          </strong>
          <button
            type="button"
            className="mr-icon"
            aria-label="Next conflict"
            disabled={index === items.length - 1}
            onClick={() => go(index + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
        <div className="mr-track" aria-label="Conflict progress">
          {items.length <= 12 &&
            items.length > 1 &&
            items.map((other, i) => (
              <button
                key={other.id}
                type="button"
                aria-label={
                  'Go to conflict ' +
                  (i + 1) +
                  (choices[other.id] ? ', resolved' : '')
                }
                onClick={() => go(i)}
                data-done={!!choices[other.id]}
                aria-current={i === index ? 'step' : undefined}
              />
            ))}
        </div>
        <span className="mr-progress" data-done={!remaining} role="status">
          {!remaining && <Check size={14} />}
          {remaining ? remaining + ' left' : 'All resolved'}
        </span>
      </div>
      <div className="mr-body" key={item.id} data-code={code}>
        <div className="mr-original">
          <strong>Original</strong>
          <Excerpt item={item} value={item.original} original />
        </div>
        <div className="mr-pair">
          {(['mine', 'theirs'] as const).map((side) => {
            const mine = side === 'mine',
              selected = choice?.side === side;
            const label = mine
              ? proposal
                ? 'Proposed'
                : 'Your draft'
              : 'Saved site';
            const LabelIcon = mine ? (proposal ? Bot : PenLine) : Cloud;
            const action = mine
              ? proposal
                ? 'Keep proposed'
                : 'Keep mine'
              : 'Keep saved';
            return (
              <div
                className="mr-option"
                data-active={selected}
                key={side}
                data-side={side}
              >
                <div className="mr-option-title">
                  <strong>
                    <LabelIcon size={16} /> {label}
                  </strong>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={action}
                    aria-pressed={selected}
                    onClick={() => pick({ side })}
                  >
                    {selected && <Check size={14} />}
                    {action}
                  </button>
                </div>
                <Excerpt item={item.sides?.[side] ?? item} value={item[side]} />
              </div>
            );
          })}
        </div>
        {item.kind === 'text' && (
          <div className="mr-custom">
            <div className="mr-custom-head">
              <strong>
                {result
                  ? remaining
                    ? 'Result so far'
                    : 'Merged result'
                  : 'Choose a version or write your own'}
              </strong>
              <button
                type="button"
                aria-pressed={choice?.side === 'manual'}
                disabled={busy}
                onClick={() => pick({ side: 'manual', text: manualValue })}
              >
                <Pencil size={14} /> Merge manually
              </button>
            </div>
            {choice?.side === 'manual' && (
              <label className="mr-input">
                Replace highlight
                <textarea
                  autoFocus
                  aria-label="Manual replacement"
                  value={choice.text}
                  spellCheck={!code}
                  disabled={busy}
                  rows={Math.min(
                    7,
                    Math.max(
                      code ? 2 : 1,
                      choice.text.split('\n').length,
                      Math.ceil(choice.text.length / 60),
                    ),
                  )}
                  placeholder="Leave empty to delete"
                  onFocus={(e) => e.target.scrollIntoView({ block: 'nearest' })}
                  onChange={(e) =>
                    pick({ side: 'manual', text: e.target.value })
                  }
                />
              </label>
            )}
            {result && (
              <div className="mr-result">
                <Excerpt item={result.context} value={result.value} />
              </div>
            )}
          </div>
        )}
      </div>
      {(stale || error) && (
        <div className="mr-error" role="alert">
          {stale
            ? 'The comparison has changed. Copy any manual edits and reopen it before continuing.'
            : error}
        </div>
      )}
      <div className="mr-bottom">
        <button type="button" onClick={() => close()} disabled={busy}>
          Cancel
        </button>
        {remaining > 0 && items.length > 1 ? (
          <button
            type="button"
            className="mr-action"
            onClick={next}
            disabled={!choice || busy}
          >
            Next unresolved <ArrowRight size={16} />
          </button>
        ) : (
          <button
            type="button"
            className="mr-action"
            disabled={!!remaining || busy || disabled || stale}
            onClick={() => void apply()}
          >
            {busy
              ? 'Merging…'
              : proposal
                ? 'Merge and review'
                : 'Merge into draft'}
          </button>
        )}
      </div>
    </dialog>
  );
}
