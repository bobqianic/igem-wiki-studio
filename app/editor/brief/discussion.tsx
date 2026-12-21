import { useEffect, useMemo, useRef, useState } from 'react';
import { LockKeyhole, Users, MessageCircle, Trash2, Send } from 'lucide-react';
import { api, type Note } from './api';
import type { Records } from '../draft-schema';
import type { CanvasContextValue } from '../../page-canvas';

export type Thread = {
  id: string;
  author: string;
  mine: boolean;
  note: Note;
  created: number;
  count: number;
};
type Reply = {
  id: number;
  author: string;
  mine: boolean;
  created: number;
  body: string;
};
type Draft = Records['reply'];
const date = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

// Team messages have a separate invalidation stream and never replace a
// private notebook revision or modify the numbered requests sent over MCP.
export function useDiscussion(
  ctx: CanvasContextValue,
  own: Note[],
  version?: number,
) {
  const [feedData, setFeedData] = useState<{
    threads: Thread[];
    revision: number;
  }>();
  const threads = feedData?.threads;
  const [offline, setOffline] = useState(false);
  const [tick, refresh] = useState(0);
  const change = ctx.discussionVersion;
  useEffect(() => {
    let active = true;
    void api<{ threads: Thread[]; revision: number }>('brief', {
      action: 'threads',
    })
      .then((data) => {
        if (!active) return;
        setFeedData(data);
        setOffline(false);
      })
      .catch(() => {
        if (active) setOffline(true);
      });
    return () => {
      active = false;
    };
  }, [change, version, tick, ctx.live]);
  useEffect(() => {
    if (ctx.live && !offline) return;
    const timer = setInterval(() => {
      if (!document.hidden) refresh((v) => v + 1);
    }, 5000);
    return () => clearInterval(timer);
  }, [ctx.live, offline]);
  const feed = useMemo(() => {
    const byId = new Map<string, Thread>();
    const notes = [...own];
    for (const t of threads || []) {
      // A different owner can choose the same note ID. Give their pin a
      // separate namespace that can never collide with a local note ID.
      const id = t.mine ? t.note.id : 'team:' + t.id;
      byId.set(id, t);
      if (!t.mine) notes.push({ ...t.note, id });
    }
    return { byId, notes };
  }, [own, threads]);
  return {
    ...feed,
    offline,
    threads,
    revision: feedData?.revision,
    refresh: () => refresh((v) => v + 1),
  };
}

export function Audience({
  draft,
  edit,
}: {
  draft: Note;
  edit: (n: Note) => void;
}) {
  return (
    <fieldset className="nb-audience" aria-label="Annotation visibility">
      <button
        type="button"
        aria-pressed={!!draft.team}
        onClick={() => edit({ ...draft, team: true })}
      >
        <Users />
        Team
      </button>
      <button
        type="button"
        aria-pressed={!draft.team}
        onClick={() => edit({ ...draft, team: false })}
      >
        <LockKeyhole />
        Private
      </button>
    </fieldset>
  );
}

export function Discussion({
  thread,
  active,
  reply,
  respond,
  open,
  refresh,
  change,
  disabled,
}: {
  thread: Thread;
  active: boolean;
  reply?: Draft;
  respond: (v?: Draft) => void;
  open: () => void;
  refresh: () => void;
  change?: number;
  disabled: boolean;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const replying = reply?.thread === thread.id;
  useEffect(() => {
    if (replying) input.current?.focus();
  }, [replying]);
  const [replies, list] = useState<Reply[]>([]);
  const [error, fail] = useState('');
  const [busy, working] = useState(false);
  const writing = reply?.thread === thread.id ? reply : undefined;
  const [show, setShow] = useState<boolean>();
  const visible = !!writing || (show ?? active);
  useEffect(() => {
    if (!visible) return;
    let active = true;
    void api<{ replies: Reply[] }>('brief', {
      action: 'replies',
      thread: thread.id,
    })
      .then((result) => {
        if (active) list(result.replies);
      })
      .catch(() => {
        if (active) fail('Could not refresh replies.');
      });
    return () => {
      active = false;
    };
  }, [thread.id, thread.count, change, visible]);
  async function send(id?: number) {
    if (busy || (!id && !writing?.body.trim())) return;
    working(true);
    fail('');
    try {
      const result = await api<{ replies: Reply[] }>('brief', {
        action: id ? 'remove-reply' : 'reply',
        thread: thread.id,
        ...(id ? { id } : { body: writing?.body }),
      });
      list(result.replies);
      if (!id) respond();
      setShow(true);
      refresh();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      working(false);
    }
  }
  return (
    <div className="nb-discussion">
      {!writing && (
        <div className="nb-conversation-actions">
          {thread.count > 0 && (
            <button
              type="button"
              disabled={disabled}
              aria-expanded={visible}
              onClick={() => {
                setShow(!visible);
                if (!visible) open();
              }}
            >
              {thread.count} {thread.count === 1 ? 'reply' : 'replies'}
            </button>
          )}
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => {
              if (
                reply?.body &&
                !confirm('Discard your unfinished reply to another annotation?')
              )
                return;
              open();
              respond({ thread: thread.id, page: thread.note.page, body: '' });
            }}
          >
            <MessageCircle />
            Reply
          </button>
        </div>
      )}
      {visible &&
        replies.map((r) => (
          <div key={r.id} className="nb-message">
            <div>
              <strong>{r.mine ? 'You' : r.author}</strong>
              <time dateTime={new Date(r.created).toISOString()}>
                {date.format(r.created)}
              </time>
              {r.mine && (
                <button
                  type="button"
                  aria-label="Delete my reply"
                  disabled={busy || disabled}
                  onClick={() => {
                    if (confirm('Delete your reply?')) void send(r.id);
                  }}
                >
                  <Trash2 />
                </button>
              )}
            </div>
            <p>{r.body}</p>
          </div>
        ))}
      {writing && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <textarea
            ref={input}
            aria-label="Team reply"
            placeholder="Reply to the team. Replies can be shared via MCP."
            value={writing.body}
            rows={2}
            maxLength={3000}
            disabled={busy || disabled}
            onChange={(e) => respond({ ...writing, body: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey))
                e.currentTarget.form?.requestSubmit();
            }}
          />
          <div className="nb-conversation-actions">
            <button type="button" disabled={busy} onClick={() => respond()}>
              Cancel
            </button>
            <button
              className="nb-primary"
              disabled={!writing.body.trim() || disabled || busy}
            >
              <Send />
              Send reply
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
