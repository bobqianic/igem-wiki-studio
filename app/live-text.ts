import type { TextField, PeerText, TextFrame } from './document/shared-prose';
import { projectFetch } from './project-api';

// Keep the collaboration engine in the editor chunk, out of the static renderer.
export const fieldKey = (v: TextField) =>
  JSON.stringify([v.page, v.target, v.instance || '', !!v.heading]);

// Full text frames carry an idempotent state for reconnects and late joins.
// Selection-only messages refer to the last acknowledged state.
export function createLiveText(clientId: string) {
  const latest = new Map<string, TextFrame>();
  const listeners = new Set<(event: PeerText) => void>();
  let seq = 0,
    connected = false,
    audience = false,
    sending = false;
  let local: TextFrame | undefined, sent: TextFrame | undefined;
  let generation = 0,
    acknowledged = 0,
    sinceCheckpoint = 0;
  const observers = new Set<(failed: boolean) => void>();
  const status = (failed: boolean) => observers.forEach((fn) => fn(failed));
  const queue: TextFrame[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  function schedule(delay = 55) {
    if (!connected || !audience || !queue.length || timer || sending) return;
    timer = setTimeout(async () => {
      timer = undefined;
      const frame = queue.shift();
      if (!frame || !connected || !audience) return;
      sending = true;
      let retry = false;
      const epoch = generation;
      // Pointer drags and arrow keys only move the selection. Reuse the
      // acknowledged document instead of uploading it for each cursor event.
      let body: Record<string, unknown> =
        sent &&
        !frame.closed &&
        sent.update === frame.update &&
        fieldKey(sent) === fieldKey(frame)
          ? {
              selection: {
                start: frame.start,
                end: frame.end,
                backwards: frame.backwards,
              },
              page: frame.page,
            }
          : { frame };
      try {
        const canDiff =
          sent &&
          !frame.closed &&
          body.frame &&
          sent.seed === frame.seed &&
          fieldKey(sent) === fieldKey(frame) &&
          sinceCheckpoint < 25;
        if (canDiff && sent) {
          const { proseDelta } = await import('./document/shared-prose');
          const update = proseDelta(frame.update, sent.update);
          if (update.length + 48 < frame.update.length)
            body = { frame: { ...frame, update }, baseSequence: acknowledged };
        }
        if (epoch !== generation) return;
        const res = await projectFetch('/api/live', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'prose',
            clientId,
            sequence: ++seq,
            ...body,
          }),
          signal: AbortSignal.timeout(4000),
        });
        if (epoch === generation) {
          sent = res.ok && !frame.closed ? frame : undefined;
          if (res.ok) {
            acknowledged = seq;
            if (!body.selection)
              sinceCheckpoint = body.baseSequence ? sinceCheckpoint + 1 : 0;
            status(false);
          } else if (
            !frame.closed &&
            (res.status !== 409 || !body.baseSequence)
          )
            status(true);
        }
        retry =
          res.status >= 500 ||
          (!frame.closed &&
            (res.status === 404 ||
              res.status === 409 ||
              res.status === 429 ||
              !!body.baseSequence));
      } catch {
        if (epoch === generation) status(true);
        sent = undefined;
        retry = true;
      } finally {
        sending = false;
        if (
          epoch === generation &&
          retry &&
          !queue.length &&
          connected &&
          audience &&
          (local === frame || frame.closed)
        )
          queue.push(frame);
        schedule(retry ? 900 : 40);
      }
    }, delay);
  }
  function send(frame: TextFrame) {
    local = frame.closed ? undefined : frame;
    if (!connected || !audience) return;
    if (queue.length && !queue.at(-1)?.closed) queue.pop();
    queue.push(frame);
    schedule(frame.closed ? 0 : 55);
  }
  function receive(
    event: PeerText & {
      selection?: Pick<TextFrame, 'start' | 'end' | 'backwards'>;
    },
  ) {
    if (event.id === clientId) return;
    if (event.selection) {
      const frame = latest.get(event.id);
      if (!frame) return;
      event = { id: event.id, frame: { ...frame, ...event.selection } };
    }
    if (event.frame && !event.frame.closed) latest.set(event.id, event.frame);
    else latest.delete(event.id);
    listeners.forEach((fn) => fn(event));
  }
  return {
    send,
    watch(fn: (failed: boolean) => void) {
      observers.add(fn);
      return () => observers.delete(fn);
    },
    receive,
    latest,
    online(on: boolean) {
      connected = on;
      if (!on) {
        if (local && audience) status(true);
        generation++;
        sent = undefined;
        audience = false;
        queue.length = 0;
        for (const id of latest.keys()) receive({ id, frame: null });
      }
    },
    retain(ids: Set<string>) {
      const before = audience;
      audience = [...ids].some(
        (id) => id !== clientId && !id.startsWith('ai-'),
      );
      if (!audience) {
        sent = undefined;
        queue.length = 0;
      }
      if (audience && !before && local) send(local);
      for (const id of latest.keys())
        if (!ids.has(id)) receive({ id, frame: null });
    },
    subscribe(fn: (event: PeerText) => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}
export type LiveText = ReturnType<typeof createLiveText>;
