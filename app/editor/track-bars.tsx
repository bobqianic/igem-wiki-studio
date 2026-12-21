import { useRef, useState, type PointerEvent } from 'react';
import { ArrowUp, ArrowDown, GripHorizontal, Check } from 'lucide-react';
import {
  type Playback,
  type Edge,
  changeWindow,
  trackWindow,
  timed,
  arrangeTracks,
  roundTime,
} from '../document/scenes';
import './track-bars.css';

export const initialPlayback: Playback = { trigger: 'scroll' };
export function windowOnRuler(p: Playback | undefined, duration: number) {
  const w = trackWindow(p);
  const factor = w.seconds ? 100 / duration : 1;
  return {
    start: roundTime(w.start * factor),
    end: roundTime(w.end * factor),
    origin: roundTime(w.origin * factor),
    span: roundTime(w.span * factor),
  };
}
export function trackScale(items: (Playback | undefined)[]) {
  return Math.max(
    0,
    ...items.map((p) => {
      const w = trackWindow(p);
      return w.seconds ? Math.max(w.span, w.end) : 0;
    }),
  );
}
export const formatRange = (p: Playback) => {
  const w = trackWindow(p),
    unit = w.seconds ? 's' : '%';
  return (
    Number(w.start.toFixed(3)) + unit + ' – ' + Number(w.end.toFixed(3)) + unit
  );
};
type Hold = {
  pointer: number;
  part: Edge;
  input: Playback;
  x: number;
  scale: number;
  marks: number[];
  revision: string;
  moved: boolean;
};
export function TrackBar({
  name,
  value,
  duration,
  revision,
  disabled,
  marks,
  preview,
  save,
  select,
}: {
  name: string;
  value: Playback;
  duration: number;
  revision: string;
  disabled: boolean;
  marks: number[];
  preview: (p?: Playback, edge?: Edge) => void;
  save: (p: Playback, revision: string, edge: Edge) => void;
  select: () => void;
}) {
  const hold = useRef<Hold | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const win = windowOnRuler(value, duration);
  const range = formatRange(value);
  const fullScroll = !timed(value) && win.end - win.start >= 100;
  function begin(e: PointerEvent<HTMLButtonElement>, part: Edge) {
    if (e.button !== 0 || hold.current) return;
    e.stopPropagation();
    e.preventDefault();
    const width = ref.current!.parentElement!.getBoundingClientRect().width;
    hold.current = {
      pointer: e.pointerId,
      part,
      input: value,
      x: e.clientX,
      revision,
      marks,
      scale: (timed(value) ? duration : 100) / width,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    select();
  }
  function move(e: PointerEvent) {
    const h = hold.current;
    if (!h || e.pointerId !== h.pointer) return;
    const dx = e.clientX - h.x;
    if (!h.moved && Math.abs(dx) < 3) return;
    h.moved = true;
    const w = trackWindow(h.input);
    const original = h.part === 'right' ? w.end : w.start;
    const step = (w.seconds ? 100 : 10) * (e.altKey ? 10 : 1);
    let v = Math.round((original + dx * h.scale) * step) / step;
    if (!e.altKey) {
      let margin = 6 * h.scale;
      for (const mark of h.marks)
        for (const offset of h.part === 'move' ? [0, w.length] : [0]) {
          const gap = Math.abs(mark - offset - v);
          if (gap < margin) {
            margin = gap;
            v = mark - offset;
          }
        }
    }
    const next =
      dx === 0 ? h.input : changeWindow(h.input, h.part, v, e.shiftKey);
    preview(next, h.part);
    return next;
  }
  function cancel() {
    if (hold.current) {
      hold.current = null;
      preview();
    }
  }
  function finish(e: PointerEvent) {
    const h = hold.current;
    if (!h || h.pointer !== e.pointerId) return;
    const next = move(e);
    hold.current = null;
    preview();
    if (
      next &&
      JSON.stringify(trackWindow(next)) !== JSON.stringify(trackWindow(h.input))
    )
      save(next, h.revision, h.part);
  }
  return (
    <div
      ref={ref}
      className="track-bar"
      style={{
        left: win.start + '%',
        width: Math.max(0, win.end - win.start) + '%',
      }}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
    >
      {(['move', 'left', 'right'] as const).map((part) => {
        const action =
          part === 'move'
            ? 'Move track'
            : part === 'left'
              ? 'Trim start'
              : 'Trim end';
        return (
          <button
            type="button"
            key={part}
            aria-label={action + ' ' + name}
            title={
              action +
              ' · ' +
              range +
              (part === 'move'
                ? fullScroll
                  ? ' · Trim an edge first to make room'
                  : ' · Alt to ignore snapping'
                : ' · Shift to stretch')
            }
            disabled={disabled}
            className={'track-' + part}
            onPointerDown={(e) => begin(e, part)}
            onClick={(e) => {
              if (e.detail === 0) select();
            }}
            onKeyDown={(e) => {
              if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
              e.preventDefault();
              e.stopPropagation();
              const w = trackWindow(value),
                delta =
                  (e.key === 'ArrowLeft' ? -1 : 1) *
                  (w.seconds ? 0.05 : 1) *
                  (e.altKey ? 0.1 : 1);
              save(
                changeWindow(
                  value,
                  part,
                  (part === 'right' ? w.end : w.start) + delta,
                  e.shiftKey,
                ),
                revision,
                part,
              );
            }}
          >
            {part === 'move' ? (
              <>
                <GripHorizontal size={13} />
                <span>{range}</span>
              </>
            ) : (
              <i />
            )}
          </button>
        );
      })}
    </div>
  );
}
export function SequenceTracks({
  items,
  shared,
  save,
}: {
  items: { id: string; name: string; playback: Playback }[];
  shared: boolean;
  save: (changes: Map<string, Playback>) => void;
}) {
  // Read the existing sequence from the saved timings, regardless of which
  // object opened the editor. No second copy of the order needs to be saved.
  const [order, sort] = useState(() => {
    const list = [...items];
    if (items.every((n) => !!timed(n.playback) === !!timed(items[0].playback)))
      list.sort((a, b) => (a.playback.start ?? 0) - (b.playback.start ?? 0));
    return list.map((n) => n.id);
  });
  const [skip, exclude] = useState<string[]>([]);
  const [scroll, follow] = useState(
    shared && items.every((n) => !timed(n.playback)),
  );
  const ordered = order.flatMap((id) => items.filter((n) => n.id === id));
  const [gap, setGap] = useState(() => {
    if (!ordered.every((n) => scroll !== !!timed(n.playback))) return '0';
    const ranges = ordered.map((n) => trackWindow(n.playback));
    const gaps = ranges.slice(1).map((w, i) => w.start - ranges[i].end);
    return gaps[0] > 0 && gaps.every((g) => Math.abs(g - gaps[0]) < 1e-7)
      ? String(roundTime(gaps[0]))
      : '0';
  });
  const chosen = ordered.filter((n) => !skip.includes(n.id));
  let changes: Map<string, Playback> = new Map(),
    error = '';
  try {
    const next = arrangeTracks(
      chosen.map((n) => n.playback),
      Number(gap),
      scroll,
    );
    changes = new Map(chosen.map((n, i) => [n.id, next[i]]));
  } catch (e) {
    error = (e as Error).message;
  }
  function swap(i: number, j: number) {
    const ids = ordered.map((n) => n.id);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    sort(ids);
  }
  return (
    <div className="track-sequence">
      <strong>Sequence tracks</strong>
      {shared && (
        <div className="sequence-mode">
          <button
            aria-pressed={!scroll}
            onClick={() => {
              if (scroll) {
                follow(false);
                setGap('0');
              }
            }}
          >
            Page load
          </button>
          <button
            aria-pressed={scroll}
            onClick={() => {
              if (!scroll) {
                follow(true);
                setGap('0');
              }
            }}
          >
            Shared scroll
          </button>
        </div>
      )}
      <small>
        {scroll
          ? 'Fit the selected tracks into one scroll scene.'
          : 'Play once on page load, in this order. This replaces the selected triggers and turns off looping.'}
      </small>
      <div className="sequence-list">
        {ordered.map((n, i) => (
          <div key={n.id}>
            <button
              className="sequence-pick"
              aria-pressed={!skip.includes(n.id)}
              aria-label={'Include ' + n.name}
              onClick={() =>
                exclude(
                  skip.includes(n.id)
                    ? skip.filter((id) => id !== n.id)
                    : [...skip, n.id],
                )
              }
            >
              <i>{!skip.includes(n.id) && <Check size={12} />}</i>
              <span>{n.name}</span>
              {changes.has(n.id) && (
                <small>{formatRange(changes.get(n.id)!)}</small>
              )}
            </button>
            <button
              disabled={!i}
              aria-label={'Move ' + n.name + ' earlier'}
              onClick={() => swap(i, i - 1)}
            >
              <ArrowUp size={14} />
            </button>
            <button
              disabled={i === ordered.length - 1}
              aria-label={'Move ' + n.name + ' later'}
              onClick={() => swap(i, i + 1)}
            >
              <ArrowDown size={14} />
            </button>
          </div>
        ))}
      </div>
      <label>
        Gap between tracks{' '}
        <input
          type="number"
          value={gap}
          min={0}
          step={scroll ? 1 : 0.1}
          onChange={(e) => setGap(e.target.value)}
        />
        {scroll ? '%' : 's'}
      </label>
      {error && <small role="alert">{error}</small>}
      <button
        className="motion-done"
        disabled={!!error}
        onClick={() => save(changes)}
      >
        Apply sequence
      </button>
    </div>
  );
}
