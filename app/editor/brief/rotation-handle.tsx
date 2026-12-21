import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { RotateCw, FlipHorizontal2, FlipVertical2 } from 'lucide-react';
import { previewBoxes, type Subject } from './box-edit';
import { pointerFrames } from './selection-tracker';
import {
  center,
  degrees,
  poseSnapshot,
  rotateVector,
  type Frame,
  type Flip,
} from './transform-math';
import type { BoxGeometry } from '../../document/template-design';

export function FlipButtons({
  objects,
  commit,
  scale = 1,
}: {
  objects: Subject[];
  commit: (changes: BoxGeometry[]) => void;
  scale?: number;
}) {
  function flip(axis: Flip) {
    commit(poseSnapshot(objects, scale).changes(0, axis));
  }
  return (
    <>
      {(
        [
          ['flipX', 'Flip horizontally', FlipHorizontal2],
          ['flipY', 'Flip vertically', FlipVertical2],
        ] as const
      ).map(([axis, label, Icon]) => (
        <button
          type="button"
          key={axis}
          aria-label={label}
          title={label}
          className="flip-button"
          aria-pressed={objects.every((o) => o.base[axis] === true)}
          onClick={() => flip(axis)}
        >
          <Icon size={16} />
        </button>
      ))}
    </>
  );
}

import {showGesture,endGesture} from '../../live-motion';
export function RotationHandle({
  objects,
  frame,
  update,
  commit,
  view,
  avoid,
  scale = 1,
  stage = false,
}: {
  objects: Subject[];
  frame: Frame;
  view: DOMRect;
  avoid?: DOMRect;
  scale?: number;
  stage?: boolean;
  update: (value?: Frame) => void;
  commit: (changes: BoxGeometry[]) => void;
}) {
  const cancel = useRef<() => void>(() => {});
  const [edge, setEdge] = useState<number>();
  const active = edge !== undefined;
  useEffect(() => () => cancel.current(), []);
  const { rect, angle } = frame;
  const pivot = center(rect);
  // Use another edge if the upper one is clipped by the canvas or viewport.
  const candidates = [
    { p: { x: 0, y: -rect.height / 2 - 35 }, axis: 0 },
    { p: { x: 0, y: rect.height / 2 + 35 }, axis: 180 },
    { p: { x: rect.width / 2 + 35, y: 0 }, axis: 90 },
    { p: { x: -rect.width / 2 - 35, y: 0 }, axis: -90 },
  ].map(({ p, axis }) => {
    const v = rotateVector(p, angle);
    return { x: pivot.x + v.x, y: pivot.y + v.y, axis: axis + angle };
  });
  const visible = candidates.filter(
    ({ x, y }) =>
      x >= view.left + 14 &&
      y >= view.top + 14 &&
      x <= view.right - 14 &&
      y <= view.bottom - 14,
  );
  // During a drag keep the handle on its original edge, even as the
  // toolbar disappears or the selection crosses a viewport boundary.
  const anchor =
    (active && candidates[edge]) ||
    visible.find(
      ({ x, y }) =>
        !avoid ||
        x < avoid.left - 14 ||
        x > avoid.right + 14 ||
        y < avoid.top - 14 ||
        y > avoid.bottom + 14,
    );
  // If every visible edge is under the formatting bar, dock the handle
  // in the larger free strip instead of covering a toolbar button.
  const below = avoid && view.bottom - avoid.bottom > avoid.top - view.top;
  const { x, y, axis } = anchor || {
    x: Math.min(view.right - 16, Math.max(view.left + 16, pivot.x)),
    y: below ? view.bottom - 16 : view.top + 16,
    axis: 0,
  };
  function turn(delta: number) {
    if (delta) commit(poseSnapshot(objects, scale).changes(delta));
  }
  function start(e: ReactPointerEvent<HTMLButtonElement>) {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    e.stopPropagation();
    cancel.current();
    const button = e.currentTarget,
      id = e.pointerId;
    const doc = objects[0].box.ownerDocument;
    const owner = doc.defaultView!;
    const offset = owner.frameElement?.getBoundingClientRect();
    const startX = e.clientX,
      startY = e.clientY;
    const polar = (x: number, y: number) =>
      (Math.atan2(
        y - pivot.y - (offset?.top || 0),
        x - pivot.x - (offset?.left || 0),
      ) *
        180) /
      Math.PI;
    const initial = polar(startX, startY);
    const snapshot = poseSnapshot(objects, scale);
    const preview = previewBoxes(objects, scale);
    let values: BoxGeometry[] | undefined;
    let done = false;
    const abort = new AbortController(),
      listeners = { signal: abort.signal, capture: true };
    const frames = pointerFrames(owner, paint);
    function track(ev: PointerEvent) {
      if (
        ev.pointerId !== id ||
        (!values &&
          !frames.pending &&
          Math.hypot(ev.clientX - startX, ev.clientY - startY) < 2)
      )
        return;
      ev.preventDefault();
      frames.queue(ev);
    }
    function paint(ev: PointerEvent) {
      if (objects.some((o) => !o.box.isConnected)) return finish(false);
      let target = angle + polar(ev.clientX, ev.clientY) - initial;
      if (ev.shiftKey) target = Math.round(target / 15) * 15;
      const delta = degrees(target - angle);
      values = snapshot.changes(delta);
      preview.draw(values);
      showGesture(objects,values);
      setEdge(anchor ? candidates.indexOf(anchor) : -1);
      update({ rect, angle: degrees(angle + delta) });
    }
    function finish(save: boolean) {
      if (done) return;
      done = true;
      frames.cancel();
      abort.abort();
      if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
      preview.clear();
      if (values) {
        endGesture(doc,save);
        setEdge(undefined);
        update();
        if (save) commit(values);
      }
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        finish(false);
      }
    };
    cancel.current = () => finish(false);
    button.setPointerCapture(id);
    window.addEventListener('pointermove', track, listeners);
    window.addEventListener(
      'pointerup',
      (ev) => {
        if (ev.pointerId === id) {
          if (
            values ||
            frames.pending ||
            Math.hypot(ev.clientX - startX, ev.clientY - startY) >= 2
          )
            paint(ev);
          finish(true);
        }
      },
      listeners,
    );
    window.addEventListener('pointercancel', cancel.current, listeners);
    button.addEventListener('lostpointercapture', cancel.current, listeners);
    window.addEventListener('blur', cancel.current, listeners);
    window.addEventListener('keydown', escape, listeners);
    if (owner !== window) owner.addEventListener('keydown', escape, listeners);
  }
  return (
    <button
      type="button"
      className={'canvas-rotation-handle' + (stage ? ' stage-rotation' : '')}
      aria-label="Rotate selection"
      title="Drag to rotate · Shift snaps to 15° · Double-click to reset"
      style={{ left: x, top: y }}
      data-active={active || undefined}
      onPointerDown={start}
      onDoubleClick={() => turn(-angle)}
      onKeyDown={(e) => {
        if (e.key === 'Home') {
          e.preventDefault();
          turn(-angle);
        }
        if (
          ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)
        ) {
          e.preventDefault();
          e.stopPropagation();
          turn(
            (e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 1) *
              (e.shiftKey ? 15 : 1),
          );
        }
      }}
    >
      {anchor && (
        <span className="rotation-stem" style={{ rotate: axis + 'deg' }} />
      )}
      <RotateCw size={15} />
      {active && (
        <span
          className="rotation-value"
          style={
            x > view.right - 82
              ? { right: 'calc(100% + 6px)', left: 'auto' }
              : undefined
          }
        >
          {angle}°
        </span>
      )}
    </button>
  );
}
