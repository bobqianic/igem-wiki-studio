import { projectFetch } from './project-api';
import type { BoxGeometry } from './document/template-design';

type Target = {
  kind: 'template' | 'layer' | 'block';
  key: string;
  owner?: string;
};
export type MotionBox = Target & BoxGeometry;
export type MotionPoint = {
  x: number;
  y: number;
  anchor?: Target;
  u?: number;
  v?: number;
  boxes: MotionBox[];
};
export type MotionEvent = {
  id: string;
  page: string;
  point: MotionPoint | null;
};
export function motionTarget(el: Element | null) {
  return el?.closest<HTMLElement>(
    '[data-design-block],[data-template-key],[data-layer-id]',
  );
}
export function identify(el: Element | null): Target | undefined {
  const node = motionTarget(el);
  if (!node) return;
  const { designBlock, templateKey, layerId } = node.dataset;
  if (designBlock) {
    const owner = node.closest<HTMLElement>('[data-design-instance]')?.dataset
      .designInstance;
    if (owner) return { kind: 'block', owner, key: designBlock };
  }
  if (templateKey) return { kind: 'template', key: templateKey };
  if (layerId) return { kind: 'layer', key: layerId };
}
export function findTarget(root: HTMLElement, target: Target) {
  const key = CSS.escape(target.key);
  const selector =
    target.kind === 'block'
      ? '[data-design-instance="' +
        CSS.escape(target.owner || '') +
        '"] [data-design-block="' +
        key +
        '"]'
      : target.kind === 'template'
        ? '[data-template-key="' + key + '"]'
        : '[data-layer-id="' + key + '"]';
  return root.querySelector<HTMLElement>(selector);
}

// Drag previews never enter React state, draft storage or undo history.
const listeners = new WeakMap<
  Document,
  (boxes: MotionBox[], accepted?: boolean) => void
>();
export function listenGestures(
  doc: Document,
  fn: (boxes: MotionBox[], accepted?: boolean) => void,
) {
  listeners.set(doc, fn);
  return () => {
    if (listeners.get(doc) === fn) listeners.delete(doc);
  };
}
export function showGesture(
  objects: { box: HTMLElement; base: BoxGeometry }[],
  changes: BoxGeometry[],
) {
  const fn = listeners.get(objects[0]?.box.ownerDocument);
  if (!fn) return;
  fn(
    objects.slice(0, 200).flatMap(({ box, base }, i) => {
      const id = identify(box);
      return id ? [{ ...id, ...base, ...changes[i] }] : [];
    }),
  );
}
export function endGesture(doc: Document, accepted = false) {
  listeners.get(doc)?.([], accepted);
}

export function createMotion(clientId: string) {
  const receivers = new Set<(event: MotionEvent | null) => void>();
  let sequence = 0,
    enabled = false,
    connected = false,
    sending = false;
  let lastPage = '',
    active = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: { page: string; point: MotionPoint | null } | undefined;
  function schedule() {
    if (timer || sending || !pending || !connected) return;
    timer = setTimeout(
      async () => {
        timer = undefined;
        const next = pending;
        if (!next || !connected) return;
        pending = undefined;
        sending = true;
        try {
          await projectFetch('/api/live', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'motion',
              clientId,
              sequence: ++sequence,
              ...next,
            }),
            signal: AbortSignal.timeout(2000),
          });
        } catch {
          /* Transient cursor frames can be dropped. */
        } finally {
          sending = false;
          schedule();
        }
      },
      pending.point ? 38 : 0,
    );
  }
  function send(page: string, point: MotionPoint | null) {
    if (!connected || (!enabled && point) || (!point && !active)) return;
    active = !!point;
    lastPage = page;
    pending = { page, point };
    schedule();
  }
  function reset() {
    for (const fn of receivers) fn(null);
  }
  return {
    send,
    get sharing() {
      return connected && enabled;
    },
    setEnabled(share: boolean) {
      if (!share && enabled) send(lastPage, null);
      enabled = share;
    },
    online(on: boolean) {
      connected = on;
      if (!on) {
        pending = undefined;
        active = false;
        reset();
      }
    },
    subscribe(fn: (event: MotionEvent | null) => void) {
      receivers.add(fn);
      return () => {
        receivers.delete(fn);
      };
    },
    receive(event: MotionEvent) {
      if (event.id !== clientId) for (const fn of receivers) fn(event);
    },
  };
}
