// Serializable canvas settings shared by the renderer, editor and MCP.
export const screens = ['desktop', 'tablet', 'mobile'] as const;
export type Screen = (typeof screens)[number];
export type Box = {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  width?: number;
  height?: number;
  minWidth?: number;
  maxWidth?: number;
  ratio?: number;
  hidden?: boolean;
};
export type Curve = [number, number, number, number];
export const easingCurves = {
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
} satisfies Record<string, Curve>;
export type Easing = 'linear' | 'hold' | keyof typeof easingCurves | Curve;
export type Frame = {
  at: number;
  /** Interpolation from this key to the next one. */
  easing?: Easing;
  x?: number;
  y?: number;
  scale?: number;
  rotate?: number;
  opacity?: number;
  z?: number;
};
export type Scene = { distance: number; mobileDistance?: number; pin: boolean };
export const triggers = ['scroll', 'enter', 'load', 'click', 'hover'] as const;
export type Playback = {
  trigger: (typeof triggers)[number];
  /** Seconds for one pass. Scroll-following tracks have no clock. */
  duration?: number;
  /** Delay in seconds, or starting progress in percent for follow-scroll. */
  start?: number;
  /** Non-destructive in/out points in the normalized source. */
  trimIn?: number;
  trimOut?: number;
  scrollSpan?: number;
  loop?: boolean;
  reverse?: boolean;
  alternate?: boolean;
};
export const timed = (p?: Playback) =>
  p && p.trigger !== 'scroll' ? (p.duration ?? 3) : 0;
export function timeLabel(percent: number, duration: number) {
  return duration
    ? Number(((percent * duration) / 100).toFixed(4)) + 's'
    : Number(percent.toFixed(4)) + '%';
}
export const roundTime = (n: number) => Math.round(n * 1e8) / 1e8;
export function trackWindow(p?: Playback) {
  const seconds = timed(p),
    start = p?.start ?? 0;
  const span = seconds || p?.scrollSpan || 100;
  const first = p?.trimIn ?? 0,
    last = p?.trimOut ?? 100;
  const origin = roundTime(start - (first * span) / 100);
  const length = roundTime((span * (last - first)) / 100);
  return {
    start,
    end: roundTime(start + length),
    origin,
    span,
    first,
    last,
    length,
    seconds,
  };
}
// Convert a trigger's elapsed time to a source position. The editor keeps
// all the original keys, even those before/after the visible interval.
export function sourcePosition(
  p: Playback | undefined,
  elapsed: number,
  length: number,
) {
  const w = trackWindow(p);
  const local = w.seconds ? elapsed : (100 * elapsed) / length;
  const passes = Math.max(0, local - w.start) / w.length;
  const repeat = !!(w.seconds && p?.loop);
  const fraction = repeat ? passes % 1 : Math.min(1, passes);
  const inverted =
    !!p?.reverse !== !!(repeat && p?.alternate && Math.floor(passes) % 2);
  return w.first + (inverted ? 1 - fraction : fraction) * (w.last - w.first);
}
export type Edge = 'move' | 'left' | 'right';
export function changeWindow(
  p: Playback,
  edge: Edge,
  value: number,
  stretch = false,
): Playback {
  const w = trackWindow(p),
    max = w.seconds ? 86400 : 100,
    min = w.seconds ? Math.min(0.01, w.length) : Math.min(0.1, w.length);
  const clamp = (n: number, low: number, high: number) =>
    roundTime(Math.max(low, Math.min(high, n)));
  if (edge === 'move') return { ...p, start: clamp(value, 0, max - w.length) };
  const left = edge === 'left';
  const a = left ? clamp(value, 0, w.end - min) : w.start;
  const b = left ? w.end : clamp(value, w.start + min, max);
  if (stretch) {
    const span = clamp(
      (100 * (b - a)) / (w.last - w.first),
      0.1,
      w.seconds ? 600 : 100,
    );
    const length = (span * (w.last - w.first)) / 100;
    return {
      ...p,
      start: roundTime(left ? Math.max(0, b - length) : a),
      ...(w.seconds ? { duration: span } : { scrollSpan: span }),
    };
  }
  // A normal trim never scales the source. Dragging out recovers hidden keys.
  // Enforce the minimum after rounding: on a long track, rounding a fraction
  // of a percent can otherwise drop the visible time just below 10 ms.
  const minSource = Math.min(w.last - w.first, (100 * min) / w.span);
  if (left) {
    const start = clamp(a, Math.max(0, w.origin), w.end - min);
    return {
      ...p,
      start,
      trimIn: Math.min(
        w.last - minSource,
        clamp(((start - w.origin) * 100) / w.span, 0, w.last),
      ),
    };
  }
  return {
    ...p,
    trimOut: Math.max(
      w.first + minSource,
      clamp(((b - w.origin) * 100) / w.span, w.first, 100),
    ),
  };
}
export function resetWindow(p: Playback): Playback {
  const { trimIn, trimOut, ...rest } = p;
  const w = trackWindow(p);
  return {
    ...rest,
    start: Math.max(0, Math.min(w.origin, (w.seconds ? 86400 : 100) - w.span)),
  };
}
export function arrangeTracks(
  items: Playback[],
  gap: number,
  scroll = false,
): Playback[] {
  if (items.length < 2 || !Number.isFinite(gap) || gap < 0)
    throw Error('Choose at least two animations and a non-negative gap.');
  const space = 100 - gap * (items.length - 1);
  if (scroll && space < items.length * 0.1)
    throw Error('Reduce the gap to fit the scroll range.');
  // Fit the visible portions, so a clipped source doesn't introduce dead
  // space between animations. A full source spans at most one scroll scene.
  const span = scroll
    ? Math.min(
        100,
        space /
          items.reduce((sum, p) => {
            const { first, last } = trackWindow(p);
            return sum + (last - first) / 100;
          }, 0),
      )
    : 0;
  let cursor = 0;
  return items.map((p) => {
    const { scrollSpan, ...rest } = p;
    const next: Playback = {
      ...rest,
      trigger: scroll ? 'scroll' : 'load',
      start: roundTime(cursor),
      loop: false,
      alternate: false,
    };
    if (scroll) next.scrollSpan = span;
    else next.duration = p.duration ?? 3;
    const w = trackWindow(next);
    cursor += (w.span * (w.last - w.first)) / 100 + gap;
    if (w.length < (scroll ? 0.001 : 0.01))
      throw Error('Restore more of the trimmed track before sequencing.');
    if (w.end > 86400) throw Error('This sequence exceeds 24 hours.');
    return next;
  });
}
/** Local pose for the editor's simulated trigger, in normalized key coordinates. */
export function playbackPosition(
  p: Playback | undefined,
  elapsed: number,
  length: number,
) {
  return sourcePosition(p, elapsed, length);
}
export type SceneSettings = {
  scene?: Scene;
  playback?: Playback;
  track?: Partial<Record<Screen, Frame[]>>;
  constraints?: Partial<Record<Screen, Box>>;
};
export const screenAt = (width: number): Screen =>
  width <= 760 ? 'mobile' : width <= 1000 ? 'tablet' : 'desktop';
export const applicable = <T>(
  values: Partial<Record<Screen, T>>,
  screen: Screen,
) =>
  values[screen] ??
  (screen === 'mobile' ? values.tablet : undefined) ??
  values.desktop;
const num = (x: unknown, min: number, max: number) =>
  typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max;
const record = (v: unknown) =>
  !!v && typeof v === 'object' && !Array.isArray(v);
function keys(v: unknown, check: (key: string, x: any) => boolean) {
  return (
    record(v) && Object.entries(v as object).every(([k, x]) => check(k, x))
  );
}
export function validScenes(n: SceneSettings & { kind: string }) {
  const p = n.playback;
  if (
    p !== undefined &&
    (!keys(p, (k, v) =>
      k === 'trigger'
        ? triggers.includes(v)
        : k === 'duration'
          ? num(v, 0.1, 600)
          : k === 'start'
            ? num(v, 0, 86400)
            : k === 'trimIn' || k === 'trimOut'
              ? num(v, 0, 100)
              : k === 'scrollSpan'
                ? num(v, 0.1, 100)
                : ['loop', 'reverse', 'alternate'].includes(k) &&
                  typeof v === 'boolean',
    ) ||
      !triggers.includes(p.trigger) ||
      (p.trigger === 'scroll' && (p.loop || p.alternate)) ||
      (p.alternate && !p.loop) ||
      trackWindow(p).length < (timed(p) ? 0.01 : 0.001) ||
      trackWindow(p).end > (timed(p) ? 86400 : 100) + 1e-7)
  )
    return false;
  if (
    n.scene !== undefined &&
    (n.kind !== 'section' ||
      !keys(n.scene, (k, x) =>
        k === 'pin'
          ? typeof x === 'boolean'
          : ['distance', 'mobileDistance'].includes(k) && num(x, 0, 2000),
      ) ||
      typeof n.scene.pin !== 'boolean' ||
      !num(n.scene.distance, 0, 2000))
  )
    return false;
  if (
    n.constraints !== undefined &&
    !keys(
      n.constraints,
      (screen, box) =>
        screens.includes(screen as Screen) &&
        keys(box, (k, x) => {
          if (k === 'hidden') return typeof x === 'boolean';
          if (['left', 'right', 'top', 'bottom'].includes(k))
            return num(x, -500, 500);
          if (k === 'width') return num(x, 0.1, 500);
          if (k === 'ratio') return num(x, 0.01, 100);
          return (
            ['minWidth', 'maxWidth', 'height'].includes(k) && num(x, 1, 12000)
          );
        }) &&
        !(
          box.left !== undefined &&
          box.right !== undefined &&
          box.width !== undefined
        ) &&
        !(
          box.top !== undefined &&
          box.bottom !== undefined &&
          box.height !== undefined
        ) &&
        !(box.minWidth > box.maxWidth),
    )
  )
    return false;
  return (
    n.track === undefined ||
    keys(
      n.track,
      (s, frames) =>
        screens.includes(s as Screen) &&
        Array.isArray(frames) &&
        frames.length >= 2 &&
        frames.length <= 80 &&
        frames.every(
          (f, i) =>
            keys(f, (k, x) => {
              if (k === 'easing')
                return (
                  x === 'linear' ||
                  x === 'hold' ||
                  (typeof x === 'string' && Object.hasOwn(easingCurves, x)) ||
                  (Array.isArray(x) &&
                    x.length === 4 &&
                    Array.from(x).every((n) => num(n, 0, 1)))
                );
              if (k === 'opacity') return num(x, 0, 1);
              if (k === 'scale') return num(x, 0.01, 20);
              if (k === 'at') return num(x, 0, 100);
              if (k === 'rotate') return num(x, -3600, 3600);
              if (k === 'z') return Number.isInteger(x) && num(x, -1000, 1000);
              return ['x', 'y'].includes(k) && num(x, -2000, 2000);
            }) &&
            num(f.at, 0, 100) &&
            (!i || frames[i - 1].at < f.at),
        ),
    )
  );
}
// Match CSS cubic-bezier timing. Solve x(s) for elapsed time, then evaluate
// y(s). Bisection stays stable even when a tangent is vertical.
function cubic(s: number, p: number, q: number) {
  const r = 1 - s;
  return 3 * r * r * s * p + 3 * r * s * s * q + s * s * s;
}
export function eased(easing: Easing | undefined, t: number) {
  if (t <= 0 || t >= 1 || !easing || easing === 'linear') return t;
  if (easing === 'hold') return 0;
  const [x1, y1, x2, y2] = Array.isArray(easing)
    ? easing
    : easingCurves[easing];
  return cubic(parameter(x1, x2, t), y1, y2);
}
function parameter(x1: number, x2: number, t: number) {
  if (t <= 0 || t >= 1) return t;
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 26; i++) {
    const s = (lo + hi) / 2;
    const x = cubic(s, x1, x2);
    if (x === t) return s;
    if (x < t) lo = s;
    else hi = s;
  }
  return (lo + hi) / 2;
}
export function interpolate(frames: Frame[], at: number) {
  const i = frames.findIndex((f) => f.at >= at);
  const b = frames[i < 0 ? frames.length - 1 : i],
    a = i > 0 ? frames[i - 1] : b;
  const t = b.at === a.at ? 0 : eased(a.easing, (at - a.at) / (b.at - a.at));
  function mix(k: Exclude<keyof Frame, 'easing'>, base = 0) {
    const start = a[k] ?? base;
    return start + ((b[k] ?? base) - start) * t;
  }
  return {
    x: mix('x'),
    y: mix('y'),
    scale: mix('scale', 1),
    rotate: mix('rotate'),
    opacity: mix('opacity', 1),
    z:
      a.z === undefined && b.z === undefined ? undefined : Math.round(mix('z')),
  };
}
// Reparameterize the visible part of a cubic Bézier so trimming a curve
// doesn't change its velocity or the values at the new endpoints.
function croppedEase(
  e: Easing | undefined,
  from: number,
  to: number,
): Easing | undefined {
  if (!e || e === 'linear' || e === 'hold' || (from === 0 && to === 1))
    return e;
  const [x1, y1, x2, y2] = Array.isArray(e) ? e : easingCurves[e];
  const a = parameter(x1, x2, from),
    b = parameter(x1, x2, to);
  const controls = (v1: number, v2: number) => {
    const slope = (s: number) =>
      (1 - s) ** 2 * v1 + 2 * (1 - s) * s * (v2 - v1) + s * s * (1 - v2);
    const range = cubic(b, v1, v2) - cubic(a, v1, v2);
    if (range < 1e-12) return [0, 1];
    const unit = (v: number) => Math.max(0, Math.min(1, v));
    return [
      unit((slope(a) * (b - a)) / range),
      unit(1 - (slope(b) * (b - a)) / range),
    ];
  };
  const [u, v] = controls(x1, x2),
    [r, s] = controls(y1, y2);
  return [u, r, v, s];
}
export function clippedFrames(frames: Frame[], p: Playback): Frame[] {
  const { first, last } = trackWindow(p);
  if (first === 0 && last === 100) return frames;
  const positions = [
    first,
    ...frames.map((f) => f.at).filter((t) => t > first && t < last),
    last,
  ];
  // Crossed handles can otherwise yield an out-of-range control point
  // when a cut straddles the middle of the curve. Both halves have ordered
  // controls, so each can be cropped exactly. These keys are runtime-only.
  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i],
      b = frames[i + 1],
      e = a.easing;
    if (
      !Array.isArray(e) ||
      (e[0] <= e[2] && e[1] <= e[3]) ||
      (a.at >= first && b.at <= last)
    )
      continue;
    const mid = a.at + (b.at - a.at) * cubic(0.5, e[0], e[2]);
    if (mid > first && mid < last) positions.push(mid);
  }
  positions.sort((a, b) => a - b);
  return positions.map((t, i) => {
    const f = interpolate(frames, t);
    const right = frames.findIndex((k) => k.at > t);
    let easing: Easing | undefined;
    if (i < positions.length - 1 && right > 0) {
      const a = frames[right - 1],
        span = frames[right].at - a.at;
      easing = croppedEase(
        a.easing,
        (t - a.at) / span,
        (positions[i + 1] - a.at) / span,
      );
    }
    return { ...f, at: 100 * ((t - first) / (last - first)), easing };
  });
}
// Each breakpoint is a complete override. Empty overrides explicitly return to flow.
export function constraintRules(
  nodes: (SceneSettings & { id: string })[],
  editorWidth?: number,
) {
  return nodes
    .map((n) => {
      if (!n.constraints && !n.scene) return '';
      if (!/^[a-zA-Z0-9_-]{1,120}$/.test(n.id)) return '';
      const sel =
        '.page-css-root [data-layer-id="' +
        n.id +
        '"][data-layer-id][data-layer-id]';
      return screens
        .map((s, i) => {
          if (editorWidth && s !== screenAt(editorWidth)) return '';
          const b = n.constraints && applicable(n.constraints, s);
          let styles = '';
          if (b) {
            const abs = ['left', 'right', 'top', 'bottom'].some((k) => k in b);
            const props: Record<string, string> = {};
            if (abs)
              Object.assign(props, {
                position: 'absolute',
                left: 'auto',
                right: 'auto',
                top: 'auto',
                bottom: 'auto',
              });
            for (const k of [
              'left',
              'right',
              'top',
              'bottom',
              'width',
            ] as const)
              if (b[k] !== undefined) props[k] = b[k] + '%';
            if (b.left !== undefined && b.right !== undefined)
              props.width = 'auto';
            if (b.height !== undefined) props.height = b.height + 'px';
            if (b.top !== undefined && b.bottom !== undefined)
              props.height = 'auto';
            if (b.ratio) {
              props['aspect-ratio'] = String(b.ratio);
              if (!props.height) props.height = 'auto';
            }
            if (props.height) props['min-height'] = '0';
            if (b.minWidth) props['min-width'] = b.minWidth + 'px';
            if (b.maxWidth) props['max-width'] = b.maxWidth + 'px';
            if (b.hidden) props.display = 'none';
            styles +=
              sel +
              '{' +
              Object.entries(props)
                .map(([k, v]) => k + ':' + v + '!important')
                .join(';') +
              '}';
          }
          if (n.scene?.pin) {
            const d =
              s === 'mobile'
                ? (n.scene.mobileDistance ?? n.scene.distance)
                : n.scene.distance;
            styles +=
              '@media(prefers-reduced-motion:no-preference){' +
              sel +
              '{min-height:' +
              (100 + d) +
              'svh!important}' +
              sel +
              '>.canvas-children{position:sticky!important;top:0!important;min-height:100svh}}';
          }
          if (editorWidth) return styles;
          return styles
            ? '@media ' +
                [
                  '(width > 1000px)',
                  '(760px < width <= 1000px)',
                  '(width <= 760px)',
                ][i] +
                '{' +
                styles +
                '}'
            : '';
        })
        .join('');
    })
    .join('');
}
