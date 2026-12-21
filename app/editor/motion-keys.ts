import type { Frame, interpolate } from '../document/scenes';

export type Pose = ReturnType<typeof interpolate>;
export type Point = { x: number; y: number };
export type Axis = {
  origin: Point;
  u: Point;
  v: Point;
  width: number;
  height: number;
};
export const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));
export const round = (v: number) => Math.round(v * 10000) / 10000;
export const plus = (p: Point, q: Point) => ({ x: p.x + q.x, y: p.y + q.y });
export const minus = (p: Point, q: Point) => ({ x: p.x - q.x, y: p.y - q.y });
export const times = (a: Point, n: number) => ({ x: a.x * n, y: a.y * n });
export const lengthOf = (p: Point) => Math.hypot(p.x, p.y);
export const angleOf = (p: Point) => (Math.atan2(p.y, p.x) * 180) / Math.PI;
export const determinant = (a: Axis) => a.u.x * a.v.y - a.u.y * a.v.x;

// u and v are the screen-space vectors of a one-unit (100%) translation
// before the track is applied. They include flips, parent rotation and zoom.
export function local(a: Axis, d: Point) {
  const det = determinant(a);
  return {
    x: (d.x * a.v.y - d.y * a.v.x) / det,
    y: (a.u.x * d.y - a.u.y * d.x) / det,
  };
}
export function translate(a: Axis, start: Pose, delta: Point) {
  const d = local(a, delta);
  return {
    ...start,
    x: clamp(round(start.x + 100 * d.x), -2000, 2000),
    y: clamp(round(start.y + 100 * d.y), -2000, 2000),
  };
}
export function shape(a: Axis, pose: Pose, center: Point) {
  const rad = (pose.rotate * Math.PI) / 180,
    cos = Math.cos(rad) * pose.scale,
    sin = Math.sin(rad) * pose.scale;
  const u = plus(times(a.u, cos), times(a.v, (sin * a.width) / a.height));
  const v = minus(times(a.v, cos), times(a.u, (sin * a.height) / a.width));
  const corner = (x: number, y: number) =>
    plus(center, plus(times(u, x / 2), times(v, y / 2)));
  return {
    center,
    points: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)],
    u,
    v,
  };
}
export function resize(
  a: Axis,
  start: Pose,
  diagonal: Point,
  delta: Point,
  centered: boolean,
) {
  const dist = diagonal.x ** 2 + diagonal.y ** 2;
  if (dist < 0.0001) return start;
  const ratio =
    1 +
    ((centered ? 2 : 1) * (delta.x * diagonal.x + delta.y * diagonal.y)) / dist;
  const scale = clamp(round(start.scale * ratio), 0.01, 20);
  const shift = times(diagonal, centered ? 0 : (scale / start.scale - 1) / 2);
  return { ...translate(a, start, shift), scale };
}
export function angleDelta(last: number, now: number) {
  return ((now - last + 540) % 360) - 180;
}

// Replace a key in place so its non-spatial fields survive. For a new
// key sample channels already in use, without forcing opacity on a layer.
export function writePose(
  frames: Frame[] | undefined,
  at: number,
  pose: Pose,
  fields: ('x' | 'y' | 'scale' | 'rotate')[],
  end = 100,
  start = 0,
) {
  const old = frames?.find((f) => f.at === at);
  if (!old && (frames?.length || 0) >= 80)
    throw Error('This timeline has 80 keyframes. Move or remove one first.');
  const next: Frame = old ? { ...old } : { at };
  for (const field of ['x', 'y', 'scale', 'rotate'] as const) {
    if (
      fields.includes(field) ||
      (!old && pose[field] !== (field === 'scale' ? 1 : 0))
    )
      next[field] = round(pose[field]);
  }
  if (!old) {
    const previous = frames?.filter((f) => f.at < at).at(-1);
    if (previous?.easing) next.easing = previous.easing;
    if (frames?.some((f) => f.opacity !== undefined))
      next.opacity = pose.opacity;
    if (pose.z !== undefined) next.z = pose.z;
  }
  const other = frames?.filter((f) => f.at !== at) ?? [
    { at: at === start ? end : start },
  ];
  return [...other, next].sort((a, b) => a.at - b.at);
}
