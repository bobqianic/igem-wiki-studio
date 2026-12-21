import type { BoxGeometry } from '../../document/template-design';
import type { Subject } from './box-edit';

export type Point = { x: number; y: number };
export type Frame = { rect: DOMRect; angle: number };
export type Flip = 'flipX' | 'flipY';
export const degrees = (a: number) =>
  Math.round(((((a % 360) + 540) % 360) - 180) * 10) / 10;
export function rotateVector({ x, y }: Point, angle: number) {
  const a = (angle * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return { x: x * c - y * s, y: x * s + y * c };
}
export const center = (r: DOMRect) => ({
  x: r.x + r.width / 2,
  y: r.y + r.height / 2,
});
const relative = (p: Point, c: Point) => ({ x: p.x - c.x, y: p.y - c.y });
export function localRect(
  box: HTMLElement,
  angle: number,
  scale = 1,
  transformed = false,
) {
  const r = box.getBoundingClientRect();
  // The DOM reports the bounding rectangle of the rotated corners. Use
  // the actual border box about the same center for editing dimensions.
  if ((!angle && !transformed) || !box.offsetWidth || !box.offsetHeight)
    return r;
  const width = box.offsetWidth * scale,
    height = box.offsetHeight * scale;
  return new DOMRect(
    r.x + (r.width - width) / 2,
    r.y + (r.height - height) / 2,
    width,
    height,
  );
}
export function memberFrame({ box, base }: Subject, scale = 1): Frame {
  const angle = base.rotation || 0;
  return { rect: localRect(box, angle, scale), angle };
}
// Project every member into the axes of the group before taking the union.
// This retains the same pivot even for asymmetric arrangements.
export function selectionFrame(objects: Subject[], scale = 1): Frame {
  if (objects.length === 1) return memberFrame(objects[0], scale);
  const angle = objects.every(
    (s) => s.base.groupRotation === objects[0].base.groupRotation,
  )
    ? objects[0].base.groupRotation || 0
    : 0;
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  for (const obj of objects) {
    const { rect, angle: turn } = memberFrame(obj, scale);
    const c = rotateVector(center(rect), -angle);
    const a = ((turn - angle) * Math.PI) / 180;
    const w =
      (Math.abs(Math.cos(a)) * rect.width +
        Math.abs(Math.sin(a)) * rect.height) /
      2;
    const h =
      (Math.abs(Math.sin(a)) * rect.width +
        Math.abs(Math.cos(a)) * rect.height) /
      2;
    left = Math.min(left, c.x - w);
    right = Math.max(right, c.x + w);
    top = Math.min(top, c.y - h);
    bottom = Math.max(bottom, c.y + h);
  }
  const pivot = rotateVector(
    { x: (left + right) / 2, y: (top + bottom) / 2 },
    angle,
  );
  return {
    rect: new DOMRect(
      pivot.x - (right - left) / 2,
      pivot.y - (bottom - top) / 2,
      right - left,
      bottom - top,
    ),
    angle,
  };
}
export const offset = (n: number) =>
  Math.max(-4000, Math.min(4000, Math.round(n)));
export function poseSnapshot(objects: Subject[], scale = 1) {
  const frame = selectionFrame(objects, scale);
  const pivot = center(frame.rect);
  const positions = objects.map(({ box }) =>
    relative(center(box.getBoundingClientRect()), pivot),
  );
  function changes(delta: number, flip?: Flip): BoxGeometry[] {
    return objects.map(({ base }, i) => {
      const patch: BoxGeometry = {};
      const angle = base.rotation || 0;
      let next = rotateVector(positions[i], delta);
      if (flip) {
        patch[flip] = !base[flip];
        const local = rotateVector(positions[i], -frame.angle);
        if (flip === 'flipX') local.x *= -1;
        else local.y *= -1;
        next = rotateVector(local, frame.angle);
        if (objects.length > 1)
          patch.rotation = degrees(2 * frame.angle - angle);
      } else {
        patch.rotation = degrees(angle + delta);
        if (objects.length > 1)
          patch.groupRotation = degrees(frame.angle + delta);
      }
      if (objects.length > 1) {
        const diff = relative(next, positions[i]);
        patch.offsetX = offset((base.offsetX || 0) + diff.x / scale);
        patch.offsetY = offset((base.offsetY || 0) + diff.y / scale);
      }
      return patch;
    });
  }
  return { frame, changes };
}
