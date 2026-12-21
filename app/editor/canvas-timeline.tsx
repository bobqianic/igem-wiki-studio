import {
  useLayoutEffect,
  useMemo,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointer,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Plus,
  X,
  Copy,
  ClipboardPaste,
  MoveHorizontal,
  MousePointer2,
  Lock,
  Spline,
  DiamondPlus,
  Crosshair,
  Diamond,
  Move,
  Pause,
  Play,
  RotateCw,
  Undo2,
  Redo2,
  Trash2,
  SkipBack,
  SkipForward,
  Monitor,
  Clock3,
  ListOrdered,
  Tablet,
  Smartphone,
} from 'lucide-react';
import {
  applicable,
  interpolate,
  screenAt,
  validScenes,
  timed,
  playbackPosition,
  roundTime,
  trackWindow,
  type Edge,
  timeLabel,
  type Playback,
  type Frame,
  type Easing,
  type Screen,
} from '../document/scenes';
import type { CanvasNode } from '../canvas-schema';
import type { StudioController } from './use-studio-controller';
import { motionPreview, type Measured } from './motion-preview';
import {
  angleDelta,
  angleOf,
  clamp,
  determinant,
  lengthOf,
  minus,
  plus,
  resize,
  round,
  times,
  translate,
  writePose,
  type Point,
  type Pose,
} from './motion-keys';
import './canvas-timeline.css';
import {
  windowOnRuler,
  TrackBar,
  trackScale,
  SequenceTracks,
  initialPlayback,
  formatRange,
} from './track-bars';
import { TimingCurve } from './timing-curve';
import { PlaybackControls, playbackTitle } from './playback-controls';
import { nodeLocked } from '../canvas-schema';
import { patchNodes } from '../studio-engine';
import {
  sameKey,
  selectedKey,
  copyFrames,
  pasteFrames,
  deleteFrames,
  slideFrames,
  projectFrames,
  localFrames,
  interval,
  type KeyRef,
  type Tracks,
  type Clip,
} from './timeline-operations';
let copiedKeys: Clip[] = [];
type KeyDrag = {
  pointer: number;
  primary: KeyRef;
  multi: boolean;
  x: number;
  width: number;
  keys: KeyRef[];
  at: number;
  source: string;
  original: Tracks;
  moved: boolean;
  screen: Screen;
};

export type TimelineStart = {
  frame: HTMLIFrameElement;
  id: string;
  at: number;
  screen: Screen;
};
type Drag = {
  kind: 'move' | 'rotate' | 'resize';
  pointer: number;
  point: Point;
  geometry: Measured;
  pose: Pose;
  last: number;
  degrees: number;
  corner: number;
  moved: boolean;
  source: string;
  preview?: Pose;
};
const neutral: Frame[] = [{ at: 0 }, { at: 100 }];
const position = (point: Point) => ({ left: point.x, top: point.y });
const fieldName = { desktop: 'Desktop', tablet: 'Tablet', mobile: 'Phone' };
export function CanvasTimeline({
  controller,
  node: anchor,
  start,
  close,
}: {
  controller: StudioController;
  node: CanvasNode;
  start: TimelineStart;
  close: () => void;
}) {
  const { frame } = start;
  const { disabled, history, dispatch, currentRef, current } =
    controller.document;
  const byId = useMemo(
    () =>
      new Map(current.nodes.filter((n) => !n.deleted).map((n) => [n.id, n])),
    [current],
  );
  const candidates = useMemo(
    () =>
      current.order
        .map((id) => byId.get(id))
        .filter((n): n is CanvasNode => !!n && !n.hidden),
    [byId, current],
  );
  function sectionOf(n: CanvasNode) {
    let parent = byId.get(n.parentId || ''),
      closest = parent;
    const seen = new Set<string>();
    while (parent && !seen.has(parent.id)) {
      if (parent.scene) return parent;
      seen.add(parent.id);
      parent = byId.get(parent.parentId || '');
    }
    return closest;
  }
  const scope = anchor.kind === 'section' ? anchor : sectionOf(anchor);
  const [rowIds, setRows] = useState<string[]>(() => {
    const group = candidates.filter(
      (n) => n.id !== anchor.id && sectionOf(n)?.id === scope?.id,
    );
    const animated = group.filter((n) => n.track);
    const first = animated.length
      ? animated
      : group.filter((n) => !nodeLocked(current, n.id)).slice(0, 2);
    return Array.from(
      new Set([
        anchor.id,
        ...controller.selection.selected,
        ...first.map((n) => n.id),
      ]),
    );
  });
  const [focus, activate] = useState(anchor.id);
  const node = byId.get(focus) || anchor;
  const blocked = disabled || nodeLocked(current, node.id);
  const [popup, open] = useState<'add' | 'ease' | 'playback' | 'sequence'>();
  const [search, filter] = useState('');
  const [picked, pick] = useState<KeyRef[]>([]);
  const [clips, stash] = useState<Clip[]>(() => copiedKeys);
  const [retiming, setRetiming] = useState<ReturnType<typeof slideFrames>>();
  const retime = useRef<KeyDrag | null>(null);
  const rows = useMemo(
    () => rowIds.map((id) => byId.get(id)).filter((n): n is CanvasNode => !!n),
    [rowIds, byId],
  );
  const [screen, change] = useState(start.screen);
  const [barDraft, previewBar] = useState<{
    id: string;
    p: Playback;
    edge: Edge;
  }>();
  const [barReset, resetBar] = useState(0);
  const currentRows = useMemo(
    () =>
      rows.map((n) =>
        barDraft?.id === n.id ? { ...n, playback: barDraft.p } : n,
      ),
    [rows, barDraft],
  );
  // Keep the pointer and handle aligned when shortening the last track.
  const baseDuration = trackScale(rows.map((n) => n.playback));
  const duration = barDraft
    ? Math.max(baseDuration, trackScale([barDraft.p]))
    : baseDuration;
  const windows = useMemo(
    () =>
      new Map(
        currentRows.map((n) => [n.id, windowOnRuler(n.playback, duration)]),
      ),
    [currentRows, duration],
  );
  const starts = useMemo(
    () => new Map([...windows].map(([id, w]) => [id, w.start])),
    [windows],
  );
  const ends = useMemo(
    () => new Map([...windows].map(([id, w]) => [id, w.end])),
    [windows],
  );
  const win = windows.get(node.id) ?? windowOnRuler(node.playback, duration);
  const { start: beginAt, end } = win;
  const inside = (id: string, t: number) =>
    t >= (starts.get(id) ?? 0) - 1e-7 && t <= (ends.get(id) ?? 100) + 1e-7;
  const labelAt = (pos: number) => timeLabel(pos, duration);
  const [at, seek] = useState(() =>
    clamp(roundTime(win.origin + (start.at * win.span) / 100), beginAt, end),
  );
  const [elapsed, previewTime] = useState<number>();
  const [playing, play] = useState(false);
  const timesByRow = useMemo(
    () =>
      new Map(
        currentRows.map((n) => {
          const w = windows.get(n.id)!;
          const pos =
            elapsed === undefined
              ? clamp(at, w.start, w.end)
              : w.origin +
                (playbackPosition(n.playback, elapsed, duration || 3.2) *
                  w.span) /
                  100;
          return [n.id, roundTime(pos)];
        }),
      ),
    [currentRows, windows, duration, elapsed, at],
  );
  const pastEnd = !inside(node.id, at);
  const [message, warn] = useState('');
  const [geometry, setGeometry] = useState<Measured>();
  const [draft, show] = useState<Pose>();
  const [revision, refresh] = useState(0);
  const [view, setView] = useState({
    width: frame.clientWidth,
    height: frame.clientHeight,
  });
  const overlay = useRef<HTMLDivElement>(null);
  const tray = useRef<HTMLDivElement>(null);
  const session = useRef<ReturnType<typeof motionPreview> | null>(null);
  const drag = useRef<Drag | null>(null);
  const fingerprint = JSON.stringify([node.track, node.playback, duration]);
  const original = useMemo(
    () =>
      new Map(
        rows.map((n) => [
          n.id,
          projectFrames(
            applicable(n.track || {}, screen) || [],
            windows.get(n.id)!.span,
            windows.get(n.id)!.origin,
          ),
        ]),
      ),
    [rows, screen, windows],
  );
  const tracks = useMemo(
    () => (retiming ? new Map([...original, ...retiming.changes]) : original),
    [original, retiming],
  );
  const stored = tracks.get(node.id);
  const track = stored?.length ? stored : undefined;
  const frames = track || neutral;
  const pose = draft || interpolate(frames, timesByRow.get(node.id) ?? at);
  const visibleKeys = track?.filter((f) => inside(node.id, f.at));
  const exact = visibleKeys?.find((f) => Math.abs(f.at - at) < 1e-8);
  const segment = interval(frames, at);
  const segmentKey =
    track &&
    !pastEnd &&
    segment &&
    segment.left.at < end &&
    segment.right.at > beginAt
      ? segment
      : undefined;
  const previous = visibleKeys?.filter((f) => f.at < at).at(-1);
  const next = visibleKeys?.find((f) => f.at > at);
  const chosen =
    retiming?.keys ||
    picked.filter((k) => original.get(k.id)?.some((f) => f.at === k.at));
  const selected = chosen.length
    ? chosen
    : exact
      ? [{ id: node.id, at: exact.at }]
      : [];
  const [trayHeight, measureTray] = useState(165);
  const name = (n: CanvasNode) =>
    n.name || n.title || n.linkLabel || n.alt || n.kind;
  const shared = sectionOf(node);
  const syncable =
    !timed(node.playback) &&
    shared?.kind === 'section' &&
    !shared.scene &&
    !nodeLocked(current, shared.id);
  const source = JSON.stringify(rows.map((n) => [n.id, n.track, n.playback]));
  const rowsBox = useRef<HTMLDivElement>(null);
  function chooseRow(id: string, value = at) {
    jump(clamp(value, starts.get(id) ?? 0, ends.get(id) ?? 100));
    activate(id);
    open(undefined);
    filter('');
    if (!rowIds.includes(id)) setRows((ids) => [...ids, id]);
  }
  function jump(value: number) {
    previewTime(undefined);
    cancel();
    retime.current = null;
    setRetiming(undefined);
    pick([]);
    play(false);
    warn('');
    seek(value);
  }
  function cancel() {
    drag.current = null;
    show(undefined);
  }
  function commitMany(changes: Tracks, base = source) {
    let layout = currentRef.current;
    if (disabled || base !== source)
      throw Error('These tracks have changed. Select the keys again.');
    for (const [id, list] of changes) {
      const fresh = layout.nodes.find((n) => n.id === id && !n.deleted);
      if (!fresh || nodeLocked(layout, id))
        throw Error('Unlock the selected objects first.');
      if (
        JSON.stringify([fresh.track, fresh.playback]) !==
        JSON.stringify([byId.get(id)?.track, byId.get(id)?.playback])
      )
        throw Error(
          'This animation changed while you were editing. Try again.',
        );
      const track = {
        ...fresh.track,
        [screen]: localFrames(
          list,
          windows.get(id)!.span,
          applicable(fresh.track || {}, screen),
          windows.get(id)!.origin,
        ),
      };
      if (!validScenes({ ...fresh, track }))
        throw Error('This change is outside the animation limits.');
      layout = patchNodes(layout, [id], { track });
    }
    if (changes.size) {
      previewTime(undefined);
      controller.actions.edit(layout);
    }
    warn('');
  }
  function attempt(fn: () => void) {
    try {
      fn();
    } catch (e) {
      warn((e as Error).message);
    }
  }
  function save(p: Pose, fields: Parameters<typeof writePose>[3]) {
    attempt(() => {
      commitMany(
        new Map([
          [node.id, writePose(track, exact?.at ?? at, p, fields, end, beginAt)],
        ]),
      );
      pick([{ id: node.id, at }]);
    });
  }
  function remove() {
    if (!selected.length) return;
    attempt(() => {
      commitMany(deleteFrames(original, selected));
      jump(at);
    });
  }
  function copy() {
    if (!selected.length) {
      warn('Select one or more diamonds to copy.');
      return;
    }
    attempt(() => {
      copiedKeys = copyFrames(original, selected, duration);
      stash(copiedKeys);
      warn('');
    });
  }
  function paste() {
    attempt(() => {
      const result = pasteFrames(
        original,
        copiedKeys,
        node.id,
        at,
        ends,
        duration,
        starts,
      );
      commitMany(result.changes);
      jump(at);
      pick(result.keys);
      if (!result.keys.some((k) => k.id === node.id))
        activate(result.keys[0].id);
    });
  }
  function changeEase(easing: Easing) {
    if (!segmentKey || !track) return;
    play(false);
    attempt(() =>
      commitMany(
        new Map([
          [
            node.id,
            track.map((f) => (f === segmentKey.left ? { ...f, easing } : f)),
          ],
        ]),
      ),
    );
  }
  const sequenceItems = rows
    .filter((n) => original.get(n.id)?.length && !nodeLocked(current, n.id))
    .map((n) => ({
      id: n.id,
      name: name(n),
      playback: n.playback ?? initialPlayback,
    }));
  const commonScene = sectionOf(byId.get(sequenceItems[0]?.id) ?? anchor);
  const sharedClock =
    !!commonScene?.scene &&
    sequenceItems.every(
      (it) => sectionOf(byId.get(it.id)!)?.id === commonScene.id,
    );
  function applyTiming(
    changes: Map<string, Playback>,
    revision = source,
    edge?: Edge,
    sequence = false,
  ) {
    attempt(() => {
      if (disabled || revision !== source)
        throw Error('These animations have changed. Try again.');
      let layout = currentRef.current;
      for (const [id, playback] of changes) {
        const fresh = layout.nodes.find((n) => n.id === id && !n.deleted);
        const original = byId.get(id);
        if (!fresh || nodeLocked(layout, id))
          throw Error('Unlock the selected tracks first.');
        if (
          JSON.stringify([fresh.track, fresh.playback]) !==
          JSON.stringify([original?.track, original?.playback])
        )
          throw Error('Playback changed. Try again.');
        if (!validScenes({ ...fresh, playback }))
          throw Error('Check the start, end and duration of this track.');
        layout = patchNodes(layout, [id], { playback });
      }
      const length = trackScale(
        rows.map((n) => changes.get(n.id) ?? n.playback),
      );
      const id = sequence || edge ? [...changes.keys()][0] : node.id;
      const next = windowOnRuler(
        changes.get(id) ?? byId.get(id)?.playback,
        length,
      );
      if (sequence || edge) activate(id);
      const newTime = sequence
        ? 0
        : edge
          ? edge === 'right'
            ? next.end
            : next.start
          : clamp(
              roundTime(
                next.origin + ((at - win.origin) * next.span) / win.span,
              ),
              next.start,
              next.end,
            );
      jump(newTime);
      if (sequence) open(undefined);
      controller.actions.edit(layout);
    });
  }
  function setPlayback(playback: Playback, all = false) {
    applyTiming(new Map((all ? rows : [node]).map((n) => [n.id, playback])));
  }
  function sync() {
    if (!shared || !syncable || disabled) return;
    const current = currentRef.current;
    const fresh = current.nodes.find((n) => n.id === shared.id);
    if (fresh && !fresh.scene && !nodeLocked(current, fresh.id))
      controller.actions.edit(
        patchNodes(current, [fresh.id], { scene: { pin: false, distance: 0 } }),
      );
  }
  function beginTime(e: ReactPointer<HTMLButtonElement>, key: KeyRef) {
    if (e.button !== 0 || drag.current || retime.current) return;
    e.stopPropagation();
    e.preventDefault();
    play(false);
    previewTime(undefined);
    warn('');
    open(undefined);
    const multi = e.shiftKey || e.ctrlKey || e.metaKey;
    const included = selectedKey(chosen, key);
    if (multi && included && chosen.length > 1) {
      const rest = chosen.filter((k) => !sameKey(k, key));
      pick(rest);
      if (node.id === key.id && key.at === at) {
        const last = rest[rest.length - 1];
        activate(last.id);
        seek(last.at);
      }
      return;
    }
    const keys = included
      ? chosen
      : multi && !selectedKey(selected, key)
        ? [...selected, key]
        : [key];
    activate(key.id);
    seek(key.at);
    pick(keys);
    if (keys.some((k) => nodeLocked(current, k.id)) || disabled) return;
    const lane = e.currentTarget.parentElement!;
    retime.current = {
      pointer: e.pointerId,
      primary: key,
      multi,
      x: e.clientX,
      width: lane.getBoundingClientRect().width,
      keys,
      source,
      at: key.at,
      original,
      moved: false,
      screen,
    };
    tray.current!.setPointerCapture(e.pointerId);
  }
  function moveTime(e: ReactPointer) {
    const d = retime.current;
    if (!d || d.pointer !== e.pointerId) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) < 3 && !d.moved) return;
    d.moved = true;
    const step = duration ? duration * (e.altKey ? 10 : 1) : e.altKey ? 10 : 1;
    const value =
      Math.round((d.at + (dx * 100) / Math.max(1, d.width)) * step) / step;
    const result = slideFrames(
      d.original,
      d.keys,
      dx === 0 ? 0 : value - d.at,
      ends,
      starts,
    );
    seek(Math.round((d.at + result.shift) * 1e8) / 1e8);
    setRetiming(result);
    return result;
  }
  function cancelTime() {
    const d = retime.current;
    if (!d) return;
    seek(d.at);
    retime.current = null;
    setRetiming(undefined);
  }
  function finishTime(e: ReactPointer) {
    const d = retime.current;
    if (!d || d.pointer !== e.pointerId) return;
    const result = moveTime(e);
    retime.current = null;
    setRetiming(undefined);
    if (!d.moved && !d.multi) pick([d.primary]);
    if (!result?.shift || d.screen !== screen) return;
    attempt(() => {
      commitMany(result.changes, d.source);
      pick(result.keys);
    });
  }
  function playToggle() {
    if (!playing) {
      pick([]);
      warn('');
      open(undefined);
    }
    play(!playing);
  }

  function undo(redo = false) {
    jump(at);
    if (!disabled) dispatch({ type: redo ? 'redo' : 'undo' });
  }
  function locate() {
    session.current?.center();
    refresh((v) => v + 1);
  }
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if ((e.target as Element)?.closest?.('.studio-tutorial')) return;
    if (e.defaultPrevented || e.isComposing) return;
    if (barDraft) {
      if (e.key === 'Escape') {
        previewBar(undefined);
        resetBar((v) => v + 1);
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      return;
    }
    if (e.key === 'Escape' && popup) {
      e.preventDefault();
      e.stopImmediatePropagation();
      open(undefined);
      return;
    }
    if (
      (e.target as Element)?.closest?.('.timing-curve,.track-bar') &&
      e.key.startsWith('Arrow')
    )
      return;
    if (
      (e.target as Element)?.closest?.(
        'textarea,input:not([type=range]),[contenteditable=true]',
      )
    )
      return;
    const key = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if (key === 'escape') {
      if (retime.current) cancelTime();
      else if (drag.current) cancel();
      else close();
    } else if (retime.current || drag.current) return;
    else if (mod && (key === 'c' || key === 'insert')) copy();
    else if ((mod && key === 'v') || (e.shiftKey && key === 'insert')) paste();
    else if (mod && key === 'a') {
      pick(
        [...original].flatMap(([id, frames]) =>
          frames.filter((f) => inside(id, f.at)).map((f) => ({ id, at: f.at })),
        ),
      );
    } else if (mod && (key === 'z' || key === 'y'))
      undo(key === 'y' || e.shiftKey);
    else if (key === 'delete' || key === 'backspace') remove();
    else if (key === ' ' && !(e.target as Element)?.closest?.('button')) {
      playToggle();
    } else if (
      (key === 'arrowright' || key === 'arrowleft') &&
      !(e.target as Element)?.closest?.('input')
    ) {
      jump(
        clamp(
          at +
            ((key === 'arrowright' ? 1 : -1) * (e.shiftKey ? 10 : 1)) /
              (duration || 1),
          0,
          100,
        ),
      );
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  // Browser Edit menus and some embedded webviews send only clipboard
  // events. Keep the same in-memory clipboard as the keyboard and buttons.
  const clipboard = useRef<(e: ClipboardEvent) => void>(() => {});
  clipboard.current = (e) => {
    if (
      (e.target as Element)?.closest?.('.studio-tutorial') ||
      e.defaultPrevented ||
      drag.current ||
      retime.current ||
      playing ||
      (e.target as Element)?.closest?.(
        'textarea,input:not([type=range]),[contenteditable=true]',
      )
    )
      return;
    if (e.type === 'copy') {
      if (!selected.length) return;
      copy();
      e.clipboardData?.setData(
        'text/plain',
        JSON.stringify(copiedKeys.map((k) => k.frame)),
      );
    } else {
      if (!copiedKeys.length || e.clipboardData?.files.length) return;
      paste();
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  useLayoutEffect(() => {
    const paint = motionPreview(frame, node.id);
    session.current = paint;
    const win = frame.contentWindow!;
    let scheduled = 0;
    const update = () => {
      if (scheduled) return;
      scheduled = requestAnimationFrame(() => {
        scheduled = 0;
        refresh((x) => x + 1);
      });
    };
    let width = frame.clientWidth;
    const observer = new ResizeObserver(() => {
      const w = frame.clientWidth,
        h = frame.clientHeight;
      if (w !== width) {
        width = w;
        change(screenAt(w));
        pick([]);
        cancelTime();
        play(false);
        cancel();
      }
      setView({ width: w, height: h });
      measureTray(tray.current?.offsetHeight || 105);
      update();
    });
    observer.observe(frame);
    if (tray.current) observer.observe(tray.current);
    const keyboard = (e: KeyboardEvent) => keys.current(e);
    const transfer = (e: ClipboardEvent) => clipboard.current(e);
    const wheel = (e: WheelEvent) => {
      if (
        e.ctrlKey ||
        e.metaKey ||
        (e.target as Element)?.closest?.('.motion-tray')
      )
        return;
      e.preventDefault();
      if (!drag.current)
        win.scrollBy({
          top: e.deltaY * (e.deltaMode === 1 ? 16 : 1),
          left: e.deltaX,
          behavior: 'instant',
        });
    };
    const root = overlay.current!;
    root.focus({ preventScroll: true });
    root.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('copy', transfer, true);
    window.addEventListener('paste', transfer, true);
    window.addEventListener('keydown', keyboard, true);
    win.addEventListener('keydown', keyboard, true);
    win.addEventListener('scroll', update, true);
    frame.addEventListener('load', update);
    const poll = window.setInterval(() => {
      if (paint.stale()) update();
    }, 220);
    return () => {
      window.clearInterval(poll);
      cancelAnimationFrame(scheduled);
      observer.disconnect();
      root.removeEventListener('wheel', wheel);
      window.removeEventListener('copy', transfer, true);
      window.removeEventListener('paste', transfer, true);
      window.removeEventListener('keydown', keyboard, true);
      win.removeEventListener('keydown', keyboard, true);
      win.removeEventListener('scroll', update, true);
      frame.removeEventListener('load', update);
      paint.clear();
      session.current = null;
    };
  }, [frame, node.id]);

  useLayoutEffect(() => {
    if (drag.current && drag.current.source !== fingerprint) {
      cancel();
      warn('This animation changed while you were dragging. Try again.');
      return;
    }
    const paint = session.current!;
    setGeometry(
      paint.paint(
        pose,
        frames,
        at,
        !drag.current && !playing,
        tracks,
        timesByRow,
      ),
    );
  }, [
    revision,
    at,
    screen,
    draft,
    fingerprint,
    playing,
    tracks,
    node.id,
    timesByRow,
  ]);

  useLayoutEffect(() => {
    const list = rowsBox.current;
    const row = list?.querySelector<HTMLElement>('[data-active="true"]');
    if (list && row) row.scrollIntoView({ block: 'nearest' });
    const line = frame.contentDocument?.querySelector<HTMLElement>(
      '[data-layer-id="' + CSS.escape(node.id) + '"]',
    );
    const bounds = line?.getBoundingClientRect();
    if (bounds && (bounds.bottom < 28 || bounds.top > frame.clientHeight - 135))
      locate();
  }, [frame, node.id]);
  useEffect(() => {
    if (!playing) return;
    const length = duration || 3.2;
    const finishAt = duration
      ? Math.max(
          ...rows.map((n) =>
            timed(n.playback) ? trackWindow(n.playback).end : length,
          ),
        )
      : length;
    const from =
      elapsed !== undefined &&
      (elapsed < finishAt || rows.some((n) => n.playback?.loop))
        ? elapsed
        : at >= end || at <= beginAt
          ? 0
          : (at * length) / 100;
    const repeats = rows.some(
      (n) => n.playback?.loop && tracks.get(n.id)?.length,
    );
    const origin = performance.now();
    let id = requestAnimationFrame(step);
    function step(now: number) {
      const time = Math.max(0, from + (now - origin) / 1000);
      const t = repeats ? time : Math.min(time, finishAt);
      previewTime(t);
      const pos = repeats && t > length ? t % length : t;
      seek(roundTime((100 * pos) / length));
      if (repeats || time < finishAt) id = requestAnimationFrame(step);
      else play(false);
    }
    return () => cancelAnimationFrame(id);
  }, [playing, duration, source]);

  function coords(e: ReactPointer): Point {
    const r = overlay.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function begin(e: ReactPointer, kind: Drag['kind'], corner = 0) {
    if (!geometry || blocked || pastEnd || e.button !== 0 || drag.current)
      return;
    e.stopPropagation();
    e.preventDefault();
    play(false);
    open(undefined);
    pick([]);
    warn('');
    const point = coords(e);
    drag.current = {
      kind,
      pointer: e.pointerId,
      point,
      geometry,
      pose,
      corner,
      moved: false,
      source: fingerprint,
      last: angleOf(minus(point, geometry.center)),
      degrees: 0,
    };
    overlay.current!.setPointerCapture(e.pointerId);
  }
  function move(e: ReactPointer) {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    const point = coords(e),
      delta = minus(point, d.point);
    if (!d.moved && lengthOf(delta) < 2) return;
    d.moved = true;
    const { axes, points, center } = d.geometry;
    if (d.kind === 'move') {
      d.preview = translate(axes, d.pose, delta);
    } else if (d.kind === 'resize') {
      const diag = minus(points[d.corner], points[(d.corner + 2) % 4]);
      d.preview = resize(axes, d.pose, diag, delta, e.altKey);
    } else {
      const now = angleOf(minus(point, center));
      d.degrees += angleDelta(d.last, now) * Math.sign(determinant(axes));
      d.last = now;
      const rotate = d.pose.rotate + d.degrees;
      d.preview = {
        ...d.pose,
        rotate: clamp(
          e.shiftKey ? Math.round(rotate / 15) * 15 : round(rotate),
          -3600,
          3600,
        ),
      };
    }
    show(d.preview);
  }
  function finish(e: ReactPointer) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    move(e);
    cancel();
    if (d.preview && d.source === fingerprint) {
      const fields: Parameters<typeof writePose>[3] =
        d.kind === 'move'
          ? ['x', 'y']
          : d.kind === 'resize'
            ? ['scale', 'x', 'y']
            : ['rotate'];
      if (fields.some((k) => Math.abs(d.preview![k] - d.pose[k]) > 0.00005))
        save(d.preview, fields);
    }
  }
  const safeBottom = Math.max(40, view.height - trayHeight - 24);
  const visible = (p: Point) =>
    p.x > 14 && p.x < view.width - 14 && p.y > 12 && p.y < safeBottom;
  const host = frame.parentElement;
  if (!host) return null;
  function handles(g: Measured) {
    const { points, center, u, v } = g;
    const small = lengthOf(u) < 55 || lengthOf(v) < 55;
    const options = [times(v, -1), v, u, times(u, -1)].map((edge) => {
      const anchor = plus(center, times(edge, 0.5));
      return {
        anchor,
        p: plus(anchor, times(edge, 34 / Math.max(0.01, lengthOf(edge)))),
      };
    });
    const rotator = options.find((o) => visible(o.p));
    const corners = points
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => visible(p));
    const centerHandle = visible(center)
      ? center
      : {
          x: clamp(center.x, 34, view.width - 64),
          y: clamp(center.y, 50, safeBottom - 20),
        };
    const noCorners = corners.length === 0 || small;
    const rotation = rotator?.p || {
      x: clamp(centerHandle.x, 36, view.width - 34),
      y: Math.max(18, centerHandle.y - 40),
    };
    return (
      <>
        <svg
          className="motion-outline"
          width="100%"
          height="100%"
          aria-hidden="true"
        >
          <polygon
            points={points.map((p) => p.x + ',' + p.y).join(' ')}
            onPointerDown={(e) => begin(e, 'move')}
          />
          {rotator && (
            <line
              x1={rotator.anchor.x}
              y1={rotator.anchor.y}
              x2={rotation.x}
              y2={rotation.y}
            />
          )}
        </svg>
        <button
          className="motion-grip motion-move"
          style={position(centerHandle)}
          aria-label="Move at playhead"
          title="Drag to move at this point"
          onPointerDown={(e) => begin(e, 'move')}
        >
          <Move size={15} />
        </button>
        {!noCorners &&
          corners.map(({ p, i }) => (
            <button
              aria-label={'Resize at playhead ' + (i + 1)}
              title="Drag to resize · Alt keeps the center fixed"
              key={i}
              className="motion-grip motion-scale"
              style={{
                ...position(p),
                cursor: i % 2 ? 'nesw-resize' : 'nwse-resize',
              }}
              onPointerDown={(e) => begin(e, 'resize', i)}
            />
          ))}
        {noCorners && (
          <button
            aria-label="Resize at playhead"
            className="motion-grip motion-scale"
            style={position({ x: centerHandle.x + 36, y: centerHandle.y })}
            title="Drag to resize"
            onPointerDown={(e) => begin(e, 'resize', 2)}
          />
        )}
        <button
          className="motion-grip motion-turn"
          style={position(rotation)}
          title="Drag to rotate · Shift snaps to 15°"
          aria-label="Rotate at playhead"
          onPointerDown={(e) => begin(e, 'rotate')}
        >
          <RotateCw size={15} />
        </button>
      </>
    );
  }
  const Device =
    screen === 'desktop' ? Monitor : screen === 'tablet' ? Tablet : Smartphone;
  const available = candidates.filter(
    (n) =>
      !rowIds.includes(n.id) &&
      !nodeLocked(current, n.id) &&
      (name(n) + ' ' + n.kind)
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const playback = (
    <PlaybackControls
      key={node.id}
      disabled={blocked}
      value={barDraft?.id === node.id ? barDraft.p : node.playback}
      save={(p) => setPlayback(p)}
      count={rows.length}
      applyAll={(p) => setPlayback(p, true)}
    />
  );
  const curve = segmentKey ? (
    <TimingCurve
      key={node.id + '-' + screen + '-' + segmentKey.left.at}
      value={segmentKey.left.easing}
      disabled={blocked}
      start={Math.max(beginAt, segmentKey.left.at)}
      duration={duration}
      end={Math.min(end, segmentKey.right.at)}
      save={changeEase}
    />
  ) : null;
  return (
    <>
      <div className="motion-summary">
        <span className="motion-auto">
          <i /> Auto key
        </span>
        <strong title={name(node)}>{name(node)}</strong>
        {!timed(node.playback) && (
          <small>
            {shared?.scene
              ? 'Shared scroll · ' + name(shared)
              : 'Scrolls with this object'}
          </small>
        )}
        {syncable && (
          <button
            className="motion-launch"
            type="button"
            title="Use this section’s scroll position for all its children"
            onClick={sync}
          >
            Sync section timing
          </button>
        )}
      </div>
      {playback}
      <div className="motion-curve-area">
        {curve || (
          <p>
            Move, rotate or resize the object at the playhead to create its
            first animation.
          </p>
        )}
      </div>
      <div className="motion-tips">
        <div>
          <MoveHorizontal size={16} />
          Drag a bar to move it. Trim its edges or Shift-drag to stretch.
        </div>
        <div>
          <MousePointer2 size={16} />
          Shift-click to select more keys.
        </div>
        <div>
          <Copy size={16} />
          Copy and paste at the playhead with Ctrl/⌘ C and V.
        </div>
      </div>
      {selected.length > 1 && <small>{selected.length} keys selected</small>}
      {clips.length > 0 && (
        <small>
          {clips.length} {clips.length === 1 ? 'key' : 'keys'} copied
        </small>
      )}
      {createPortal(
        <div
          ref={overlay}
          className="motion-workbench"
          tabIndex={-1}
          role="region"
          aria-label="Canvas animation editor"
          onPointerDown={(e) => {
            if (
              e.button ||
              e.currentTarget !== e.target ||
              drag.current ||
              retime.current
            )
              return;
            open(undefined);
            const p = coords(e);
            const id = frame.contentDocument
              ?.elementFromPoint(p.x, p.y)
              ?.closest<HTMLElement>('[data-layer-id]')?.dataset.layerId;
            if (
              id &&
              id !== node.id &&
              candidates.some((n) => n.id === id && !nodeLocked(current, id))
            )
              chooseRow(id);
          }}
          onPointerMove={move}
          onPointerUp={finish}
          onPointerCancel={cancel}
          onLostPointerCapture={cancel}
        >
          {!playing && !barDraft && !pastEnd && geometry && handles(geometry)}
          {draft && (
            <output className="motion-readout">
              {drag.current?.kind === 'move'
                ? 'X ' +
                  Math.round(draft.x) +
                  '%   Y ' +
                  Math.round(draft.y) +
                  '%'
                : drag.current?.kind === 'resize'
                  ? Math.round(draft.scale * 100) + '%'
                  : Math.round(draft.rotate) + '°'}
            </output>
          )}
          <div
            ref={tray}
            className="motion-tray"
            onPointerMove={moveTime}
            onPointerUp={finishTime}
            onPointerCancel={cancelTime}
            onLostPointerCapture={cancelTime}
          >
            {(message || !geometry || (pastEnd && !playing && !barDraft)) && (
              <div role="status" className="motion-hint">
                {message ||
                  (pastEnd
                    ? 'This track runs from ' +
                      labelAt(beginAt) +
                      ' to ' +
                      labelAt(end) +
                      '.'
                    : '') ||
                  'Object is hidden or has no visible size at this width.'}
              </div>
            )}
            <div className="motion-strip">
              <button
                className="motion-play"
                title="Play or pause"
                aria-label={
                  playing ? 'Pause canvas animation' : 'Play canvas animation'
                }
                onClick={playToggle}
              >
                {playing ? (
                  <Pause size={15} />
                ) : (
                  <Play size={15} fill="currentColor" />
                )}
              </button>
              <output title={labelAt(at)}>
                {duration
                  ? Number(((at * duration) / 100).toFixed(2)) + 's'
                  : Number(at.toFixed(2)) + '%'}
              </output>
              <button
                type="button"
                className="motion-clock"
                aria-label="Playback settings"
                aria-expanded={popup === 'playback'}
                title="Playback settings"
                onClick={() => {
                  play(false);
                  open(popup === 'playback' ? undefined : 'playback');
                }}
              >
                <Clock3 size={15} />
              </button>
              {barDraft && (
                <span role="status" className="track-live">
                  {barDraft.edge === 'move' &&
                  !timed(barDraft.p) &&
                  trackWindow(barDraft.p).length === 100
                    ? 'Trim an edge first to make room'
                    : formatRange(barDraft.p) + ' · ' + name(node)}
                </span>
              )}
              <span className="motion-sep" />
              <button
                aria-expanded={popup === 'add'}
                aria-label="Add object to timeline"
                title="Add an object to the timeline"
                onClick={() => {
                  play(false);
                  filter('');
                  open(popup === 'add' ? undefined : 'add');
                }}
              >
                <Plus size={16} />
                <span className="wide-label">Object</span>
              </button>
              {sequenceItems.length >= 2 && (
                <button
                  type="button"
                  aria-label="Sequence tracks"
                  title="Sequence tracks"
                  aria-expanded={popup === 'sequence'}
                  onClick={() => {
                    play(false);
                    open(popup === 'sequence' ? undefined : 'sequence');
                  }}
                >
                  <ListOrdered size={16} />
                  <span className="wide-label">Sequence</span>
                </button>
              )}
              <button
                title="Add keyframe"
                aria-label="Add keyframe here"
                disabled={blocked || playing || !!exact || pastEnd}
                onClick={() => save(pose, [])}
              >
                <DiamondPlus size={16} />
              </button>
              <button
                title="Copy keyframes (Ctrl+C)"
                aria-label="Copy keyframes"
                disabled={!selected.length || playing}
                onClick={copy}
              >
                <Copy size={15} />
              </button>
              <button
                title="Paste at playhead (Ctrl+V)"
                aria-label="Paste keyframes"
                disabled={blocked || playing || !clips.length}
                onClick={paste}
              >
                <ClipboardPaste size={16} />
              </button>
              <button
                title="Delete selected keyframes"
                aria-label="Delete current keyframe"
                disabled={!selected.length || blocked || playing}
                onClick={remove}
              >
                <Trash2 size={15} />
              </button>
              <button
                className="motion-ease-toggle"
                aria-label="Edit easing"
                title="Edit easing"
                aria-expanded={popup === 'ease'}
                disabled={!segmentKey}
                onClick={() => {
                  play(false);
                  open(popup === 'ease' ? undefined : 'ease');
                }}
              >
                <Spline size={16} />
              </button>
              <span className="motion-size">
                <Device size={14} />
                {fieldName[screen]}
              </span>
              <button
                className="motion-skip"
                disabled={at <= beginAt}
                aria-label="Previous keyframe"
                title="Previous keyframe"
                onClick={() => jump(previous?.at ?? beginAt)}
              >
                <SkipBack size={14} />
              </button>
              <button
                className="motion-skip"
                disabled={at >= end}
                aria-label="Next keyframe"
                title="Next keyframe"
                onClick={() => jump(next?.at ?? end)}
              >
                <SkipForward size={14} />
              </button>
              <button
                className="motion-locate"
                title="Center on object"
                aria-label="Center on object"
                onClick={locate}
              >
                <Crosshair size={16} />
              </button>
              <button
                disabled={disabled || !history.past.length}
                title="Undo"
                aria-label="Undo timeline edit"
                onClick={() => undo()}
              >
                <Undo2 size={15} />
              </button>
              <button
                disabled={disabled || !history.future.length}
                title="Redo"
                aria-label="Redo timeline edit"
                onClick={() => undo(true)}
              >
                <Redo2 size={15} />
              </button>
              <button
                className="motion-done"
                onClick={close}
                aria-label="Done editing animation"
              >
                <Check size={15} />
                <span>Done</span>
              </button>
            </div>
            {popup && (
              <div
                className="lane-popup"
                role="dialog"
                aria-label={
                  popup === 'sequence'
                    ? 'Sequence tracks'
                    : popup === 'add'
                      ? 'Choose an object'
                      : popup === 'playback'
                        ? 'Playback settings'
                        : 'Adjust easing'
                }
              >
                <button
                  className="lane-close"
                  aria-label="Close timeline menu"
                  onClick={() => open(undefined)}
                >
                  <X size={16} />
                </button>
                {popup === 'sequence' ? (
                  <SequenceTracks
                    items={sequenceItems}
                    shared={sharedClock}
                    save={(changes) =>
                      applyTiming(changes, source, undefined, true)
                    }
                  />
                ) : popup === 'playback' ? (
                  playback
                ) : popup === 'ease' ? (
                  curve
                ) : (
                  <>
                    <strong>Add an object</strong>
                    {syncable && (
                      <button
                        type="button"
                        className="lane-sync"
                        disabled={disabled}
                        onClick={() => {
                          sync();
                          open(undefined);
                        }}
                      >
                        Sync section timing
                      </button>
                    )}
                    <input
                      autoFocus
                      type="search"
                      value={search}
                      placeholder="Search this page"
                      aria-label="Search timeline objects"
                      onChange={(e) => filter(e.target.value)}
                    />
                    <div className="lane-choices">
                      {available.map((n) => (
                        <button key={n.id} onClick={() => chooseRow(n.id)}>
                          <Plus size={14} />
                          <span>{name(n)}</span>
                          <small>{n.kind}</small>
                        </button>
                      ))}
                      {!available.length && (
                        <small>No more matching objects</small>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
            <div
              className="lane-list"
              ref={rowsBox}
              onPointerDown={() => open(undefined)}
            >
              <div className="lane lane-header">
                <span>
                  <span className="lane-now">{labelAt(at)}</span>
                  <span className="lane-count">
                    {rows.length} {rows.length === 1 ? 'object' : 'objects'}
                  </span>
                </span>
                <div className="lane-scale">
                  {[0, 25, 50, 75, 100].map((n) => (
                    <span key={n} style={{ left: n + '%' }}>
                      {labelAt(n)}
                    </span>
                  ))}
                  <input
                    type="range"
                    min={0}
                    max={duration || 100}
                    step={duration ? 'any' : 1}
                    value={duration ? (at * duration) / 100 : at}
                    aria-label="Canvas playhead"
                    aria-valuetext={labelAt(at)}
                    onPointerDown={() => play(false)}
                    onChange={(e) => {
                      const raw = duration
                        ? (+e.currentTarget.value * 100) / duration
                        : +e.currentTarget.value;
                      const t = duration
                        ? raw >= 99.95
                          ? 100
                          : Math.round(raw * duration) / duration
                        : raw;
                      jump(
                        track?.find(
                          (f) => Math.abs(t - f.at) < (duration ? 0.05 : 0.5),
                        )?.at ?? t,
                      );
                    }}
                  />
                  <span className="lane-head" style={{ left: at + '%' }} />
                </div>
              </div>
              {currentRows.map((n, index) => {
                const list = tracks.get(n.id) || [];
                const active = n.id === node.id;
                const w = windows.get(n.id)!;
                const color = [
                  'var(--studio-accent)',
                  '#087769',
                  '#a6630d',
                  '#13607d',
                  '#b34077',
                ][index % 5];
                const p = n.playback ?? initialPlayback;
                return (
                  <div
                    className="lane"
                    key={n.id}
                    data-active={active}
                    data-id={n.id}
                  >
                    <button
                      className="lane-name"
                      aria-pressed={active}
                      aria-label={'Edit track ' + name(n)}
                      title={name(n) + ' · ' + playbackTitle(n.playback)}
                      onClick={() => chooseRow(n.id)}
                    >
                      <i
                        style={{
                          background: [
                            'var(--studio-focus)',
                            '#099e91',
                            '#db8a2a',
                            '#1187a6',
                            '#dd5e89',
                          ][index % 5],
                        }}
                      />
                      <span>{name(n)}</span>
                      {duration > 0 && (
                        <small>
                          {timed(n.playback)
                            ? Number(trackWindow(p).length.toFixed(3)) + 's'
                            : 'Scroll'}
                        </small>
                      )}
                      {nodeLocked(current, n.id) && <Lock size={12} />}
                    </button>
                    <div
                      className="lane-keys"
                      style={
                        {
                          '--bar-color': color,
                          '--bar-fill': color + '1a',
                        } as React.CSSProperties
                      }
                      onPointerDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        e.preventDefault();
                        const r = e.currentTarget.getBoundingClientRect();
                        chooseRow(
                          n.id,
                          clamp(
                            Math.round(
                              ((100 * (e.clientX - r.left)) / r.width) *
                                (duration || 1),
                            ) / (duration || 1),
                            0,
                            100,
                          ),
                        );
                      }}
                    >
                      {list.length > 0 && (
                        <TrackBar
                          key={barReset}
                          name={name(n)}
                          value={p}
                          duration={duration}
                          revision={source}
                          disabled={disabled || nodeLocked(current, n.id)}
                          marks={[
                            0,
                            ...rows
                              .filter(
                                (r) =>
                                  r.id !== n.id &&
                                  !!timed(r.playback) === !!timed(p) &&
                                  original.get(r.id)?.length,
                              )
                              .flatMap((r) => {
                                const b = trackWindow(r.playback);
                                return [b.start, b.end];
                              }),
                          ]}
                          select={() => chooseRow(n.id)}
                          preview={(next, edge) => {
                            if (next && edge) {
                              previewBar({ id: n.id, p: next, edge });
                              const d = Math.max(
                                baseDuration,
                                trackScale([next]),
                              );
                              const b = windowOnRuler(next, d);
                              seek(edge === 'right' ? b.end : b.start);
                            } else previewBar(undefined);
                          }}
                          save={(next, rev, edge) =>
                            applyTiming(new Map([[n.id, next]]), rev, edge)
                          }
                        />
                      )}
                      {list.slice(0, -1).map(
                        (k, i) =>
                          list[i + 1].at > w.start &&
                          k.at < w.end && (
                            <span
                              className="lane-segment"
                              data-current={
                                active && k.at === segmentKey?.left.at
                              }
                              data-hold={k.easing === 'hold'}
                              key={i}
                              style={{
                                left: Math.max(k.at, w.start) + '%',
                                width:
                                  Math.max(
                                    0,
                                    Math.min(w.end, list[i + 1].at) -
                                      Math.max(w.start, k.at),
                                  ) + '%',
                              }}
                            />
                          ),
                      )}
                      <span
                        className="lane-cursor"
                        style={{ left: (timesByRow?.get(n.id) ?? at) + '%' }}
                      />
                      {list.map((f, i) => {
                        if (!inside(n.id, f.at)) return null;
                        const k = { id: n.id, at: f.at };
                        return (
                          <button
                            type="button"
                            key={i}
                            title={name(n) + ' · ' + labelAt(f.at)}
                            aria-label={
                              'Go to keyframe at ' +
                              labelAt(f.at) +
                              ' on ' +
                              name(n)
                            }
                            aria-pressed={selectedKey(selected, k)}
                            className="lane-diamond"
                            style={{ left: f.at + '%' }}
                            onPointerDown={(e) => beginTime(e, k)}
                            onClick={(e) => {
                              if (!e.detail) {
                                chooseRow(k.id, k.at);
                                pick([k]);
                              }
                            }}
                          >
                            <Diamond size={13} fill="currentColor" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>,
        host,
      )}
    </>
  );
}
