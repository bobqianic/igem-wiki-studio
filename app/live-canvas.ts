import { createLiveText } from './live-text';
import { createMotion } from './live-motion';
import type { CanvasFrame, CanvasPatch } from './document/live-design';
import { projectFetch } from './project-api';

export type LiveCanvas = ReturnType<typeof createLiveCanvas>;
export function createLiveCanvas(clientId: string) {
  const motion = createMotion(clientId);
  const prose = createLiveText(clientId);
  // Keep transient frames out of the saved content and of Home's render loop.
  let frames = new Map<string, CanvasPatch>();
  const subscribers = new Set<() => void>();
  const notify = () => subscribers.forEach((fn) => fn());
  let connected = false,
    sequence = 0,
    generation = 0,
    busy = false;
  let wanted: CanvasPatch | null = null;
  let sent: CanvasPatch | null | undefined = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let refresh: () => void;
  function schedule(delay = 180) {
    if (!connected || busy || timer || sent === wanted) return;
    timer = setTimeout(async () => {
      timer = undefined;
      if (!connected || wanted === sent) return;
      const patch = wanted,
        session = generation;
      busy = true;
      let retry = false;
      try {
        const res = await projectFetch('/api/live', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'canvas',
            clientId,
            sequence: ++sequence,
            patch,
          }),
          signal: AbortSignal.timeout(6000),
        });
        if (session !== generation) return;
        if (res.ok) sent = patch;
        else if (res.status === 409) {
          sent = patch;
          refresh();
        } else if (res.status === 400 || res.status === 413) {
          // Withdraw the previous frame if this edit can't be previewed.
          if (wanted === patch) wanted = null;
        } else retry = true;
      } catch {
        retry = true;
      } finally {
        if (session === generation) {
          // A lost response may still have delivered the frame. Send a
          // withdrawal even when we never received its acknowledgement.
          if (retry) sent = undefined;
          busy = false;
          schedule(retry ? 1500 : 180);
        }
      }
    }, delay);
  }
  return {
    motion,
    prose,
    subscribe(fn: () => void) {
      subscribers.add(fn);
      return () => {
        subscribers.delete(fn);
      };
    },
    snapshot: () => frames,
    retain(ids: Set<string>) {
      prose.retain(ids);
      const next = new Map([...frames].filter(([id]) => ids.has(id)));
      if (next.size !== frames.size) {
        frames = next;
        notify();
      }
    },
    receive({ id, patch }: CanvasFrame) {
      if (id === clientId) return;
      frames = new Map(frames);
      if (patch) frames.set(id, patch);
      else frames.delete(id);
      notify();
    },
    send(patch: CanvasPatch | null) {
      wanted = patch;
      schedule(patch ? 180 : 0);
    },
    open(sync: () => void) {
      motion.online(true);
      prose.online(true);
      connected = true;
      refresh = sync;
      schedule(0);
    },
    disconnect() {
      motion.online(false);
      prose.online(false);
      connected = false;
      generation++;
      busy = false;
      clearTimeout(timer);
      timer = undefined;
      sent = null;
      if (frames.size) {
        frames = new Map();
        notify();
      }
    },
  };
}
