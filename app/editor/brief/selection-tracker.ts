import { flushSync } from 'react-dom';
import type { Hit } from './canvas-selection';

// The handles live outside the preview. A resize observer alone misses scroll,
// late layout shifts and transforms that move a box without changing its size.
export function trackSelection(
  win: Window,
  members: Hit[],
  rebind: () => boolean,
  redraw: () => void,
) {
  const nodes = members.map((item) => item.box);
  if (members.length === 1 && members[0].el !== nodes[0])
    nodes.push(members[0].el); // The toolbar can be anchored to nested text.
  const previous = nodes.map((node) => node.getBoundingClientRect());
  let width = win.innerWidth,
    height = win.innerHeight;
  const outside = (r: DOMRect) =>
    r.bottom <= 0 || r.right <= 0 || r.top >= height || r.left >= width;
  let first = true;
  function sample() {
    frame = win.requestAnimationFrame(sample);
    // A drop can remount the selected subtree long after the draft changed.
    // Only look up IDs and group members on selection changes or remount.
    if (
      first ||
      members.some(({ box, el }) => !box.isConnected || !el.isConnected)
    ) {
      first = false;
      let replaced = false;
      flushSync(() => {
        replaced = rebind();
      });
      if (replaced) return;
    }
    let changed = width !== win.innerWidth || height !== win.innerHeight;
    const hidden = members.length === 1 && outside(previous[0]);
    width = win.innerWidth;
    height = win.innerHeight;
    for (let i = 0; i < nodes.length; i++) {
      const r = nodes[i].getBoundingClientRect(),
        last = previous[i];
      if (
        r.x !== last.x ||
        r.y !== last.y ||
        r.width !== last.width ||
        r.height !== last.height
      ) {
        previous[i] = r;
        changed = true;
      }
    }
    // Commit before this paint. A deferred React update trails the iframe.
    if (changed && !(hidden && outside(previous[0]))) flushSync(redraw);
  }
  let frame = win.requestAnimationFrame(sample);
  return () => win.cancelAnimationFrame(frame);
}

// Keep the latest sample on high-frequency devices. The caller still handles
// capture, cancellation and the final pointer-up coordinates synchronously.
export function pointerFrames(
  win: Window,
  draw: (event: PointerEvent) => void,
) {
  let frame: number | undefined;
  let latest: PointerEvent;
  return {
    queue(event: PointerEvent) {
      latest = event;
      if (frame !== undefined) return;
      frame = win.requestAnimationFrame(() => {
        frame = undefined;
        flushSync(() => draw(latest));
      });
    },
    cancel() {
      if (frame !== undefined) win.cancelAnimationFrame(frame);
      frame = undefined;
    },
    get pending() {
      return frame !== undefined;
    },
  };
}
