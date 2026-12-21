import { useState } from 'react';
import { ChevronRight, TriangleAlert, Trash2, ArrowRight } from 'lucide-react';
import type { Thread } from './discussion';
import { api, type TeamReview, type Link } from './api';

function AffectedPins({
  numbers,
  threads,
}: {
  numbers: number[];
  threads: Thread[];
}) {
  const [messages, setMessages] = useState<
    Record<string, { author: string; body: string }[]>
  >({});
  const [error, fail] = useState('');
  return (
    <details
      onToggle={(event) => {
        if (!event.currentTarget.open) return;
        fail('');
        for (const n of numbers) {
          const thread = threads[n - 1];
          if (!thread?.count || messages[thread.id]) continue;
          void api<{ replies: { author: string; body: string }[] }>('brief', {
            action: 'replies',
            thread: thread.id,
          })
            .then(({ replies }) =>
              setMessages((prev) => ({ ...prev, [thread.id]: replies })),
            )
            .catch(() =>
              fail('Could not load replies. Reopen this list to retry.'),
            );
        }
      }}
    >
      <summary>
        <ChevronRight size={14} />
        View pins and replies
      </summary>
      {numbers.map((n) => {
        const pin = threads[n - 1];
        return (
          pin && (
            <div key={pin.id}>
              <p>
                <b>
                  T{n} · {pin.author}
                </b>{' '}
                {pin.note.body}
              </p>
              {messages[pin.id]?.map((r, i) => (
                <p className="nb-check-reply" key={i}>
                  <b>{r.author}</b> {r.body}
                </p>
              ))}
            </div>
          )
        );
      })}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}

function ConflictCheck({
  review,
  threads,
  decide,
  busy,
}: {
  review: TeamReview;
  threads: Thread[];
  decide: (direction: string) => void;
  busy: boolean;
}) {
  const [direction, setDirection] = useState('');
  if (!threads.some((t) => !t.note.done)) return null;
  if (review.state === 'ready')
    return <p className="nb-check-status">Conflict check complete</p>;
  if (review.state === 'pending' && !review.conflicts.length)
    return (
      <p className="nb-check-status">
        {review.decisions.length
          ? 'Decision saved. Waiting for the next check.'
          : 'Waiting for the AI conflict check'}
      </p>
    );
  return (
    <section className="nb-check" data-warning={!!review.conflicts.length}>
      <strong>
        {review.conflicts.length > 0 && <TriangleAlert size={16} />}
        {review.state === 'conflicts'
          ? 'Resolve before editing'
          : review.conflicts.length
            ? 'Possible conflicts'
            : 'Waiting for the AI conflict check'}
      </strong>
      {review.conflicts.map((issue, i) => (
        <div key={i} className="nb-issue">
          <b>{issue.pins.map((n) => 'T' + n).join(' + ')}</b> {issue.reason}
          <AffectedPins numbers={issue.pins} threads={threads} />
        </div>
      ))}
      {review.state === 'conflicts' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (direction.trim()) decide(direction);
          }}
        >
          <label htmlFor={'team-direction-' + review.id}>
            How should the AI resolve these?
          </label>
          <textarea
            id={'team-direction-' + review.id}
            rows={3}
            value={direction}
            onChange={(e) => setDirection(e.target.value)}
            maxLength={3000}
            placeholder="For example, keep T1 visible and use the color from T2."
          />
          <button className="nb-primary" disabled={!direction.trim() || busy}>
            Send decision to MCP
          </button>
        </form>
      ) : null}
    </section>
  );
}

export function ProposalActions({
  links,
  threads,
  revision,
  busy,
  review,
  refresh,
  run,
}: {
  links: Link[];
  threads: Thread[];
  revision?: number;
  busy: boolean;
  review: (link: Link) => void;
  refresh: () => Promise<void>;
  run: (label: string, action: () => Promise<void>) => Promise<void>;
}) {
  return links.map((link) => {
    const brief =
      link.brief?.scope === 'team' && link.brief.version === revision
        ? link.brief
        : undefined;
    const proposal = link.website || link.designProposal;
    const blocked = brief?.blocked || [];
    const check = brief?.review;
    const pending = link.website || link.pending;
    const designId = link.designProposal?.id;
    const showCheck =
      check &&
      (!proposal || check.state !== 'ready') &&
      threads.some((t) => !t.note.done);
    if (!pending && !proposal && !showCheck && !blocked.length) return null;
    return (
      <div className="nb-proposal" key={link.id}>
        {(proposal || links.length > 1) && (
          <div className="nb-row">
            <div>
              <strong>{link.website?.name || link.name}</strong>
              {proposal && (
                <small>
                  Saved on server ·{' '}
                  {new Date(proposal.updatedAt).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </small>
              )}
            </div>
            {designId && (
              <button
                className="nb-icon nb-danger"
                title="Discard design proposal"
                aria-label="Discard design proposal"
                disabled={busy}
                onClick={() => {
                  if (!confirm('Discard this saved design proposal?')) return;
                  void run('Discarding proposal...', async () => {
                    await api('mcp-links', {
                      action: 'discard-design-proposal',
                      id: link.id,
                      proposal: designId,
                    });
                    await refresh();
                  });
                }}
              >
                <Trash2 />
              </button>
            )}
          </div>
        )}
        {blocked.length > 0 ? (
          <p role="alert">
            Another proposal covers team pins {blocked.join(', ')}. Finish that
            review before editing.
          </p>
        ) : (
          showCheck && (
            <ConflictCheck
              key={check.id}
              review={check}
              threads={threads}
              busy={busy}
              decide={(direction) =>
                void run('Saving decision...', async () => {
                  await api('brief', {
                    action: 'clarify',
                    link: link.id,
                    reviewId: check.id,
                    direction,
                  });
                  await refresh();
                })
              }
            />
          )
        )}
        {pending && (
          <button
            className="nb-primary"
            disabled={busy}
            onClick={() => review(link)}
          >
            {link.website
              ? link.website.kind === 'template'
                ? 'Review template draft'
                : 'Review website draft'
              : 'Review AI draft'}{' '}
            <ArrowRight />
          </button>
        )}
      </div>
    );
  });
}
