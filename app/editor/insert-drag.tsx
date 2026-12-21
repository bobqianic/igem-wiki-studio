import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { nodeLocked, type BlockKind } from '../canvas-schema';
import type { InsertDestination } from '../document/operations';
import type { StudioController } from './use-studio-controller';

type Rect = { left: number; top: number; width: number; height: number };
export type Preview = {
  label: string;
  thumbnail?: string;
  replace?: boolean;
  cursor: { x: number; y: number };
  target?: {
    frame: Rect;
    box: Rect;
    name: string;
    destination: InsertDestination;
  };
};
const sizes: Partial<Record<BlockKind, [number, number]>> = {
  text: [260, 64],
  button: [168, 62],
  image: [260, 176],
  shape: [150, 110],
  section: [420, 280],
  accordion: [340, 166],
  equation: [230, 88],
  audio: [300, 86],
  pdf: [420, 400],
  html: [400, 320],
  references: [320, 150],
  model: [400, 440],
};
function clip(r: Rect, view: Rect): Rect {
  const left = Math.max(r.left, view.left),
    top = Math.max(r.top, view.top);
  return {
    left,
    top,
    width: Math.max(
      0,
      Math.min(r.left + r.width, view.left + view.width) - left,
    ),
    height: Math.max(
      0,
      Math.min(r.top + r.height, view.top + view.height) - top,
    ),
  };
}
function covers(r: Rect, x: number, y: number) {
  return (
    x >= r.left && x < r.left + r.width && y >= r.top && y < r.top + r.height
  );
}

// Hit-test in the active document. Edit uses a same-origin preview frame,
// whereas the legacy view transforms a full-sized artboard in this document.
export function canvasSurface(
  controller: StudioController,
  x: number,
  y: number,
) {
  const art = controller.stage.artboard.current,
    stage = controller.stage.stageRef.current;
  const page = art?.querySelector<HTMLElement>('.page-canvas');
  if (page && stage && art) {
    const view = stage.getBoundingClientRect();
    if (!covers(view, x, y)) return;
    const board = art.getBoundingClientRect();
    if (x < board.left || x > board.right || y < board.top) return;
    const el =
      document.elementsFromPoint(x, y).find((node) => art.contains(node)) ??
      (y >= board.bottom ? page : null);
    return {
      page,
      view,
      el,
      scroller: stage,
      offsetX: 0,
      offsetY: 0,
      scale: controller.stage.zoom,
    };
  }
  const iframe = document.querySelector<HTMLIFrameElement>(
    '.nb-studio .nb-frame > iframe',
  );
  const doc = iframe?.contentDocument,
    root = doc?.querySelector<HTMLElement>('.page-canvas');
  if (!doc || !iframe || !root) return;
  const view = iframe.getBoundingClientRect();
  if (!covers(view, x, y)) return;
  const px = x - view.left,
    py = y - view.top;
  if (
    px >= doc.documentElement.clientWidth ||
    py >= doc.documentElement.clientHeight
  )
    return;
  return {
    page: root,
    view,
    el: doc.elementFromPoint(px, py),
    scroller: doc.scrollingElement,
    offsetX: view.left,
    offsetY: view.top,
    scale: 1,
  };
}

function destination(
  controller: StudioController,
  kind: BlockKind,
  x: number,
  y: number,
  canvas: NonNullable<ReturnType<typeof canvasSurface>>,
): Preview['target'] {
  const { current, builtins, disabled } = controller.document;
  const { page, view, el, scale, offsetX, offsetY } = canvas;
  if (
    disabled ||
    !el ||
    el.closest(
      '.canvas-hidden,.studio-locked,[data-site-header],[data-page-index-host],.wiki-page-index,.wiki-sidebar,.notebook-section-nav,[data-page-index-sidebar],[data-canvas-omit]',
    )
  )
    return;
  let element = page,
    layerId: string | undefined,
    itemId: string | undefined,
    name = 'Page';
  const closest = el.closest<HTMLElement>('[data-layer-id]');
  if (closest && !page.contains(closest)) return;
  if (closest && nodeLocked(current, closest.dataset.layerId!)) return;
  for (
    let layer = closest;
    layer;
    layer = layer.parentElement?.closest<HTMLElement>('[data-layer-id]') ?? null
  ) {
    const node = current.nodes.find((n) => n.id === layer!.dataset.layerId);
    if (!node || node.deleted || node.hidden) return;
    const builtin = builtins.find((b) => b.id === node.id);
    if (
      builtin?.region === 'header' ||
      builtin?.region === 'footer' ||
      builtin?.sponsorGrid ||
      node.id.startsWith('luca-footer-')
    )
      return;
    if (node.kind === 'accordion') {
      const item = el.closest<HTMLElement>(
        '.accordion-item[open][data-item-id]',
      );
      const body = item?.querySelector<HTMLElement>(':scope > .accordion-body');
      if (
        !item ||
        !body ||
        !body.contains(el) ||
        item.closest('[data-layer-id]') !== layer
      )
        return;
      itemId = item.dataset.itemId;
      element = body;
      name = node.items?.find((i) => i.id === itemId)?.title || 'Subsection';
    } else if (['section', 'template', 'text'].includes(node.kind)) {
      element = layer;
      name = node.name || node.title || builtin?.label || 'Section';
    } else continue;
    layerId = node.id;
    break;
  }
  // A page object may have at most five ancestors.
  if (layerId) {
    let depth = 0;
    for (let id: string | undefined = layerId; id;) {
      if (++depth > 5) return;
      id = current.nodes.find((n) => n.id === id)?.parentId;
    }
  }
  if (!layerId) {
    // A custom page can require all body content to be nested in its content column.
    if (current.nodes.some((n) => n.id === 'custom-content')) return;
    if (
      !page.contains(el) &&
      !el.contains(page) &&
      !el.closest('.template-empty-canvas') &&
      el !== page.ownerDocument.body &&
      el !== page.ownerDocument.documentElement &&
      page.querySelector('[data-layer-id]')
    )
      return;
  }
  const rect = element.getBoundingClientRect();
  const width = element.clientWidth * scale;
  const frame = {
    left: rect.left + offsetX + element.clientLeft * scale,
    top: rect.top + offsetY + element.clientTop * scale,
    width,
    // Empty pages have no intrinsic height yet. The first drop establishes it.
    height:
      element === page
        ? Math.max(
            element.clientHeight * scale,
            view.top + view.height - rect.top - offsetY,
          )
        : element.clientHeight * scale,
  };
  if (!width || !covers(frame, x, y)) return;
  const [defaultW, h] = sizes[kind] || [360, 220];
  const w = Math.min(width, Math.max(defaultW * scale, width * 0.05));
  const left = Math.max(0, Math.min(width - w, x - frame.left - w / 2));
  const top = Math.max(0, Math.round((y - frame.top) / scale - h / 2));
  const box = {
    left: frame.left + left,
    top: frame.top + top * scale,
    width: w,
    height: h * scale,
  };
  return {
    frame: clip(frame, view),
    box: clip(box, view),
    name,
    destination: {
      layerId,
      itemId,
      box: {
        x: Number(((left / width) * 100).toFixed(2)),
        y: top,
        freeWidth: Math.max(
          5,
          Math.min(100, Number(((w / width) * 100).toFixed(2))),
        ),
        freeHeight: h,
      },
    },
  };
}

// Menu drags, OS file drops and image pastes all use the same coordinate space.
export function insertTarget(
  c: StudioController,
  kind: BlockKind,
  cursor: Preview['cursor'],
  onScroll?: () => void,
): Preview['target'] {
  const { x, y } = cursor;
  const area = canvasSurface(c, x, y);
  const target = area && destination(c, kind, x, y, area);
  if (onScroll && area?.scroller) {
    const { view, scroller } = area;
    const delta = (n: number, low: number, high: number) =>
      n < low + 36 ? -10 : n > high - 36 ? 10 : 0;
    const dx = delta(x, view.left, view.left + view.width),
      dy = delta(y, view.top, view.top + view.height);
    const left = scroller.scrollLeft,
      top = scroller.scrollTop;
    if (dx || dy) scroller.scrollBy({ left: dx, top: dy, behavior: 'instant' });
    if (left !== scroller.scrollLeft || top !== scroller.scrollTop) onScroll();
  }
  return target;
}

// An asset picker can yield its modal while dragging and recover on cancel.
type PickerDrag = {
  thumbnail?: string;
  revealCanvas: () => void;
  finish: (destination?: InsertDestination) => void;
};

export function useInsertDrag(
  controller: StudioController,
  onClose: () => void,
  onDrop: (kind: BlockKind, target: InsertDestination) => void,
) {
  const [preview, setPreview] = useState<Preview>();
  const latest = useRef({ controller, onClose, onDrop });
  useLayoutEffect(() => {
    latest.current = { controller, onClose, onDrop };
  });
  const cancel = useRef<() => void>(undefined);
  const suppress = useRef(false);
  useEffect(() => () => cancel.current?.(), []);
  function start(
    event: ReactPointerEvent<HTMLButtonElement>,
    kind: BlockKind,
    label: string,
    picker?: PickerDrag,
  ) {
    if (event.button !== 0 || !event.isPrimary || cancel.current) return;
    suppress.current = false;
    const button = event.currentTarget,
      pointer = event.pointerId;
    const origin = { x: event.clientX, y: event.clientY };
    let cursor = origin,
      active = false,
      raf = 0;
    let placed: InsertDestination | undefined;
    const abort = new AbortController();
    const options = { capture: true, signal: abort.signal };
    const paint = (scroll = true) => {
      const target = insertTarget(
        latest.current.controller,
        kind,
        cursor,
        scroll
          ? () => {
              raf = requestAnimationFrame(() => paint());
            }
          : undefined,
      );
      setPreview({ cursor, label, target, thumbnail: picker?.thumbnail });
      return target;
    };
    const stop = () => {
      if (abort.signal.aborted) return;
      abort.abort();
      cancelAnimationFrame(raf);
      if (button.hasPointerCapture(pointer))
        button.releasePointerCapture(pointer);
      cancel.current = undefined;
      if (active) {
        setPreview(undefined);
        if (picker) picker.finish(placed);
        else latest.current.onClose();
      }
    };
    cancel.current = stop;
    button.setPointerCapture(pointer);
    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== pointer) return;
        cursor = { x: e.clientX, y: e.clientY };
        if (!active && Math.hypot(cursor.x - origin.x, cursor.y - origin.y) < 5)
          return;
        if (!active) picker?.revealCanvas();
        active = true;
        suppress.current = true;
        e.preventDefault();
        cancelAnimationFrame(raf);
        paint();
      },
      options,
    );
    window.addEventListener(
      'pointerup',
      (e) => {
        if (e.pointerId !== pointer) return;
        if (!active) {
          stop();
          return;
        }
        e.preventDefault();
        cursor = { x: e.clientX, y: e.clientY };
        const hit = paint(false);
        placed = hit?.destination;
        stop();
        if (!picker && hit) latest.current.onDrop(kind, hit.destination);
      },
      options,
    );
    window.addEventListener(
      'pointercancel',
      (e) => {
        if (e.pointerId === pointer) stop();
      },
      options,
    );
    button.addEventListener('lostpointercapture', stop, options);
    window.addEventListener('blur', stop, { signal: abort.signal });
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape' && active) {
          e.preventDefault();
          e.stopPropagation();
          stop();
        }
      },
      options,
    );
  }
  return { start, suppress, overlay: insertPreview(preview) };
}

export function insertPreview(preview?: Preview) {
  const hit = preview?.target;
  return (
    preview &&
    createPortal(
      <div
        className="studio-insert-drag"
        aria-hidden="true"
        data-valid={!!hit}
        data-replace={preview.replace || undefined}
      >
        {hit && (
          <>
            <div className="studio-insert-parent" style={hit.frame}>
              <span>{hit.name}</span>
            </div>
            <div className="studio-insert-box" style={hit.box} />
          </>
        )}
        <div
          className="studio-insert-ghost"
          style={{
            left: Math.max(
              4,
              Math.min(innerWidth - 160, preview.cursor.x + 15),
            ),
            top: Math.max(4, Math.min(innerHeight - 40, preview.cursor.y + 15)),
          }}
        >
          {preview.thumbnail && <img src={preview.thumbnail} alt="" />}
          <span>{hit && !preview.replace ? '+ ' : ''}{preview.label}</span>
        </div>
      </div>,
      document.body,
    )
  );
}
