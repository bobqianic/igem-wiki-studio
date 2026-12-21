import { useRef, useState, type PointerEvent } from 'react';
import {
  easingCurves,
  timeLabel,
  type Curve,
  type Easing,
} from '../document/scenes';
import { clamp } from './motion-keys';
import './timing-curve.css';

const presets = [
  ['linear', 'Linear'],
  ['ease-in', 'Ease in'],
  ['ease-out', 'Ease out'],
  ['ease-in-out', 'Ease both'],
  ['hold', 'Hold'],
] as const;
const label = (value: Easing) =>
  presets.find(([id]) => value === id)?.[1] || 'Custom';
const handles = (e: Easing): Curve =>
  Array.isArray(e)
    ? e
    : e === 'hold' || e === 'linear'
      ? [0.25, 0.25, 0.75, 0.75]
      : easingCurves[e];
function line(e: Easing) {
  const [a, b, c, d] = handles(e);
  return e === 'hold'
    ? 'M0 100 H100 V0'
    : 'M0 100 C' +
        [a * 100, 100 - b * 100, c * 100, 100 - d * 100, 100, 0].join(' ');
}

export function TimingCurve({
  value = 'linear',
  start,
  end,
  disabled,
  duration = 0,
  save,
}: {
  value?: Easing;
  start: number;
  end: number;
  disabled?: boolean;
  duration?: number;
  save: (ease: Easing) => void;
}) {
  const [draft, set] = useState<Curve>();
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ index: number; pointer: number } | null>(null);
  const showing = draft || value;
  const points = handles(showing);
  function move(e: PointerEvent) {
    const held = drag.current;
    if (!held || e.pointerId !== held.pointer || !root.current) return;
    const rect = root.current.getBoundingClientRect();
    const p: Curve = [...points];
    const n = (v: number) => Math.round(clamp(v, 0, 1) * 1000) / 1000;
    p[held.index] = n((e.clientX - rect.left) / rect.width);
    p[held.index + 1] = n(1 - (e.clientY - rect.top) / rect.height);
    set(p);
    return p;
  }
  return (
    <div className="timing-curve">
      <div className="timing-title">
        <strong>Easing</strong>
        <span>
          {timeLabel(start, duration)} → {timeLabel(end, duration)}
        </span>
      </div>
      <div className="timing-grid" role="group" aria-label="Easing to next key">
        {presets.map(([id, name]) => (
          <button
            type="button"
            disabled={disabled}
            key={id}
            aria-pressed={showing === id}
            onClick={() => save(id)}
          >
            <svg viewBox="-5 -5 110 110" aria-hidden="true">
              <path d={line(id)} />
            </svg>
            {name}
          </button>
        ))}
        <button
          type="button"
          disabled={disabled}
          aria-pressed={Array.isArray(showing)}
          onClick={() => {
            if (!Array.isArray(showing)) save([0.25, 0.1, 0.25, 1]);
          }}
        >
          <svg viewBox="-5 -5 110 110" aria-hidden="true">
            <path d={line([0.25, 0.1, 0.25, 1])} />
          </svg>
          Custom
        </button>
      </div>
      <div
        className="timing-chart"
        ref={root}
        aria-label={label(showing) + ' easing curve'}
      >
        <svg
          preserveAspectRatio="none"
          viewBox="0 0 100 100"
          aria-hidden="true"
        >
          {showing !== 'hold' && (
            <path
              className="timing-arms"
              d={
                'M0 100 L' +
                points[0] * 100 +
                ' ' +
                (100 - points[1] * 100) +
                ' M100 0 L' +
                points[2] * 100 +
                ' ' +
                (100 - points[3] * 100)
              }
            />
          )}
          <path d={line(showing)} />
        </svg>
        {showing !== 'hold' &&
          [0, 2].map((i) => (
            <button
              key={i}
              type="button"
              disabled={disabled}
              aria-label={i === 0 ? 'Start curve handle' : 'End curve handle'}
              title="Drag to customize easing or use arrow keys"
              style={{
                left: points[i] * 100 + '%',
                bottom: points[i + 1] * 100 + '%',
              }}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = { index: i, pointer: e.pointerId };
              }}
              onPointerMove={move}
              onPointerUp={(e) => {
                const p = draft && move(e);
                drag.current = null;
                set(undefined);
                if (p) save(p);
              }}
              onLostPointerCapture={() => {
                drag.current = null;
                set(undefined);
              }}
              onKeyDown={(e) => {
                if (!e.key.startsWith('Arrow')) return;
                e.stopPropagation();
                e.preventDefault();
                const p: Curve = [...points],
                  j = i + Number(['ArrowUp', 'ArrowDown'].includes(e.key));
                p[j] =
                  clamp(
                    Math.round(p[j] * 100) +
                      (['ArrowUp', 'ArrowRight'].includes(e.key) ? 2 : -2),
                    0,
                    100,
                  ) / 100;
                save(p);
              }}
            />
          ))}
      </div>
    </div>
  );
}
