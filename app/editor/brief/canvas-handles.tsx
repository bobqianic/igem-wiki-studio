import {
  useImperativeHandle,
  useState,
  type RefObject,
  type ComponentProps,
} from 'react';
import { Bounds, frameGuides, type Subject } from './box-edit';
import { RotationHandle } from './rotation-handle';
import { memberFrame, selectionFrame, type Frame } from './transform-math';
import { objectName } from './canvas-parents';
import type { Hit, QuickTools } from './canvas-selection';

type Gesture = { live?: DOMRect; destination?: Hit; turning?: Frame };
export type PaintGesture = (next?: Gesture) => void;

// Keep pointer frames local to the handles. The formatting toolbar, font
// picker, inspector and group controls only need the start and end states.
export function CanvasHandles({
  renderer,
  paint,
  selected,
  boxes,
  tools,
  view,
  avoid,
  rest,
  start,
  commit,
}: {
  renderer: RefObject<PaintGesture | null>;
  paint: PaintGesture;
  selected: Hit[];
  boxes: Subject[];
  tools: QuickTools;
  view: DOMRect;
  avoid: DOMRect;
  rest: Frame;
  start: ComponentProps<typeof Bounds>['start'];
  commit: ComponentProps<typeof RotationHandle>['commit'];
}) {
  const [gesture, draw] = useState<Gesture>();
  useImperativeHandle(renderer, () => draw, []);
  const { live, turning, destination } = gesture || {};
  const multi = selected.length > 1;
  const drop = destination?.box.getBoundingClientRect();
  const pose =
    turning ||
    (!live
      ? rest
      : !multi && !boxes[0].base.rotation
        ? { rect: live, angle: 0 }
        : selectionFrame(boxes));
  return (
    <>
      {live && destination && drop && (
        <div
          className="canvas-drop-target"
          style={{
            left: drop.left,
            top: drop.top,
            width: drop.width,
            height: drop.height,
          }}
        >
          <span
            role="status"
            style={{
              left: Math.max(4, 8 - drop.left),
              top: drop.top > 34 ? -30 : Math.max(4, 8 - drop.top),
            }}
          >
            Move into {objectName(destination, tools)}
          </span>
        </div>
      )}
      {live &&
        !destination &&
        frameGuides(boxes).map((r, i) => (
          <div
            key={'frame-' + i}
            className="frame-guide"
            style={{
              left: 0,
              top: 0,
              translate: r.left + 'px ' + r.top + 'px',
              width: r.width,
              height: r.height,
            }}
          />
        ))}
      {multi &&
        !turning &&
        selected.map((item, i) => {
          const local = memberFrame(boxes[i]);
          const r = local.rect;
          return (
            <div
              key={(item.instance || '') + '/' + item.key}
              className="multi-outline"
              style={{
                rotate: local.angle + 'deg',
                left: 0,
                top: 0,
                translate: r.left + 'px ' + r.top + 'px',
                width: r.width,
                height: r.height,
              }}
            />
          );
        })}
      {!live && (
        <RotationHandle
          objects={boxes}
          frame={pose}
          view={view}
          avoid={avoid}
          update={(turning) => paint(turning ? { turning } : undefined)}
          commit={commit}
        />
      )}
      <Bounds
        rect={pose.rect}
        angle={pose.angle}
        active={!!live}
        start={start}
      />
    </>
  );
}
