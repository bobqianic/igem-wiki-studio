import { beginGesture, Bounds } from './box-edit';
import { useLayoutEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { RotationPicker } from '../../rotation-picker';
import type { StudioController } from '../use-studio-controller';
import type { BoxGeometry } from '../../document/template-design';
import {
  applyBoxes,
  groupOwner,
  hit,
  includeGroups,
  subjects,
  type Hit,
  type QuickTools,
} from './canvas-selection';
import { FlipButtons, RotationHandle } from './rotation-handle';
import { poseSnapshot, selectionFrame, type Frame } from './transform-math';

// The zoomable artboard and the page iframe share the same design rules.
// Measure in screen pixels, then convert movement back to document units.
export function StageTransforms({
  controller,
  tools,
}: {
  controller: StudioController;
  tools: QuickTools;
}) {
  const { stageRef, artboard, zoom } = controller.stage;
  const { styleTargets, selected } = controller.selection;
  const [turning, turn] = useState<Frame>();
  const [resizing, resize] = useState<DOMRect>();
  const cancel = useRef<() => void>(() => {});
  useLayoutEffect(() => () => cancel.current(), []);
  const [state, setState] = useState<{
    items: Hit[];
    view: DOMRect;
    avoid?: DOMRect;
  }>();
  useLayoutEffect(() => {
    const board = artboard.current,
      stage = stageRef.current;
    if (!board || !stage) return;
    let id = 0;
    function measure() {
      id = 0;
      if (!board || !stage) return;
      const selectors = styleTargets.length
        ? styleTargets.map((t) => t.selector)
        : selected.map((id) => '[data-layer-id="' + CSS.escape(id) + '"]');
      const items: Hit[] = [];
      for (const selector of selectors) {
        const el = board.querySelector<HTMLElement>(selector);
        if (!el?.getClientRects().length) continue;
        const target = hit(el, tools, true);
        if (!target) continue;
        const item = groupOwner(target, tools);
        if (items.some((v) => v.box.contains(item.box))) continue;
        items.push(item);
      }
      const members = includeGroups(
        items.filter(
          (v) => !items.some((p) => p !== v && p.box.contains(v.box)),
        ),
        tools,
      ).filter((v) => board.contains(v.box));
      setState(
        members.length
          ? {
              items: members,
              view: stage.getBoundingClientRect(),
              avoid: document
                .querySelector('.studio-selection-dock')
                ?.getBoundingClientRect(),
            }
          : undefined,
      );
    }
    function schedule() {
      // Animated artwork can mutate on every frame. Do not keep cancelling
      // the pending measurement before the handles have a chance to render.
      if (!id) id = requestAnimationFrame(measure);
    }
    schedule();
    const size = new ResizeObserver(schedule);
    size.observe(board);
    size.observe(stage);
    const mutation = new MutationObserver(schedule);
    mutation.observe(board, { childList: true, subtree: true });
    stage.addEventListener('scroll', schedule);
    window.addEventListener('resize', schedule);
    return () => {
      size.disconnect();
      mutation.disconnect();
      stage.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(id);
    };
  }, [artboard, stageRef, zoom, tools, styleTargets, selected]);
  if (!state || state.items.some((v) => !v.box.isConnected)) return null;
  const { items, view, avoid } = state;
  const objects = subjects(items, tools);
  const frame = turning || selectionFrame(objects, zoom);
  const oriented = !!(
    turning ||
    frame.angle ||
    objects.length > 1 ||
    objects[0].base.flipX ||
    objects[0].base.flipY
  );
  const commit = (values: BoxGeometry[]) => applyBoxes(items, values, tools);
  const visible = items.some(({ box }) => {
    const r = box.getBoundingClientRect();
    return (
      r.top < view.bottom &&
      r.bottom > view.top &&
      r.left < view.right &&
      r.right > view.left
    );
  });
  return (
    <>
      <fieldset
        className="stage-flips"
        data-oriented={oriented || undefined}
        data-busy={!!(turning || resizing) || undefined}
        aria-label="Transform selection"
      >
        <RotationPicker
          disabled={false}
          value={frame.angle}
          onChange={(v) =>
            commit(poseSnapshot(objects, zoom).changes(v - frame.angle))
          }
          onEnd={() => {}}
        />
        <FlipButtons objects={objects} scale={zoom} commit={commit} />
      </fieldset>
      {oriented &&
        (visible || turning || resizing) &&
        createPortal(
          <div
            className="stage-oriented-bounds"
            style={{
              clipPath:
                'inset(' +
                view.top +
                'px ' +
                (window.innerWidth - view.right) +
                'px ' +
                (window.innerHeight - view.bottom) +
                'px ' +
                view.left +
                'px)',
            }}
          >
            <Bounds
              rect={frame.rect}
              angle={frame.angle}
              scale={zoom}
              active={!!resizing}
              start={(event, mode) => {
                cancel.current();
                const locked =
                  objects.length === 1 &&
                  !!objects[0].box.matches(
                    'img,[data-layer-kind=image],:has(>img)',
                  );
                cancel.current = beginGesture(
                  event,
                  mode,
                  objects,
                  locked,
                  resize,
                  commit,
                  () => {},
                  undefined,
                  zoom,
                );
              }}
            />
          </div>,
          document.body,
        )}
      {!resizing &&
        (visible || turning) &&
        createPortal(
          <RotationHandle
            stage
            frame={frame}
            objects={objects}
            view={view}
            avoid={avoid}
            scale={zoom}
            update={turn}
            commit={commit}
          />,
          document.body,
        )}
    </>
  );
}
