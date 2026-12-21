import { alignmentGuides } from './alignment';
import type { Dispatch, PointerEvent, RefObject } from 'react';
import {
  nodeLocked,
  type CanvasLayout,
  type CanvasNode,
} from '../document/schema';
import { freePlacement, patchNodes, snapSpan } from '../document/operations';
import type { HistoryAction } from '../document/history';

export function canvasGestures({
  disabled,
  currentRef,
  viewport,
  zoom,
  dispatch,
  selectLayer,
}: {
  disabled: boolean;
  currentRef: RefObject<CanvasLayout>;
  viewport: number;
  zoom: number;
  dispatch: Dispatch<HistoryAction>;
  selectLayer: (id: string) => void;
}) {
  const spanKey =
    viewport <= 760 ? 'mobileSpan' : viewport <= 1000 ? 'tabletSpan' : 'span';
  const effectiveSpan = (n: CanvasNode) =>
    spanKey === 'mobileSpan'
      ? (n.mobileSpan ?? 12)
      : spanKey === 'tabletSpan'
        ? (n.tabletSpan ?? n.span)
        : n.span;
  function freeGesture(
    event: PointerEvent<HTMLElement>,
    id: string,
    resizing: boolean,
  ) {
    if (disabled || nodeLocked(currentRef.current, id)) return;
    const item = currentRef.current.nodes.find((n) => n.id === id)!;
    const region =
      event.currentTarget.closest('[data-layer-id]')?.parentElement;
    if (
      !region ||
      (!item.positioned && !region.classList.contains('canvas-children-free'))
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    selectLayer(id);
    const element = event.currentTarget,
      pointer = event.pointerId,
      startX = event.clientX,
      startY = event.clientY,
      width = region.getBoundingClientRect().width;
    const rect = element.closest('[data-layer-id]')!.getBoundingClientRect();
    const guides = resizing
      ? undefined
      : alignmentGuides(
          element.closest('[data-layer-id]')!,
          Array.from(region.children),
          region,
        );
    const group = 'free-' + event.timeStamp;
    element.setPointerCapture(pointer);
    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointer) return;
      const x = e.clientX - startX,
        y = e.clientY - startY;
      const snapped = guides?.snap(x, y, e.altKey) ?? { x, y };
      const dx = (snapped.x / width) * 100,
        dy = snapped.y / zoom;
      const axis = element.dataset.resizeAxis;
      const changes = freePlacement(
        item,
        resizing && axis === 'height' ? 0 : dx,
        resizing && axis === 'width' ? 0 : dy,
        resizing,
      );
      if (resizing && item.kind === 'image' && rect.width && rect.height) {
        const rx = snapped.x / rect.width,
          ry = snapped.y / rect.height;
        const delta =
          axis === 'height'
            ? ry
            : axis === 'width' || Math.abs(rx) >= Math.abs(ry)
              ? rx
              : ry;
        const w = item.freeWidth ?? 40,
          h = item.freeHeight ?? rect.height / zoom;
        const min = Math.max(5 / w, 20 / h);
        const max = Math.min((100 - (item.x ?? 5)) / w, 2000 / h);
        const factor = Math.min(max, Math.max(min, 1 + delta));
        changes.freeWidth = w * factor;
        changes.freeHeight = h * factor;
      }
      dispatch({
        type: 'edit',
        value: patchNodes(currentRef.current, [id], changes),
        group,
      });
    };
    const end = () => {
      guides?.clear();
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', end);
      element.removeEventListener('pointercancel', end);
      element.removeEventListener('lostpointercapture', end);
      dispatch({ type: 'end' });
    };
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', end);
    element.addEventListener('pointercancel', end);
    element.addEventListener('lostpointercapture', end);
  }
  function resize(event: PointerEvent<HTMLButtonElement>, id: string) {
    if (disabled || nodeLocked(currentRef.current, id)) return;
    const resizing = currentRef.current.nodes.find((n) => n.id === id);
    if (
      resizing?.positioned ||
      (viewport > 760 &&
        resizing?.parentId &&
        currentRef.current.nodes.find((n) => n.id === resizing.parentId)
          ?.layoutMode === 'free')
    ) {
      freeGesture(event, id, true);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    selectLayer(id);
    const element = event.currentTarget,
      start = event.clientX,
      startY = event.clientY,
      n = currentRef.current.nodes.find((n) => n.id === id)!;
    const startHeight =
      element.closest('[data-layer-id]')!.getBoundingClientRect().height / zoom;
    const region = element.closest('[data-layer-id]')!.parentElement!;
    const css = getComputedStyle(region);
    const width =
      region.getBoundingClientRect().width / zoom -
      (parseFloat(css.paddingLeft) || 0) -
      (parseFloat(css.paddingRight) || 0);
    const group = 'resize-' + event.timeStamp;
    const pointer = event.pointerId;
    const axis = element.dataset.resizeAxis || 'both';
    element.setPointerCapture(pointer);
    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointer) return;
      if (n.kind === 'image') {
        // Flow objects snap to columns. Compute height from that same snapped width.
        const gap = parseFloat(css.columnGap) || 0;
        const unit = (width + gap) / 12;
        const dx = (e.clientX - start) / zoom,
          dy = (e.clientY - startY) / zoom;
        const old = effectiveSpan(n);
        const base = unit * old - gap;
        const scaled = (dy * base) / Math.max(1, startHeight);
        const span = snapSpan(
          old,
          axis === 'height' ||
            (axis === 'both' && Math.abs(scaled) > Math.abs(dx))
            ? scaled
            : dx,
          width,
          gap,
        );
        const minHeight = Math.max(
          20,
          Math.min(
            2000,
            Math.round((startHeight * (unit * span - gap)) / Math.max(1, base)),
          ),
        );
        dispatch({
          type: 'edit',
          group,
          value: patchNodes(currentRef.current, [id], {
            [spanKey]: span,
            minHeight,
          }),
        });
        return;
      }
      dispatch({
        type: 'edit',
        group,
        value: patchNodes(currentRef.current, [id], {
          ...(axis !== 'width'
            ? {
                minHeight: Math.max(
                  20,
                  Math.min(
                    2000,
                    Math.round(startHeight + (e.clientY - startY) / zoom),
                  ),
                ),
              }
            : {}),
          ...(axis !== 'height'
            ? {
                [spanKey]: snapSpan(
                  effectiveSpan(n),
                  (e.clientX - start) / zoom,
                  width,
                  parseFloat(css.columnGap) || 0,
                ),
              }
            : {}),
        }),
      });
    };
    const end = () => {
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', end);
      element.removeEventListener('pointercancel', end);
      element.removeEventListener('lostpointercapture', end);
      dispatch({ type: 'end' });
    };
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', end);
    element.addEventListener('pointercancel', end);
    element.addEventListener('lostpointercapture', end);
  }
  return { freeGesture, resize, spanKey, effectiveSpan } as const;
}
