import * as Y from 'yjs';
import { validateRuns, type TextRun, type WordStyle } from './template-design';
import { joinRuns, normalized, sliceRuns } from './text-runs';

export type TextField = {
  page: string;
  target: string;
  instance?: string;
  heading?: boolean;
};
export type TextSelection = { start: number; end: number; backwards?: boolean };
export type TextFrame = TextField &
  TextSelection & {
    seed: number;
    update: string;
    closed?: boolean;
    // Supplied by the server after decoding the state.
    length?: number;
    runCount?: number;
  };
export type PeerText = { id: string; frame: TextFrame | null };

// Concurrent first clicks must refer to the same initial characters. Only
// the seed uses a stable client id. Each writer keeps its own random id.
function seedId(runs: TextRun[]) {
  let h = 2166136261;
  for (const char of JSON.stringify(runs))
    h = Math.imul(h ^ char.codePointAt(0)!, 16777619);
  return h >>> 0 || 1;
}
function decode(value: string) {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}
function encode(doc: Y.Doc) {
  let bytes = Y.encodeStateAsUpdate(doc);
  // Undo keeps deleted text alive locally. Re-encode a detached replica
  // without an UndoManager, retaining item clocks and deletion ranges.
  if (bytes.length > 32768) {
    const replica = new Y.Doc();
    try {
      replica.getText('t');
      Y.applyUpdate(replica, bytes);
      bytes = Y.encodeStateAsUpdate(replica);
    } finally {
      replica.destroy();
    }
  }
  return encodeBytes(bytes);
}
export function proseDelta(update: string, prior: string) {
  return encodeBytes(
    Y.diffUpdate(decode(update), Y.encodeStateVectorFromUpdate(decode(prior))),
  );
}
function encodeBytes(bytes: Uint8Array) {
  let str = '';
  for (let i = 0; i < bytes.length; i += 8192)
    str += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(str);
}
function readRuns(text: Y.Text, limit: number): TextRun[] {
  if (text.length > limit) throw Error('Text is too long.');
  const runs: TextRun[] = text
    .toDelta()
    .map(
      ({ insert, attributes }: { insert: unknown; attributes?: WordStyle }) => {
        if (typeof insert !== 'string') throw Error('Invalid text.');
        return attributes
          ? { text: insert, style: attributes }
          : { text: insert };
      },
    );
  validateRuns(runs, limit);
  return normalized(runs);
}

// Validate before forwarding. No supplied markup, selectors or author labels.
export function checkedTextFrame(frame: TextFrame, previous?: TextFrame) {
  const {
    page,
    target,
    instance,
    heading,
    seed,
    update,
    start,
    end,
    backwards,
    closed,
  } = frame;
  if (
    typeof page !== 'string' ||
    !/^[a-z0-9-]{1,100}$/.test(page) ||
    typeof target !== 'string' ||
    !target ||
    target.length > 640 ||
    (instance !== undefined &&
      (typeof instance !== 'string' || instance.length > 160)) ||
    !Number.isSafeInteger(seed) ||
    seed < 1 ||
    seed > 0xffffffff ||
    typeof update !== 'string' ||
    !update ||
    update.length > 256 * 1024 ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    start > end
  )
    throw Error();
  const doc = new Y.Doc();
  try {
    const text = doc.getText('t');
    if (previous) Y.applyUpdate(doc, decode(previous.update));
    Y.applyUpdate(doc, decode(update));
    if (
      doc.share.size !== 1 ||
      doc.store.pendingStructs ||
      doc.store.pendingDs ||
      end > text.length ||
      (text.length && !doc.store.clients.has(seed) && seed !== seedId([]))
    )
      throw Error();
    const runs = readRuns(text, heading ? 500 : 12000);
    const full = previous ? encode(doc) : update;
    if (full.length > 256 * 1024) throw Error('Text checkpoint too large');
    return {
      page,
      target,
      instance,
      heading: !!heading,
      seed,
      update: full,
      start,
      end,
      backwards: !!backwards,
      closed: !!closed,
      length: text.length,
      runCount: runs.length,
    };
  } finally {
    doc.destroy();
  }
}

const keys = [
  'font',
  'size',
  'weight',
  'italic',
  'underline',
  'color',
] as const;
function write(
  text: Y.Text,
  before: TextRun[],
  after: TextRun[],
  caret: number,
) {
  const a = joinRuns(before),
    b = joinRuns(after);
  let left = 0,
    right = a.length,
    tail = b.length;
  while (right && tail > caret && a[right - 1] === b[tail - 1]) {
    right--;
    tail--;
  }
  while (left < right && left < tail && a[left] === b[left]) left++;
  while (right > left && tail > left && a[right - 1] === b[tail - 1]) {
    right--;
    tail--;
  }
  // Never split surrogate pairs at a shared prefix/suffix boundary.
  if (left > 0 && /[\uD800-\uDBFF]/.test(a[left - 1]) && left < a.length)
    left--;
  if (right < a.length && /[\uDC00-\uDFFF]/.test(a[right])) {
    right++;
    tail++;
  }
  if (right > left) text.delete(left, right - left);
  for (const run of sliceRuns(after, left, tail)) {
    text.insert(left, run.text, { ...run.style });
    left += run.text.length;
  }
  // Formatting is a property edit. Do not replace other people's letters.
  let pos = 0;
  const actual = readRuns(text, 12000);
  for (const run of after) {
    for (const old of sliceRuns(actual, pos, pos + run.text.length)) {
      const patch: Record<string, unknown> = {};
      for (const key of keys)
        if (old.style?.[key] !== run.style?.[key])
          patch[key] = run.style?.[key] ?? null;
      if (Object.keys(patch).length) text.format(pos, old.text.length, patch);
      pos += old.text.length;
    }
  }
}

export function createProse(
  original: TextRun[],
  limit: number,
  peers: TextFrame[],
  onOverflow: () => void,
) {
  const doc = new Y.Doc(),
    text = doc.getText('t'),
    origin = {};
  const initial = normalized(original);
  const seed = peers[0]?.seed ?? seedId(initial);
  function integrate(frame: TextFrame) {
    const bytes = decode(frame.update);
    // Two valid inserts can together exceed the field limit. Try that
    // merge on a copy so the user's active undo stack stays usable.
    if (
      text.length + (frame.length ?? limit) > limit ||
      text.toDelta().length + 2 * (frame.runCount ?? 500) > 500
    ) {
      const trial = new Y.Doc();
      try {
        const t = trial.getText('t');
        Y.applyUpdate(trial, Y.encodeStateAsUpdate(doc));
        Y.applyUpdate(trial, bytes);
        readRuns(t, limit);
      } catch {
        onOverflow();
        return false;
      } finally {
        trial.destroy();
      }
    }
    Y.applyUpdate(doc, bytes);
    return true;
  }
  if (peers.length) {
    for (const p of peers) if (p.seed === seed) integrate(p);
  } else {
    const source = new Y.Doc();
    source.clientID = seed;
    const t = source.getText('t');
    for (const run of initial) t.insert(t.length, run.text, { ...run.style });
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(source));
    source.destroy();
  }
  const manager = new Y.UndoManager(text, {
    trackedOrigins: new Set([origin]),
    captureTimeout: 500,
  });
  const runs = () => readRuns(text, limit);
  const relative = (where: TextSelection) => {
    const anchor = (index: number, assoc: number) =>
      Y.createRelativePositionFromTypeIndex(
        text,
        Math.min(index, text.length),
        assoc,
      );
    return {
      start: anchor(where.start, where.start === where.end ? -1 : 0),
      end: anchor(where.end, -1),
      backwards: where.backwards,
    };
  };
  const resolve = (pair: ReturnType<typeof relative>) => {
    const get = (r: Y.RelativePosition) =>
      Y.createAbsolutePositionFromRelativePosition(r, doc)?.index ??
      text.length;
    const start = get(pair.start);
    return {
      start,
      end: Math.max(start, get(pair.end)),
      backwards: pair.backwards,
    };
  };
  let cached: string | undefined;
  doc.on('update', () => {
    cached = undefined;
  });
  return {
    seed,
    runs,
    snapshot: () => (cached ??= encode(doc)),
    hasEdits: () => manager.canUndo(),
    boundary: () => manager.stopCapturing(),
    edit(
      before: TextRun[],
      after: TextRun[],
      prior: TextSelection,
      next: TextSelection,
    ) {
      const selected = relative(prior);
      doc.transact(
        () => write(text, before, normalized(after), next.end),
        origin,
      );
      const item = manager.undoStack.at(-1);
      if (item && !item.meta.has('caret')) item.meta.set('caret', selected);
    },
    receive(frame: TextFrame, selection: TextSelection) {
      if (frame.seed !== seed) return;
      const pos = relative(selection);
      if (!integrate(frame)) return;
      return { runs: runs(), selection: resolve(pos) };
    },
    history(forward: boolean, selection: TextSelection) {
      const prior = relative(selection);
      const item = forward ? manager.redo() : manager.undo();
      if (!item) return;
      (forward ? manager.undoStack : manager.redoStack)
        .at(-1)
        ?.meta.set('caret', prior);
      const pos = item.meta.get('caret');
      return { runs: runs(), selection: resolve(pos ?? prior) };
    },
    // At the end of the session derive a local undo baseline, retaining
    // every remote insertion, deletion and style applied in the meantime.
    withoutMine() {
      while (manager.canUndo()) manager.undo();
      return runs();
    },
    destroy() {
      manager.destroy();
      doc.destroy();
    },
  };
}

export function frameText(frame: TextFrame) {
  const doc = new Y.Doc();
  try {
    const text = doc.getText('t');
    Y.applyUpdate(doc, decode(frame.update));
    return text.toString();
  } finally {
    doc.destroy();
  }
}
