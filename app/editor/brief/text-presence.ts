import type { LivePeer } from '../../live-sync';
import type { LiveText } from '../../live-text';
import { textPoint, textRoot } from './canvas-prose';
import { findTarget } from '../../live-motion';
import { frameText } from '../../document/shared-prose';

// Paint in the Studio overlay. Range measurement never changes the user's
// native selection, and no marker becomes part of saved or copied content.
export function paintTextPresence(
  layer: HTMLElement,
  root: HTMLElement,
  channel: LiveText,
  peers: LivePeer[] | undefined,
  page: string,
  dx: number,
  dy: number,
) {
  const active = new Set<string>();
  const content = document.createDocumentFragment();
  for (const [id, frame] of channel.latest) {
    const peer = peers?.find((p) => p.id === id && p.page === page);
    if (!peer || frame.page !== page) continue;
    const box = frame.instance
      ? findTarget(root, {
          kind: 'block',
          key: frame.target,
          owner: frame.instance,
        })
      : (findTarget(root, { kind: 'template', key: frame.target }) ??
        findTarget(root, { kind: 'layer', key: frame.target }));
    if (!box) continue;
    const el = textRoot(
      box.querySelector<HTMLElement>('[data-editing-text]') ??
        box.querySelector<HTMLElement>(
          frame.heading
            ? '[data-node-text="title"]'
            : '[data-node-text="body"],.canvas-button',
        ) ??
        box,
    );
    const range = el.ownerDocument.createRange();
    const raw = el.querySelector('[data-inline-equation]')
      ? frameText(frame)
      : undefined;
    range.setStart(...textPoint(el, frame.start, raw));
    range.setEnd(...textPoint(el, frame.end, raw));
    const rects = Array.from(range.getClientRects()).filter(
      (r) => r.height > 0,
    );
    if (frame.start !== frame.end) {
      for (const rect of rects) {
        if (!rect.width) continue;
        const mark = document.createElement('i');
        mark.className = 'live-text-highlight';
        Object.assign(mark.style, {
          left: dx + rect.left + 'px',
          top: dy + rect.top + 'px',
          width: rect.width + 'px',
          height: rect.height + 'px',
          background: peer.color,
        });
        content.appendChild(mark);
      }
    }
    range.collapse(!!frame.backwards);
    const rect = range.getBoundingClientRect();
    const edge = frame.backwards ? rects[0] : rects.at(-1);
    const fallback = edge ?? el.getBoundingClientRect();
    const x =
      dx +
      (rect.height
        ? rect.left
        : edge && !frame.backwards
          ? edge.right
          : fallback.left);
    const y = dy + (rect.height ? rect.top : fallback.top);
    const caret = document.createElement('span');
    caret.className = 'live-text-caret';
    const label = document.createElement('b');
    const name = peer.name.includes('@') ? peer.name.split('@')[0] : peer.name;
    label.textContent = name.charAt(0).toUpperCase() + name.slice(1);
    label.style.background = peer.color;
    Object.assign(caret.style, {
      background: peer.color,
      left: x + 'px',
      top: y + 'px',
      height: (rect.height || Math.min(40, fallback.height) || 18) + 'px',
    });
    const toolbar =
      root.ownerDocument !== document &&
      document
        .querySelector<HTMLElement>('.quick-input')
        ?.getBoundingClientRect();
    const overlay = layer.getBoundingClientRect();
    if (
      y < 24 ||
      (toolbar &&
        toolbar.bottom > y + overlay.top - 23 &&
        toolbar.top < y + overlay.top)
    ) {
      label.style.top = '100%';
      label.style.borderRadius = '0 6px 6px 6px';
    }
    if (x > layer.clientWidth - 125) label.style.right = '0';
    caret.appendChild(label);
    content.appendChild(caret);
    active.add(id);
  }
  layer.replaceChildren(content);
  return active;
}
