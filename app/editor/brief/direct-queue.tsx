import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  ChevronRight,
  Inbox,
  Trash2,
  X,
  ArrowLeft,
  Check,
} from 'lucide-react';
import { createPortal } from 'react-dom';
import { Comparison, fieldName } from '../conflict-review';
import type { Choices, Conflict } from '../../document/merge-review';
import { api } from './api';

export type DirectProposal = {
  id: string;
  title: string;
  page?: string;
  name: string;
  created: number;
};
type Review = { revision: string; overlaps: Conflict[] };
type Result = {
  token: string;
  changes: { field: string; before: string; after: string }[];
};
type Props = {
  entries: DirectProposal[];
  refresh: () => Promise<void>;
  blocked: boolean;
};
function ChangeValue({ field, value }: { field: string; value: string }) {
  const code =
    /(?:css|html|javascript|customJs|markup|source)$/i.test(field) ||
    value.includes('\n');
  const swatch = /^#[0-9a-f]{6}$/i.test(value);
  return (
    <pre data-code={code}>
      {swatch && (
        <span className="mr-swatch" style={{ backgroundColor: value }} />
      )}
      {value || 'Empty'}
    </pre>
  );
}

function changeName(path: string) {
  const parts = path.split(' / ');
  if (parts[0] === 'nodes') parts.shift();
  const label = fieldName(parts.pop() || 'Text');
  return [...parts, label].join(' · ');
}

export function DirectQueue(props: Props) {
  const [opened, open] = useState(false);
  const n = props.entries.length;
  return (
    <>
      {n > 0 && (
        <button
          className="mr-trigger"
          type="button"
          aria-label="AI proposals"
          title="Review conflicting AI edits"
          onClick={() => open(true)}
        >
          <Inbox size={17} />
          <span>AI proposals</span>
          <b>{n}</b>
        </button>
      )}
      {opened &&
        createPortal(
          <Queue {...props} close={() => open(false)} />,
          document.body,
        )}
    </>
  );
}

function Queue({
  entries,
  refresh,
  blocked,
  close,
}: Props & { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [confirm, ask] = useState('');
  const [selected, select] = useState<DirectProposal>();
  const [review, compare] = useState<Review>();
  const [choices, remember] = useState<Choices>();
  const [result, show] = useState<Result>();
  const [message, notify] = useState('');
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  function back() {
    select(undefined);
    compare(undefined);
    show(undefined);
    remember(undefined);
    ask('');
    fail('');
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    wait(true);
    fail('');
    notify('');
    try {
      await fn();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  async function inspect(entry: DirectProposal) {
    const next = await api<Review>('mcp-links', {
      action: 'review-direct',
      id: entry.id,
    });
    if (!next.overlaps.length) await resolve({}, entry, next);
    ask('');
    select(entry);
    compare(next);
  }
  async function resolve(values: Choices, entry = selected!, next = review!) {
    const preview = await api<Result>('mcp-links', {
      action: 'resolve-direct',
      id: entry.id,
      revision: next.revision,
      choices: values,
    });
    remember(values);
    show(preview);
  }
  async function finish(entry: DirectProposal, discard = false) {
    await api(
      'mcp-links',
      discard
        ? { action: 'discard-direct', id: entry.id }
        : {
            action: 'approve-direct',
            id: entry.id,
            revision: review!.revision,
            choices,
            token: result!.token,
          },
    );
    back();
    notify(
      discard
        ? 'Proposal discarded.'
        : result?.changes.length
          ? 'Changes applied.'
          : 'Saved version kept.',
    );
    await refresh();
  }
  return (
    <dialog
      ref={ref}
      aria-label="AI proposals"
      className="mr-dialog mr-queue"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="mr-title">
        <span className="mr-emblem">{result ? <Bot /> : <Inbox />}</span>
        <div className="mr-identity">
          <h2>{result ? 'Review changes' : 'AI proposals'}</h2>
          <div className="mr-location">
            {result
              ? selected?.name + ' · ' + selected?.title
              : 'Conflicting edits are saved here for your approval.'}
          </div>
        </div>
        <button
          className="mr-icon"
          disabled={busy}
          aria-label="Close proposals"
          onClick={close}
        >
          <X size={18} />
        </button>
      </div>
      <div className="mr-body">
        {message && (
          <p className="mr-notice" role="status">
            {message}
          </p>
        )}
        {result ? (
          <>
            {result.changes.length ? (
              result.changes.map((delta, i) => (
                <section className="mr-change" key={i}>
                  <strong>{changeName(delta.field)}</strong>
                  <div className="mr-pair">
                    <div className="mr-option" data-side="mine">
                      <strong>After approval</strong>
                      <ChangeValue field={delta.field} value={delta.after} />
                    </div>
                    <div className="mr-option" data-side="theirs">
                      <strong>Saved site</strong>
                      <ChangeValue field={delta.field} value={delta.before} />
                    </div>
                  </div>
                </section>
              ))
            ) : (
              <p>
                The merged version matches the saved site. You can close this
                proposal without changing the site.
              </p>
            )}
            {blocked && (
              <p role="alert">
                Finish your current edit before applying these changes.
              </p>
            )}
          </>
        ) : (
          entries.map((entry) => (
            <div className="mr-row" key={entry.id}>
              <Bot size={19} />
              <div>
                <strong>
                  {entry.title}
                  {entry.page
                    ? ' · ' +
                      entry.page[0].toUpperCase() +
                      entry.page.slice(1).replaceAll('-', ' ')
                    : ''}
                </strong>
                <small>
                  {entry.name} · {new Date(entry.created).toLocaleString()}
                </small>
              </div>
              {confirm === entry.id ? (
                <>
                  <button onClick={() => ask('')}>Cancel</button>
                  <button
                    className="mr-danger"
                    disabled={busy}
                    onClick={() => void run(() => finish(entry, true))}
                  >
                    Confirm discard
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="mr-icon"
                    aria-label={'Discard ' + entry.title}
                    title="Discard proposal"
                    disabled={busy}
                    onClick={() => ask(entry.id)}
                  >
                    <Trash2 size={16} />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => inspect(entry))}
                  >
                    Review <ChevronRight size={15} />
                  </button>
                </>
              )}
            </div>
          ))
        )}
        {!result && !entries.length && !message && <p>No pending proposals.</p>}
      </div>
      {error && (
        <div className="mr-error" role="alert">
          {error}
        </div>
      )}
      {result && selected && (
        <div className="mr-bottom">
          <button disabled={busy} onClick={back}>
            <ArrowLeft size={15} /> Proposals
          </button>
          <div>
            {!!review?.overlaps.length && (
              <button
                disabled={busy}
                onClick={() => {
                  fail('');
                  show(undefined);
                }}
              >
                Edit choices
              </button>
            )}
            <button
              className="mr-action"
              disabled={busy || blocked}
              onClick={() => void run(() => finish(selected))}
            >
              <Check size={15} />{' '}
              {result.changes.length ? 'Apply changes' : 'Keep saved site'}
            </button>
          </div>
        </div>
      )}
      {review && selected && !result && review.overlaps.length > 0 && (
        <Comparison
          items={review.overlaps}
          revision={review.revision}
          stale={!entries.some((e) => e.id === selected.id)}
          initial={choices}
          proposal
          onResolve={resolve}
          close={(resolved) => {
            if (!resolved) back();
          }}
        />
      )}
    </dialog>
  );
}
