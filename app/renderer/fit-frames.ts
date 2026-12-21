// Layout translations don't participate in normal CSS sizing. Compute the
// union from the inside out, retaining the parent's original content origin.
// The rules are derived at render time so reset, undo and reflow can shrink
// the frame again. The exported site uses the same calculation as Studio.
const container =
  '[data-layer-id],[data-template-key],[data-design-block],[data-canvas-instance="flow"]';
const skip =
  'header,footer,[data-site-header],[data-page-index-sidebar],.wiki-page-index';
let frameId = 0;
const px = (value: string) => parseFloat(value) || 0;
// Paste keeps the original desktop coordinates in the document. Fit the
// entire selection at render time, including its child boxes, fonts, SVG
// viewports and offsets. Scale the painted content as well as the bounds.
// CSS zoom alone can clip the contents of cross-origin sandbox frames.
function fitCopies(
  root: HTMLElement,
  instances: HTMLElement[],
  mark: (el: HTMLElement, props: Record<string, string | number>) => void,
) {
  const viewport = root.getBoundingClientRect();
  const win = root.ownerDocument.defaultView!;
  for (const instance of instances) {
    const copies = Array.from(
      instance.querySelectorAll<HTMLElement>(
        ':scope > [data-canvas-copy]:not([data-canvas-moved],[data-canvas-omit])',
      ),
    ).filter((el) => el.offsetWidth && el.offsetHeight);
    const parent = copies[0]?.offsetParent;
    if (!parent || !root.contains(parent)) continue;
    // A nested overlay can grow its parent in measure() below. Only fit
    // it when it crosses the page edge, so nudging it past the original
    // parent boundary doesn't unexpectedly shrink or reposition it.
    const expandable =
      instance.dataset.canvasInstance === 'overlay' && parent.matches(container);
    const bounds = parent.getBoundingClientRect();
    let left = Math.max(viewport.left, 0);
    let right = Math.min(viewport.right, win.innerWidth);
    if (!expandable) {
      const origin = bounds.left + parent.clientLeft;
      left = Math.max(left, origin);
      right = Math.min(right, origin + parent.clientWidth);
    }
    if (right <= left) continue;
    const boxes = copies.map((el) => el.getBoundingClientRect());
    const x = Math.min(...boxes.map((b) => b.left));
    const end = Math.max(...boxes.map((b) => b.right));
    if (x >= left - 0.5 && end <= right + 0.5) continue;
    const width = end - x;
    if (width <= 0) continue;
    const inset = Math.min(24, (right - left) / 12);
    const zoom = Math.min(1, (right - left - 2 * inset) / width);
    const target = Math.max(
      left + inset,
      Math.min(x, right - inset - width * zoom),
    );
    const y = Math.min(...boxes.map((b) => b.top));
    for (const [i, el] of copies.entries()) {
      const css = win.getComputedStyle(el);
      const box = boxes[i];
      // A uniform scale about each center plus this translation is a
      // single scale about the selection origin. Keep authored flips.
      const dx = target - x + (zoom - 1) * (box.left + box.width / 2 - x);
      const dy = (zoom - 1) * (box.top + box.height / 2 - y);
      const [sx, sy = sx] =
        css.scale === 'none' ? [1] : css.scale.split(' ').map(Number);
      mark(el, {
        scale: sx * zoom + ' ' + sy * zoom,
        'margin-left': px(css.marginLeft) + dx,
        'margin-top': px(css.marginTop) + dy,
      });
    }
  }
}
export function watchFrames(root: HTMLElement) {
  const win = root.ownerDocument.defaultView!;
  const children = Array.from(
    root.querySelectorAll<HTMLElement>('[data-fit-child]'),
  ).filter((el) => !el.closest(skip));
  if (!children.length) return;
  const parents = new Map<HTMLElement, Set<HTMLElement>>();
  for (const child of children) {
    let node = child;
    while (node.parentElement) {
      const parent: HTMLElement | null = node.parentElement.closest(container);
      if (!parent || !root.contains(parent) || parent.closest(skip)) break;
      if (!parents.has(parent)) parents.set(parent, new Set());
      parents.get(parent)!.add(node);
      node = parent;
    }
  }
  // Overlay instances use display:contents. On a short page the root's paint
  // containment would clip a copy placed below the last in-flow section.
  const overlays = children.filter(
    (child) =>
      child.parentElement?.parentElement === root &&
      child.parentElement.dataset.canvasInstance === 'overlay',
  );
  const instances = Array.from(
    root.querySelectorAll<HTMLElement>('[data-canvas-instance]'),
  ).filter(
    (el) =>
      !el.closest(skip) && !el.parentElement?.closest('[data-canvas-copy]'),
  );
  if (!parents.size && !overlays.length && !instances.length) return;
  const depth = (el: HTMLElement) => {
    let n = 0;
    for (let e = el.parentElement; e; e = e.parentElement) n++;
    return n;
  };
  const frames = Array.from(parents.keys()).sort((a, b) => depth(b) - depth(a));
  const style = root.ownerDocument.createElement('style');
  root.ownerDocument.head.appendChild(style);
  const sheet = style.sheet!;
  const touched = new Set<HTMLElement>();
  const mark = (el: HTMLElement, props: Record<string, number | string>) => {
    const id = el.dataset.fitFrame || String(++frameId);
    el.dataset.fitFrame = id;
    touched.add(el);
    const sel = ('[data-fit-frame="' + id + '"]').repeat(16);
    const css = Object.entries(props)
      .map(
        ([k, v]) =>
          k + ':' + v + (typeof v === 'number' ? 'px' : '') + '!important',
      )
      .join(';');
    sheet.insertRule('@layer studio-selection{' + sel + '{' + css + '}}', sheet.cssRules.length);
  };
  const clear = () => {
    while (sheet.cssRules.length) sheet.deleteRule(sheet.cssRules.length - 1);
    touched.forEach((el) => el.removeAttribute('data-fit-frame'));
    touched.clear();
  };
  let pending = 0;
  function measure() {
    pending = 0;
    if (!root.isConnected || root.querySelector('[data-studio-drag]')) return;
    clear();
    fitCopies(root, instances, mark);
    for (const frame of frames) {
      const r = frame.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const css = win.getComputedStyle(frame);
      if (css.position === 'fixed' || css.position === 'sticky') continue;
      let l = 0,
        t = 0,
        b = 0,
        s = 0;
      const nodes = parents.get(frame)!;
      for (const node of nodes) {
        const v = node.getBoundingClientRect();
        if (
          !v.width ||
          !v.height ||
          win.getComputedStyle(node).position === 'fixed'
        )
          continue;
        l = Math.max(l, r.left - v.left);
        t = Math.max(t, r.top - v.top);
        s = Math.max(s, v.right - r.right);
        b = Math.max(b, v.bottom - r.bottom);
      }
      if (Math.max(l, t, b, s) < 0.5) continue;
      const props: Record<string, string | number> = {
        'box-sizing': 'border-box',
        overflow: 'visible',
        'flex-shrink': '0',
      };
      if (css.display === 'inline') props.display = 'inline-block';
      if (l || s) {
        props.width = r.width + l + s;
        props['max-width'] = 'none';
        props['padding-left'] = px(css.paddingLeft) + l;
        props['padding-right'] = px(css.paddingRight) + s;
        props['margin-left'] = px(css.marginLeft) - l;
        props['margin-right'] = px(css.marginRight) - s;
      }
      if (t || b) {
        props.height = r.height + t + b;
        props['max-height'] = 'none';
        props['padding-top'] = px(css.paddingTop) + t;
        props['padding-bottom'] = px(css.paddingBottom) + b;
        props['margin-top'] = px(css.marginTop) - t;
        // Leave room for the expanded section below it. If the same edit
        // positions elements in multiple frames, keep their origins stable.
        if (
          b &&
          children.some((child) => !frame.contains(child)) &&
          !frame.dataset.canvasInstance
        )
          props['margin-bottom'] = px(css.marginBottom) - b;
      }
      // Absolute copies are positioned relative to the padding edge.
      if (l || t)
        for (const child of frame.querySelectorAll<HTMLElement>(
          ':scope > :is([data-canvas-copy],[data-canvas-moved]),:scope > [data-canvas-instance="overlay"] > :is([data-canvas-copy],[data-canvas-moved])',
        )) {
          if (!child.hasAttribute('data-fit-frame'))
            mark(child, { 'margin-left': l, 'margin-top': t });
        }
      if (l || t) {
        props['--studio-origin-x'] = l;
        props['--studio-origin-y'] = t;
      }
      mark(frame, props);
    }
    if (overlays.length) {
      const page = root.getBoundingClientRect();
      const bottom = Math.max(
        ...overlays.map((el) => el.getBoundingClientRect().bottom),
      );
      if (bottom > page.bottom + 0.5)
        mark(root, { 'min-height': Math.ceil(bottom - page.top) + 24 });
    }
  }
  function schedule() {
    if (!pending) pending = win.requestAnimationFrame(measure);
  }
  measure();
  const observer = new ResizeObserver(schedule);
  for (const el of children) observer.observe(el);
  for (const instance of instances) {
    if (instance.parentElement) observer.observe(instance.parentElement);
  }
  observer.observe(root);
  win.addEventListener('resize', schedule);
  root.addEventListener('load', schedule, true);
  root.ownerDocument.fonts?.addEventListener('loadingdone', schedule);
  return () => {
    observer.disconnect();
    win.cancelAnimationFrame(pending);
    win.removeEventListener('resize', schedule);
    root.removeEventListener('load', schedule, true);
    root.ownerDocument.fonts?.removeEventListener('loadingdone', schedule);
    clear();
    style.remove();
  };
}
