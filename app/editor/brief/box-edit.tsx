import {
  center,
  rotateVector,
  selectionFrame,
  memberFrame,
} from './transform-math';
import { useRef, useState } from 'react';
import { RotateCcw, Lock, LockOpen } from 'lucide-react';
import {
  maxBoxHeight,
  type BoxGeometry,
  type Part,
} from '../../document/template-design';
import { showGesture, endGesture } from '../../live-motion';
import { boxCss } from '../../renderer/box-styles';
import { alignmentGuides } from '../alignment';
import { pointerFrames } from './selection-tracker';

export const objectTargets =
  '[data-template-key],[data-layer-id],[data-design-block]';
export const excluded =
  'header,footer,[data-site-header]:not([data-template-theme="luca"] [data-layer-kind="section"]),.wiki-page-index,.notebook-section-nav,[data-page-index-sidebar]';
const axes = ['offsetX', 'offsetY', 'boxWidth', 'boxHeight'] as const;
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
type Edge = keyof typeof edges;
type Mode = Edge | 'move';
const limit = (size: boolean, height: boolean) =>
  size ? (height ? maxBoxHeight : 6000) : 4000;
export const normalize = (value: number, size = false, height = false) =>
  Math.round(Math.max(size ? 1 : -4000, Math.min(limit(size, height), value)));
export const compact = (el: Element) =>
  !!el.ownerDocument.defaultView?.matchMedia('(max-width:760px)').matches;
export function geometry(el: Element, part?: Part): BoxGeometry {
  const v = compact(el) ? part?.compactBox : part;
  return {
    offsetX: v?.offsetX,
    offsetY: v?.offsetY,
    boxWidth: v?.boxWidth,
    boxHeight: v?.boxHeight,
    rotation: v?.rotation,
    flipX: v?.flipX,
    flipY: v?.flipY,
    groupRotation: v?.groupRotation,
  };
}
export function geometryPatch(
  el: Element,
  local: Part | undefined,
  patch: BoxGeometry,
  reset = false,
): Partial<Part> {
  if (!compact(el)) return patch;
  const compactBox = { ...local?.compactBox, ...patch };
  if (reset) for (const axis of axes) delete compactBox[axis];
  return {
    compactBox: Object.keys(compactBox).length ? compactBox : undefined,
  };
}

function Coordinate({
  title,
  label,
  value,
  size,
  save,
}: {
  title: string;
  label: string;
  value: number;
  size: boolean;
  save: (v: number | undefined) => void;
}) {
  const [entry, write] = useState<string>();
  const cancelled = useRef(false);
  return (
    <label title={title}>
      <span>{label}</span>
      <input
        type="number"
        step="1"
        min={size ? 1 : -4000}
        max={limit(size, label === 'H')}
        value={entry ?? Math.round(value)}
        aria-label={title}
        onFocus={(e) => {
          cancelled.current = false;
          e.target.select();
        }}
        onChange={(e) => write(e.target.value)}
        onBlur={() => {
          if (!cancelled.current && entry !== undefined) {
            const value =
              entry.trim() === ''
                ? undefined
                : normalize(Number(entry), size, label === 'H');
            if (value === undefined || Number.isFinite(value)) save(value);
          }
          write(undefined);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            cancelled.current = true;
            e.currentTarget.blur();
          }
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </label>
  );
}
export function GeometryFields({
  children,
  value,
  rect,
  locked,
  toggle,
  save,
  small,
}: {
  value: BoxGeometry;
  children?: import('react').ReactNode;
  rect: DOMRect;
  locked: boolean;
  toggle: () => void;
  save: (v: BoxGeometry, reset?: boolean) => void;
  small: boolean;
}) {
  const values = [
    value.offsetX ?? 0,
    value.offsetY ?? 0,
    rect.width,
    rect.height,
  ];
  const Icon = locked ? Lock : LockOpen;
  return (
    <div className="quick-geometry" role="group" aria-label="Position and size">
      {axes.map((field, i) => (
        <Coordinate
          key={field}
          label={'XYWH'[i]}
          title={['Horizontal offset', 'Vertical offset', 'Width', 'Height'][i]}
          value={values[i]}
          size={i >= 2}
          save={(v) => {
            const patch: BoxGeometry = { [field]: v };
            if (locked && v && rect.width && rect.height) {
              if (i === 2)
                patch.boxHeight = normalize(
                  (v * rect.height) / rect.width,
                  true,
                  true,
                );
              if (i === 3)
                patch.boxWidth = normalize(
                  (v * rect.width) / rect.height,
                  true,
                );
            }
            save(patch);
          }}
        />
      ))}
      {children}
      <span
        className="quick-units"
        title={small ? 'Applies up to 760 px' : 'Applies above 760 px'}
      >
        px
      </span>
      <button
        type="button"
        title="Lock proportions"
        aria-label="Lock proportions"
        aria-pressed={locked}
        onClick={toggle}
      >
        <Icon size={14} />
      </button>
      <button
        type="button"
        title="Reset position and size"
        aria-label="Reset position and size"
        disabled={!axes.some((k) => value[k] !== undefined)}
        onClick={() =>
          save(
            {
              offsetX: undefined,
              offsetY: undefined,
              boxWidth: undefined,
              boxHeight: undefined,
            },
            true,
          )
        }
      >
        <RotateCcw size={14} />
      </button>
    </div>
  );
}

export function Bounds({
  rect,
  angle = 0,
  scale = 1,
  start,
  active,
}: {
  rect: DOMRect;
  angle?: number;
  scale?: number;
  start: (event: PointerEvent, mode: Mode) => void;
  active: boolean;
}) {
  return (
    <div
      className="object-bounds"
      style={{
        left: 0,
        top: 0,
        translate: rect.left + 'px ' + rect.top + 'px',
        rotate: angle + 'deg',
        width: rect.width,
        height: rect.height,
      }}
    >
      {(Object.keys(edges) as Edge[]).map((edge) => (
        <button
          key={edge}
          type="button"
          tabIndex={-1}
          aria-label={'Resize ' + edges[edge]}
          data-edge={edge}
          style={{
            left: edge.includes('w')
              ? '0'
              : edge.includes('e')
                ? '100%'
                : '50%',
            top: edge.includes('n') ? '0' : edge.includes('s') ? '100%' : '50%',
            cursor: edge + '-resize',
          }}
          onPointerDown={(e) => {
            e.preventDefault();
            start(e.nativeEvent, edge);
          }}
        />
      ))}
      {active && (
        <output>
          {Math.round(rect.width / scale)} &times;{' '}
          {Math.round(rect.height / scale)}
        </output>
      )}
    </div>
  );
}

export type Subject = { box: HTMLElement; base: BoxGeometry };
export function union(rects: DOMRect[]) {
  const x = Math.min(...rects.map((r) => r.left)),
    y = Math.min(...rects.map((r) => r.top));
  return new DOMRect(
    x,
    y,
    Math.max(...rects.map((r) => r.right)) - x,
    Math.max(...rects.map((r) => r.bottom)) - y,
  );
}
export function subjectBounds(objects: Subject[]) {
  return union(objects.map((s) => s.box.getBoundingClientRect()));
}
export function frameGuides(objects: Subject[]) {
  const frames = new Map<Element, DOMRect[]>();
  for (const { box } of objects) {
    const parent = box.parentElement?.closest(
      objectTargets + ',[data-canvas-instance="flow"]',
    );
    if (!parent) continue;
    if (!frames.has(parent))
      frames.set(parent, [parent.getBoundingClientRect()]);
    frames.get(parent)!.push(box.getBoundingClientRect());
  }
  return [...frames.values()].flatMap((rects) => {
    const expanded = union(rects);
    return expanded.width > rects[0].width + 0.5 ||
      expanded.height > rects[0].height + 0.5
      ? [expanded]
      : [];
  });
}
export function translateBy(objects: Subject[], dx: number, dy: number) {
  return objects.map(({ base }) => ({
    ...(dx ? { offsetX: normalize((base.offsetX ?? 0) + dx) } : {}),
    ...(dy ? { offsetY: normalize((base.offsetY ?? 0) + dy) } : {}),
  }));
}

// Measure once before the gesture. Set all sizes together, then measure again
// to compensate for any reflow in a flex, grid or text layout.
export function previewBoxes(objects: Subject[], scale = 1) {
  const doc = objects[0].box.ownerDocument;
  const preview = doc.createElement('style');
  const before = objects.map((s) => s.box.getBoundingClientRect());
  // A template can make a span or link a full-width block. The generic
  // inline-block fallback must not shrink it while previewing a drag.
  const display = objects.map(
    ({ box }) => doc.defaultView!.getComputedStyle(box).display,
  );
  const origin = union(before);
  const axes = selectionFrame(objects, scale);
  const members = objects.map((s) => memberFrame(s, scale).rect);
  // Keep the high-specificity template overrides in a stable sheet. Only
  // change the selected elements' coordinates during a pointer gesture.
  const selectors = objects.map((_, i) =>
    ('[data-studio-drag="' + i + '"]').repeat(12),
  );
  const restore: (() => void)[] = [];
  const bindings = objects.map(({ box }) => {
    const last = new Map<string, string>();
    return (property: string, value: string) => {
      const key = '--studio-drag-' + property;
      if (!last.has(key)) {
        const prior = box.style.getPropertyValue(key);
        const priority = box.style.getPropertyPriority(key);
        restore.push(() => box.style.setProperty(key, prior, priority));
      }
      if (last.get(key) !== value) {
        box.style.setProperty(key, value);
        last.set(key, value);
      }
      return 'var(' + key + ')';
    };
  });
  let rules = '';
  let started = false;
  function draw(changes: BoxGeometry[]) {
    if (!preview.isConnected) {
      if (!started) doc.dispatchEvent(new Event('studio-gesture-start'));
      started = true;
      objects.forEach(({ box }, i) =>
        box.setAttribute('data-studio-drag', String(i)),
      );
      doc.head.appendChild(preview);
    }
    const next = objects
      .map(({ base }, i) =>
        boxCss(
          selectors[i],
          {
            ...base,
            ...changes[i],
          },
          display[i] === 'inline',
          bindings[i],
        ),
      )
      .join('\n');
    if (next !== rules) preview.textContent = rules = next;
  }
  function resize(w?: number, h?: number, left = false, top = false) {
    const frame = axes.rect;
    const fx = w ? w / Math.max(1, frame.width) : 1,
      fy = h ? h / Math.max(1, frame.height) : 1;
    const changes: BoxGeometry[] = members.map((r) => ({
      ...(w ? { boxWidth: normalize((r.width * fx) / scale, true) } : {}),
      ...(h
        ? { boxHeight: normalize((r.height * fy) / scale, true, true) }
        : {}),
    }));
    draw(changes);
    const pivot = center(frame);
    const ox = ((left ? 1 : -1) * frame.width) / 2,
      oy = ((top ? 1 : -1) * frame.height) / 2;
    objects.forEach(({ box, base }, i) => {
      const actual = center(box.getBoundingClientRect()),
        start = center(before[i]);
      const p = rotateVector(
        { x: start.x - pivot.x, y: start.y - pivot.y },
        -axes.angle,
      );
      const end = rotateVector(
        { x: ox + (p.x - ox) * fx, y: oy + (p.y - oy) * fy },
        axes.angle,
      );
      const x = normalize(
        (base.offsetX ?? 0) + (pivot.x + end.x - actual.x) / scale,
      );
      const y = normalize(
        (base.offsetY ?? 0) + (pivot.y + end.y - actual.y) / scale,
      );
      if (x !== (base.offsetX ?? 0)) changes[i].offsetX = x;
      if (y !== (base.offsetY ?? 0)) changes[i].offsetY = y;
    });
    return changes;
  }
  function clear() {
    for (const undo of restore) undo();
    objects.forEach((s) => s.box.removeAttribute('data-studio-drag'));
    if (started) doc.dispatchEvent(new Event('studio-gesture-end'));
    preview.remove();
  }
  return { origin, draw, resize, clear };
}
export function resizeSelection(objects: Subject[], w?: number, h?: number) {
  const preview = previewBoxes(objects);
  try {
    return preview.resize(w, h);
  } finally {
    preview.clear();
  }
}

// Native pointer events handle drags from inside the iframe and from handles
// in the surrounding editor. Each pointer gesture commits a single batch.
export function beginGesture(
  e: PointerEvent,
  mode: Mode,
  objects: Subject[],
  locked: boolean,
  update: (r?: DOMRect) => void,
  commit: (v: BoxGeometry[]) => void,
  hover: (x: number, y: number, alt: boolean) => void,
  tap?: () => void,
  scale = 1,
) {
  const target = e.target as Element;
  const { box } = objects[0];
  const source = target.ownerDocument,
    doc = box.ownerDocument,
    win = doc.defaultView!;
  // Handles sit above an iframe. A fast first move can enter the iframe
  // before any pointermove reaches the host, so capture on pointerdown.
  if (source !== doc && target.isConnected)
    target.setPointerCapture(e.pointerId);
  const preview = previewBoxes(objects, scale);
  const axes = selectionFrame(objects, scale);
  const origin = mode === 'move' ? preview.origin : axes.rect;
  const moving = mode === 'move',
    right = mode.includes('e') && !moving,
    left = mode.includes('w'),
    top = mode.includes('n'),
    bottom = mode.includes('s');
  let guides: ReturnType<typeof alignmentGuides> | undefined;
  let changed: BoxGeometry[] | undefined;
  const startScroll = win.scrollY;
  const maxScroll = Math.max(
    0,
    doc.documentElement.scrollHeight - win.innerHeight,
  );
  const frames = pointerFrames(win, paint);
  let done = false;
  // Dragging to the viewport edge reveals destinations on long pages.
  // Use the original scroll range so a translated node can't grow it forever.
  function edgeScroll(ev: PointerEvent) {
    const y =
      ev.clientY -
      (source === doc ? 0 : win.frameElement?.getBoundingClientRect().top || 0);
    const edge = 36;
    const direction = y < edge ? -1 : y > win.innerHeight - edge ? 1 : 0;
    if (!direction || !maxScroll) return;
    const before = win.scrollY;
    const speed = Math.min(
      14,
      Math.ceil((edge - Math.min(y, win.innerHeight - y)) * 0.4),
    );
    win.scrollTo({
      top: Math.max(0, Math.min(maxScroll, before + direction * speed)),
      behavior: 'instant',
    });
    if (win.scrollY !== before) frames.queue(ev);
  }
  function track(ev: PointerEvent) {
    if (ev.pointerId !== e.pointerId) return;
    if (!changed && !frames.pending) {
      if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3)
        return;
      if (target.isConnected && !target.hasPointerCapture(e.pointerId))
        target.setPointerCapture(e.pointerId);
    }
    ev.preventDefault();
    frames.queue(ev);
  }
  function paint(ev: PointerEvent) {
    if (objects.some((o) => !o.box.isConnected)) return finish(false);
    const dx = ev.clientX - e.clientX,
      dy = ev.clientY - e.clientY;
    if (!changed) {
      if (moving)
        guides = alignmentGuides(
          box,
          Array.from(doc.querySelectorAll(objectTargets)).filter(
            (v) =>
              !v.closest(excluded) &&
              !objects.some((o) => o.box.contains(v) || v.contains(o.box)),
          ),
          box.parentElement || doc.documentElement,
          origin,
        );
      win.getSelection()?.removeAllRanges();
    }
    if (moving) {
      if (ev.type === 'pointermove') edgeScroll(ev);
      const scrolled = win.scrollY - startScroll;
      const delta = guides!.snap(
        dx,
        dy + scrolled,
        ev.altKey || scrolled !== 0,
      );
      const clampX = Math.max(
        16 - origin.right,
        Math.min(delta.x, doc.documentElement.clientWidth - 16 - origin.left),
      );
      changed = translateBy(
        objects,
        clampX,
        Math.max(16 - origin.bottom - startScroll, delta.y),
      );
    } else {
      const local = rotateVector({ x: dx, y: dy }, -axes.angle);
      let w = normalize(
        origin.width + (left ? -local.x : right ? local.x : 0),
        true,
      );
      let h = normalize(
        origin.height + (top ? -local.y : bottom ? local.y : 0),
        true,
        true,
      );
      const ratio = origin.width / Math.max(1, origin.height),
        constrain = locked || ev.shiftKey;
      if (constrain && ratio > 0) {
        if (Math.abs(w - origin.width) >= Math.abs(h - origin.height) * ratio)
          h = normalize(w / ratio, true, true);
        else w = normalize(h * ratio, true);
      }
      changed = preview.resize(
        left || right || constrain ? w : undefined,
        top || bottom || constrain ? h : undefined,
        left,
        top,
      );
    }
    preview.draw(changed);
    showGesture(objects, changed);
    const bounds = subjectBounds(objects);
    if (moving) {
      // The toolbar handle can be outside the selection altogether.
      hover(
        source === doc ? ev.clientX : bounds.left + bounds.width / 2,
        source === doc ? ev.clientY : bounds.top + bounds.height / 2,
        ev.altKey,
      );
    }
    update(bounds);
  }
  function finish(accept: boolean) {
    if (done) return;
    done = true;
    frames.cancel();
    source.removeEventListener('pointermove', track, true);
    source.removeEventListener('pointerup', up, true);
    source.removeEventListener('pointercancel', abort, true);
    target.removeEventListener('lostpointercapture', abort);
    win.removeEventListener('keydown', escape, true);
    window.removeEventListener('keydown', escape, true);
    source.defaultView?.removeEventListener('blur', abort);
    if (!changed) {
      if (accept) tap?.();
      return;
    }
    if (target.hasPointerCapture(e.pointerId))
      target.releasePointerCapture(e.pointerId);
    guides?.clear();
    preview.clear();
    endGesture(doc, accept);
    update();
    if (accept) commit(changed);
    // Suppress the synthetic click after a drag, without suppressing normal
    // clicks, double clicks or selection of other elements.
    const stop = (event: MouseEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    source.defaultView?.addEventListener('click', stop, true);
    setTimeout(
      () => source.defaultView?.removeEventListener('click', stop, true),
      0,
    );
    changed = undefined;
  }
  function escape(event: KeyboardEvent) {
    if (event.key === 'Escape') finish(false);
  }
  function abort() {
    finish(false);
  }
  function up(ev: PointerEvent) {
    if (ev.pointerId === e.pointerId) {
      // A short drag may finish before its first scheduled frame.
      if (changed || frames.pending) paint(ev);
      finish(true);
    }
  }
  source.addEventListener('pointermove', track, true);
  source.addEventListener('pointerup', up, true);
  source.addEventListener('pointercancel', abort, true);
  target.addEventListener('lostpointercapture', abort);
  win.addEventListener('keydown', escape, true);
  window.addEventListener('keydown', escape, true);
  // Focusing the preview blurs the host window. Cancel only if the window
  // that received this pointer gesture actually loses focus.
  source.defaultView?.addEventListener('blur', abort);
  return abort;
}
