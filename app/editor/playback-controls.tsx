import { useState } from 'react';
import {
  MousePointerClick,
  MousePointer2,
  Mouse,
  FilePlay,
  Repeat2,
  MoveLeft,
  ArrowLeftRight,
} from 'lucide-react';
import {
  timed,
  trackWindow,
  changeWindow,
  resetWindow,
  type Playback,
} from '../document/scenes';
import './playback-controls.css';

const starts = [
  ['load', 'Page load', FilePlay],
  ['scroll', 'Scroll', Mouse],
  ['click', 'Click', MousePointerClick],
  ['hover', 'Hover', MousePointer2],
] as const;
export const playbackTitle = (p?: Playback) =>
  p?.trigger === 'enter'
    ? 'On entry'
    : starts.find((s) => s[0] === (p?.trigger || 'scroll'))?.[1];
function TimeField({
  label,
  value,
  unit,
  disabled,
  onSave,
}: {
  label: string;
  value: number;
  unit: string;
  disabled?: boolean;
  onSave: (n: number) => void;
}) {
  const [draft, setDraft] = useState<string>();
  return (
    <label>
      <span>{label}</span>
      <input
        type="number"
        aria-label={label + ' of animation'}
        step="any"
        disabled={disabled}
        value={draft ?? Number(value.toFixed(4))}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={() => {
          const n = Number(draft);
          setDraft(undefined);
          if (draft?.trim() && Number.isFinite(n) && n !== value) onSave(n);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          }
          if (e.key === 'Escape') {
            e.stopPropagation();
            setDraft(undefined);
          }
        }}
      />
      {unit}
    </label>
  );
}
export function PlaybackControls({
  value,
  disabled,
  save,
  count,
  applyAll,
}: {
  value?: Playback;
  disabled?: boolean;
  save: (next: Playback) => void;
  count?: number;
  applyAll?: (next: Playback) => void;
}) {
  const p: Playback = value ?? { trigger: 'scroll' };
  const seconds = timed(p);
  const w = trackWindow(p);
  const unit = seconds ? 's' : '%';
  const scroll = p.trigger === 'enter' || p.trigger === 'scroll';
  const [draft, set] = useState<string>();
  const [error, warn] = useState('');
  function commit() {
    if (draft === undefined) return;
    const n = Number(draft);
    if (!(n >= 0.1 && n <= 600)) {
      warn('Enter a duration from 0.1 to 600 seconds.');
      return;
    }
    warn('');
    set(undefined);
    if (n !== seconds) save({ ...p, duration: n });
  }
  function change(trigger: Playback['trigger']) {
    if (trigger === p.trigger) return;
    warn('');
    set(undefined);
    if (trigger === 'scroll') {
      const span = p.scrollSpan ?? 100;
      save({
        ...p,
        trigger,
        loop: false,
        alternate: false,
        scrollSpan: span,
        start: Math.max(
          0,
          Math.min(
            (w.start * span) / w.span,
            100 - (span * (w.last - w.first)) / 100,
          ),
        ),
      });
    } else
      save({
        ...p,
        trigger,
        duration: p.duration ?? 3,
        start: seconds ? w.start : (w.start * (p.duration ?? 3)) / w.span,
      });
  }
  return (
    <div className="playback-settings">
      <strong>Start animation</strong>
      <div
        className="playback-options"
        role="group"
        aria-label="Start animation"
      >
        {starts.map(([id, label, Icon]) => (
          <button
            key={id}
            disabled={disabled}
            type="button"
            aria-pressed={id === 'scroll' ? scroll : p.trigger === id}
            onClick={() => {
              if (id !== 'scroll' || !scroll)
                change(id === 'scroll' ? 'enter' : id);
            }}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>
      {scroll && (
        <div
          className="playback-options scroll-options"
          role="group"
          aria-label="Scroll behavior"
        >
          <button
            type="button"
            disabled={disabled}
            aria-pressed={!seconds}
            onClick={() => change('scroll')}
          >
            Follow scroll
          </button>
          <button
            type="button"
            disabled={disabled}
            aria-pressed={!!seconds}
            onClick={() => change('enter')}
          >
            On entry
          </button>
        </div>
      )}
      <div className="track-fields">
        <TimeField
          label="Start"
          unit={unit}
          disabled={disabled}
          value={w.start}
          onSave={(v) => save(changeWindow(p, 'move', v))}
        />
        <TimeField
          label="End"
          unit={unit}
          disabled={disabled}
          value={w.end}
          onSave={(v) =>
            save(changeWindow(p, 'right', v, v > w.origin + w.span))
          }
        />
      </div>
      {(w.first !== 0 || w.last !== 100) && (
        <button
          type="button"
          disabled={disabled}
          className="playback-apply"
          onClick={() => save(resetWindow(p))}
        >
          Restore trimmed keys
        </button>
      )}
      {seconds > 0 && (
        <label className="playback-duration">
          <span>
            {w.first !== 0 || w.last !== 100 ? 'Source duration' : 'Duration'}
          </span>
          <span>
            <input
              aria-label="Duration in seconds"
              disabled={disabled}
              type="number"
              min={0.1}
              max={600}
              step="any"
              value={draft ?? seconds}
              onChange={(e) => {
                set(e.target.value);
                warn('');
              }}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  set(undefined);
                  warn('');
                }
              }}
            />
            s
          </span>
        </label>
      )}
      {error && <small role="alert">{error}</small>}
      <div className="playback-options play-options">
        {!!seconds && (
          <button
            type="button"
            disabled={disabled}
            aria-pressed={!!p.loop}
            onClick={() => save({ ...p, loop: !p.loop, alternate: false })}
          >
            <Repeat2 size={14} />
            Loop
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          aria-pressed={!!p.reverse}
          onClick={() => save({ ...p, reverse: !p.reverse })}
        >
          <MoveLeft size={14} />
          Reverse
        </button>
        {p.loop && (
          <button
            type="button"
            title="Alternate direction after each pass"
            disabled={disabled}
            aria-pressed={!!p.alternate}
            onClick={() => save({ ...p, alternate: !p.alternate })}
          >
            <ArrowLeftRight size={14} />
            Ping-pong
          </button>
        )}
      </div>
      {applyAll && !!count && count > 1 && (
        <button
          className="playback-apply"
          disabled={disabled}
          type="button"
          onClick={() => applyAll(p)}
        >
          Apply playback to all {count} tracks
        </button>
      )}
    </div>
  );
}
