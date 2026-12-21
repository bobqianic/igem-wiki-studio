import { useRef, useLayoutEffect, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, RotateCcw, X } from 'lucide-react';
import type { ImageCrop } from '../document/image-frame';

const edges = {
  nw: 'top left',
  n: 'top',
  ne: 'top right',
  e: 'right',
  se: 'bottom right',
  s: 'bottom',
  sw: 'bottom left',
  w: 'left',
};
const full = { x: 0, y: 0, width: 1, height: 1 };
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
export function ImageCropEditor({
  image,
  initial,
  close,
  apply,
}: {
  image: HTMLImageElement;
  initial?: ImageCrop | null;
  close: () => void;
  apply: (crop: ImageCrop | null) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selection, select] = useState(initial || full);
  const [view, measure] = useState(() => ({
    width: innerWidth,
    height: innerHeight,
  }));
  const { width, height } = view;
  const anchor = image.getBoundingClientRect();
  const outer =
    image.ownerDocument.defaultView?.frameElement?.getBoundingClientRect();
  // Cropping is modal. Use the viewport if the inspector leaves too
  // little room in the canvas for both the crop area and its controls.
  const canvas = outer || image.closest('.studio-stage')?.getBoundingClientRect();
  const space = canvas && canvas.width >= 300 && canvas.height >= 340
    ? canvas
    : {
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      width,
      height,
    };
  const w = image.naturalWidth,
    h = image.naturalHeight;
  // Expand tiny images just for this editing session. Keep the original
  // source visible so previously cropped edges can always be restored.
  const fit = Math.min(
    Math.max(360, anchor.width) / w,
    Math.max(260, anchor.height) / h,
    Math.max(1, space.width - 38) / w,
    Math.max(1, space.height - 106) / h,
  );
  const W = w * fit,
    H = h * fit;
  const left = clamp(
    anchor.left + (outer?.left || 0) + (anchor.width - W) / 2,
    space.left + 18,
    space.right - W - 18,
  );
  const top = clamp(
    anchor.top + (outer?.top || 0) + (anchor.height - H) / 2,
    space.top + 78,
    space.bottom - H - 18,
  );
  useLayoutEffect(() => {
    const node = dialog.current!;
    // The crop is one undoable edit. Keep shortcuts local to the dialog
    // until it is applied or dismissed.
    function shortcuts(event: KeyboardEvent) {
      if (
        (event.ctrlKey || event.metaKey) &&
        ['z', 'y', 's', 'v'].includes(event.key.toLowerCase())
      ) {
        event.stopImmediatePropagation();
        event.preventDefault();
      }
    }
    window.addEventListener('keydown', shortcuts, true);
    node.showModal();
    const resize = () => measure({ width: innerWidth, height: innerHeight });
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('keydown', shortcuts, true);
      window.removeEventListener('resize', resize);
      node.close();
    };
  }, []);
  const offset = (base: ImageCrop, x: number, y: number) =>
    select({
      ...base,
      x: clamp(base.x + x, 0, 1 - base.width),
      y: clamp(base.y + y, 0, 1 - base.height),
    });
  function start(e: PointerEvent<HTMLElement>, edge = '') {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const node = e.currentTarget,
      pointer = e.pointerId,
      sx = e.clientX,
      sy = e.clientY;
    const base = selection;
    node.setPointerCapture(pointer);
    const move = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      const dx = (ev.clientX - sx) / W,
        dy = (ev.clientY - sy) / H;
      if (!edge) {
        offset(base, dx, dy);
        return;
      }
      let { x, y } = base;
      let r = x + base.width,
        b = y + base.height;
      const minW = Math.min(base.width, Math.max(0.01, 24 / W)),
        minH = Math.min(base.height, Math.max(0.01, 24 / H));
      if (edge.includes('w')) x = clamp(x + dx, 0, r - minW);
      if (edge.includes('e')) r = clamp(r + dx, x + minW, 1);
      if (edge.includes('n')) y = clamp(y + dy, 0, b - minH);
      if (edge.includes('s')) b = clamp(b + dy, y + minH, 1);
      select({ x, y, width: r - x, height: b - y });
    };
    const end = () => {
      node.removeEventListener('pointermove', move);
      node.removeEventListener('lostpointercapture', end);
    };
    node.addEventListener('pointermove', move);
    node.addEventListener('lostpointercapture', end);
  }
  const done = () => {
    const clean = (n: number) => Math.round(n * 1e6) / 1e6;
    const { x, y, width, height } = selection;
    apply(
      clean(width) === 1 && clean(height) === 1
        ? null
        : {
            x: clean(x),
            y: clean(y),
            width: clean(width),
            height: clean(height),
          },
    );
  };
  return createPortal(
    <dialog
      ref={dialog}
      aria-label="Crop image"
      className="image-crop-editor"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !(e.target as Element).closest('button')) {
          e.preventDefault();
          done();
        }
        if (e.key.startsWith('Arrow')) {
          e.preventDefault();
          const d = e.shiftKey ? 10 : 1;
          offset(
            selection,
            e.key === 'ArrowRight' ? d / w : e.key === 'ArrowLeft' ? -d / w : 0,
            e.key === 'ArrowDown' ? d / h : e.key === 'ArrowUp' ? -d / h : 0,
          );
        }
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className="crop-source"
        style={{
          left,
          top,
          width: W,
          height: H,
          backgroundImage:
            'url(' + JSON.stringify(image.currentSrc || image.src) + ')',
        }}
      >
        <div
          className="crop-window"
          title="Drag to reposition the crop"
          style={{
            left: selection.x * W,
            top: selection.y * H,
            width: selection.width * W,
            height: selection.height * H,
          }}
          onPointerDown={(e) => start(e)}
          onDoubleClick={done}
        >
          {Object.entries(edges).map(([edge, label]) => (
            <button
              key={edge}
              type="button"
              data-edge={edge}
              tabIndex={-1}
              aria-label={'Crop ' + label}
              onPointerDown={(e) => start(e, edge)}
              style={{
                left: edge.includes('w')
                  ? 0
                  : edge.includes('e')
                    ? '100%'
                    : '50%',
                top: edge.includes('n')
                  ? 0
                  : edge.includes('s')
                    ? '100%'
                    : '50%',
                cursor: edge + '-resize',
              }}
            />
          ))}
        </div>
      </div>
      <div
        className="crop-toolbar"
        style={{
          left: clamp(
            left + W / 2,
            Math.min(154, width / 2),
            Math.max(width - 154, width / 2),
          ),
          top: top - 66,
        }}
      >
        <button type="button" className="crop-apply" onClick={done}>
          <Check />
          Done
        </button>
        <button type="button" onClick={() => select(full)}>
          <RotateCcw />
          Reset
        </button>
        <button
          type="button"
          onClick={close}
          aria-label="Cancel crop"
          title="Cancel crop (Esc)"
        >
          <X />
        </button>
      </div>
    </dialog>,
    document.body,
  );
}
