import { paintTextPresence } from './text-presence';
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { CanvasContextValue } from '../../page-canvas';
import {
  identify,
  motionTarget,
  findTarget,
  listenGestures,
  type MotionPoint,
  type MotionBox,
} from '../../live-motion';
import { boxCss } from '../../renderer/box-styles';

type View = {
  onVisible?: (ids: string[]) => void;
  ctx: CanvasContextValue;
  page: string;
  frame?: HTMLIFrameElement;
  board?: RefObject<HTMLDivElement | null>;
};
export function LivePointers({ ctx, page, frame, board, onVisible }: View) {
  const host = useRef<HTMLDivElement>(null);
  const peers = useRef(ctx.peers);
  const repaint = useRef(() => {});
  const channel = ctx.liveCanvas?.motion;
  const prose = ctx.liveCanvas?.prose;
  useLayoutEffect(() => {
    peers.current = ctx.peers;
    repaint.current();
  }, [ctx.peers]);
  useEffect(() => {
    const doc = frame ? frame.contentDocument : document;
    const root = frame ? doc?.body : board?.current;
    const viewport = frame || root?.closest<HTMLElement>('.studio-stage');
    const layer = host.current;
    if (!channel || !root || !viewport || !doc || !layer) return;
    const win = doc.defaultView!;
    const marks = document.createElement('div');
    marks.className = 'live-text-presence';
    layer.appendChild(marks);
    const style = doc.createElement('style');
    doc.head.appendChild(style);
    const seen = new Map<
      string,
      { point: MotionPoint; node: HTMLDivElement; time: number }
    >();
    const styled = new Set<HTMLElement>();
    const inline = new WeakMap<HTMLElement, boolean>();
    let shown = '';
    const listen = new AbortController();
    const opts = { signal: listen.signal, capture: true };
    let raf = 0,
      boxes: MotionBox[] = [],
      last: MotionPoint | null = null;
    let linger: ReturnType<typeof setTimeout> | undefined;
    function remove(id: string) {
      seen.get(id)?.node.remove();
      seen.delete(id);
    }
    const rect = () =>
      frame ? frame.getBoundingClientRect() : root!.getBoundingClientRect();
    const scale = () =>
      frame ? 1 : rect().width / Math.max(1, root!.offsetWidth);
    const project = () => {
      raf = 0;
      const clip = viewport.getBoundingClientRect(),
        r = rect(),
        zoom = scale();
      const left = r.left - clip.left,
        top = r.top - clip.top;
      Object.assign(layer.style, {
        left: clip.left + 'px',
        top: clip.top + 'px',
        width: clip.width + 'px',
        height: clip.height + 'px',
      });
      const rules: string[] = [];
      const next = new Set<HTMLElement>();
      const now = performance.now();
      const typing = prose
        ? paintTextPresence(
            marks,
            root,
            prose,
            peers.current,
            page,
            frame ? 0 : -clip.left,
            frame ? 0 : -clip.top,
          )
        : new Set<string>();
      const visible: string[] = [...typing];
      for (const [id, entry] of seen) {
        const peer = peers.current?.find((p) => p.id === id && p.page === page);
        if (!peer || now - entry.time > 8000) {
          remove(id);
          continue;
        }
        const { node, point } = entry;
        node.hidden = typing.has(id) && !point.boxes.length;
        for (const box of point.boxes) {
          const el = findTarget(root, box);
          if (
            !el ||
            next.has(el) ||
            el.closest('[data-studio-drag],[data-editing-text]')
          )
            continue;
          const token = String(next.size);
          next.add(el);
          if (el.getAttribute('data-peer-geometry') !== token)
            el.setAttribute('data-peer-geometry', token);
          if (!styled.has(el))
            inline.set(el, win.getComputedStyle(el).display === 'inline');
          rules.push(
            boxCss(
              ('[data-peer-geometry="' + token + '"]').repeat(11),
              box,
              inline.get(el) ?? false,
            ),
          );
        }
        const anchor =
          point.anchor &&
          findTarget(root, point.anchor)?.getBoundingClientRect();
        const x =
          anchor && anchor.width
            ? (frame ? 0 : -r.left) + anchor.left + point.u! * anchor.width
            : point.x * r.width - (frame ? win.scrollX : 0);
        const y =
          anchor && anchor.height
            ? (frame ? 0 : -r.top) + anchor.top + point.v! * anchor.height
            : point.y * zoom - (frame ? win.scrollY : 0);
        node.style.transform =
          'translate3d(' +
          Math.round(left + x) +
          'px,' +
          Math.round(top + y) +
          'px,0)';
        if (
          !node.hidden &&
          left + x >= 0 &&
          top + y >= 0 &&
          left + x < clip.width &&
          top + y < clip.height
        )
          visible.push(id);
        node.dataset.edge = String(left + x > clip.width - 130);
        node.dataset.bottom = String(top + y > clip.height - 50);
      }
      if (shown !== visible.join(',')) {
        shown = visible.join(',');
        onVisible?.(visible);
      }
      for (const el of styled)
        if (!next.has(el)) el.removeAttribute('data-peer-geometry');
      styled.clear();
      next.forEach((el) => styled.add(el));
      const css = rules.join('\n');
      if (style.textContent !== css) style.textContent = css;
    };
    const schedule = () => {
      if (
        !seen.size &&
        !prose?.latest.size &&
        !shown &&
        !styled.size &&
        !marks.firstChild
      )
        return;
      if (!raf) raf = requestAnimationFrame(project);
    };
    repaint.current = schedule;
    const unsubscribeText = prose?.subscribe(schedule);
    schedule();
    const unsubscribe = channel.subscribe((e) => {
      if (!e) {
        for (const id of seen.keys()) remove(id);
      } else if (e.page !== page || !e.point) remove(e.id);
      else {
        const peer = peers.current?.find(
          (p) => p.id === e.id && p.page === page,
        );
        if (!peer) return;
        let node = seen.get(e.id)?.node;
        if (!node) {
          node = document.createElement('div');
          node.className = 'live-pointer';
          node.style.color = peer.color;
          const label = document.createElement('span');
          label.style.backgroundColor = peer.color;
          const localName = peer.name.split('@')[0];
          label.textContent =
            peer.name.includes('@') && localName
              ? localName.charAt(0).toUpperCase() + localName.slice(1)
              : peer.name;
          node.appendChild(label);
          layer.appendChild(node);
        }
        seen.set(e.id, { node, point: e.point, time: performance.now() });
      }
      schedule();
    });
    function hide() {
      last = null;
      boxes = [];
      clearTimeout(linger);
      channel!.send(page, null);
    }
    function move(e: PointerEvent) {
      if (!channel?.sharing || !e.isPrimary || e.pointerType === 'touch')
        return;
      const inner = frame && e.view === win;
      const r = rect();
      const px = e.clientX + (inner ? r.left : 0),
        py = e.clientY + (inner ? r.top : 0);
      const clip = frame ? r : viewport!.getBoundingClientRect();
      if (
        px < clip.left ||
        px > clip.right ||
        py < clip.top ||
        py > clip.bottom ||
        (!inner && frame && !boxes.length && !e.buttons)
      ) {
        if (last && !e.buttons) hide();
        return;
      }
      const x = px - r.left,
        y = py - r.top;
      last = {
        x: (x + (frame ? win.scrollX : 0)) / Math.max(1, r.width),
        y: (y + (frame ? win.scrollY : 0)) / scale(),
        boxes,
      };
      if (!boxes.length) {
        // Ordinary pointer events already name the hit element. Only hit
        // test again when pointer capture may be redirecting them.
        const target = e.buttons
          ? doc!.elementFromPoint(frame ? x : px, frame ? y : py)
          : (e.target as Element);
        const node = target?.closest && motionTarget(target);
        const anchor = node && identify(node);
        const a = anchor && node.getBoundingClientRect();
        if (a && a.width && a.height) {
          const u = ((frame ? x : px) - a.left) / a.width,
            v = ((frame ? y : py) - a.top) / a.height;
          if (u >= 0 && u <= 1 && v >= 0 && v <= 1)
            Object.assign(last, { anchor, u, v });
        }
      }
      channel!.send(page, last);
    }
    const unlisten = listenGestures(doc, (values, accepted) => {
      clearTimeout(linger);
      const apply = () => {
        boxes = values;
        if (last) {
          last = { ...last, boxes, anchor: undefined };
          channel.send(page, last);
        }
      };
      // Bridge pointerup to the regular design update without snapping back.
      if (accepted) linger = setTimeout(apply, 300);
      else apply();
    });
    doc.addEventListener('pointermove', move, opts);
    if (frame) document.addEventListener('pointermove', move, opts);
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) hide();
      },
      opts,
    );
    window.addEventListener('blur', hide, opts);
    doc.addEventListener(
      'pointerleave',
      (e) => {
        if (e.target === doc && !e.buttons && !boxes.length) hide();
      },
      opts,
    );
    win.addEventListener('scroll', schedule, opts);
    window.addEventListener('resize', schedule, opts);
    const resize = new ResizeObserver(schedule);
    resize.observe(viewport);
    resize.observe(root);
    const observer = new MutationObserver(() => {
      if (seen.size || prose?.latest.size) schedule();
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    const expiry = setInterval(() => {
      if (seen.size || prose?.latest.size) schedule();
    }, 1000);
    return () => {
      listen.abort();
      unlisten();
      unsubscribe();
      unsubscribeText?.();
      hide();
      clearInterval(expiry);
      cancelAnimationFrame(raf);
      repaint.current = () => {};
      observer.disconnect();
      resize.disconnect();
      style.remove();
      layer.replaceChildren();
      if (shown) onVisible?.([]);
      styled.forEach((el) => el.removeAttribute('data-peer-geometry'));
    };
  }, [channel, prose, page, frame, board, onVisible]);
  return createPortal(
    <div className="live-pointers" aria-hidden="true" ref={host} />,
    document.body,
  );
}
