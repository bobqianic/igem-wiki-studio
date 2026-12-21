import { useEffect, useRef, useState } from 'react';
import { LivePointers } from './live-pointers';
import { Users } from 'lucide-react';
import type { CanvasSharing } from '../designer/use-live-design';
import type { LivePeer } from '../../live-sync';
import type { CanvasContextValue } from '../../page-canvas';
import type { Note } from './api';

const attr = (name: string, value: string) =>
  '[data-' + name + '="' + CSS.escape(value) + '"]';
const layer = (name: string) => attr('layer-id', name);
const component = (id: string, block?: string) =>
  attr('design-instance', id) +
  (block ? ' ' + attr('design-block', block) : '');
// A group selection uses a list of stable element selectors. Split only at
// the separators emitted by Studio, and keep legacy layer selectors intact.
function targets(peer: LivePeer) {
  const s = peer.selection;
  if (!s) return [];
  const selectors = s.selector.split(/, (?=\[data-)/);
  if (selectors.length === 1) return [peer];
  return selectors.map((selector) => {
    const layerId =
      selector.match(/data-(?:template-key|layer-id)="([a-zA-Z0-9_-]+)/)?.[1] ||
      s.layerId;
    return { ...peer, selection: { ...s, selector, layerId } };
  });
}
function locate(doc: Document, peer: LivePeer) {
  const s = peer.selection;
  if (!s) return null;
  try {
    return doc.querySelector(s.selector) || doc.querySelector(layer(s.layerId));
  } catch {
    return null;
  }
}
function matches(peer: LivePeer, note: Note) {
  const s = peer.selection;
  if (!s || peer.page !== note.page) return false;
  if (note.instance) {
    const base = component(note.instance);
    return (
      s.selector === base ||
      s.selector.startsWith(component(note.instance, note.block))
    );
  }
  if (!note.element) return true;
  const key = note.element;
  if (!key.includes(':')) return s.layerId === key;
  const other = s.selector.match(/^\[data-template-key="(.+)"\]$/)?.[1];
  if (!other) return s.layerId === key.split(':')[0];
  const target = CSS.escape(key);
  return (
    other === target ||
    other.startsWith(target + CSS.escape('.')) ||
    target.startsWith(other + CSS.escape('.'))
  );
}
export function editorsFor(peers: LivePeer[] | undefined, note: Note) {
  return (peers || [])
    .filter((p) => targets(p).some((target) => matches(target, note)))
    .map((p) => p.name);
}
export function ActiveEditors({
  peers = [],
  canvas,
  title,
  visit,
  disabled,
}: {
  peers?: LivePeer[];
  canvas: CanvasSharing;
  title: (s: string) => string;
  visit: (peer: LivePeer) => void;
  disabled: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [open, toggle] = useState(false);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (!(e.target instanceof Node) || !root.current?.contains(e.target))
        toggle(false);
    };
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') toggle(false);
    };
    window.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', close);
    window.addEventListener('blur', outside);
    return () => {
      window.removeEventListener('pointerdown', outside);
      window.removeEventListener('keydown', close);
      window.removeEventListener('blur', outside);
    };
  }, [open]);
  if (!peers.length) return null;
  return (
    <div className="nb-people" ref={root}>
      <button
        aria-label="Active editors"
        title={
          canvas.authors.size
            ? 'Viewing live edits from ' +
              peers
                .filter((p) => canvas.authors.has(p.id))
                .map((p) => p.name)
                .join(', ')
            : 'Active editors'
        }
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <Users />
        {peers.length}
        {(canvas.authors.size > 0 || canvas.sending) && (
          <span className="nb-live-label">Live</span>
        )}
      </button>
      {open && (
        <div className="nb-people-list">
          <strong>Active editors</strong>
          {peers.map((p) => (
            <button
              key={p.id}
              disabled={disabled || !p.page}
              onClick={() => {
                visit(p);
                toggle(false);
              }}
            >
              <i style={{ backgroundColor: p.color }} />
              <span>
                {p.name}
                <small>
                  {canvas.authors.has(p.id) ? 'Live edits · ' : ''}
                  {title(p.page)}
                  {p.selection
                    ? ' · ' + (p.selection.label || 'Selected element')
                    : ' · Viewing'}
                </small>
              </span>
            </button>
          ))}
          <div className="nb-live-options">
            <button
              type="button"
              role="switch"
              aria-checked={canvas.showCursors}
              onClick={() => canvas.setShowCursors(!canvas.showCursors)}
            >
              Show cursors
              <span />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
type Box = {
  left: number;
  top: number;
  width: number;
  height: number;
  name: string;
  color: string;
  id: string;
};
export type Visit = { peer: LivePeer };
export function Presence({
  frame,
  ctx,
  page,
  selection,
  block,
  preview,
  visit,
}: {
  frame: HTMLIFrameElement;
  ctx: CanvasContextValue;
  page: string;
  selection?: string;
  block?: string;
  preview: boolean;
  visit?: Visit;
}) {
  const [boxes, draw] = useState<Box[]>([]);
  const [pointers, setPointers] = useState<string[]>([]);
  const visited = useRef<Visit | undefined>(undefined);
  const publish = ctx.setSelection;
  useEffect(() => {
    const doc = frame.contentDocument;
    if (!publish || !doc) return;
    if (selection === undefined || preview) {
      publish(page, null);
      return;
    }
    // Publish target identity only. Labels never include private draft text.
    const mark = () => {
      if (doc.body.hasAttribute('data-quick-multi')) {
        const selectors: string[] = [];
        let root = '';
        for (const el of doc.querySelectorAll('[data-quick-bound]')) {
          const key = el.getAttribute('data-template-key');
          const id = el.getAttribute('data-layer-id');
          const componentId = el
            .closest('[data-design-instance]')
            ?.getAttribute('data-design-instance');
          const css = key
            ? attr('template-key', key)
            : id
              ? layer(id)
              : componentId
                ? component(
                    componentId,
                    el.getAttribute('data-design-block') || undefined,
                  )
                : '';
          if (!css || selectors.includes(css)) continue;
          if ([...selectors, css].join(', ').length > 820) break;
          root ||= key?.split(':')[0] || id || componentId || '';
          selectors.push(css);
        }
        if (root && selectors.length) {
          publish(page, {
            selector: selectors.join(', '),
            layerId: root,
            label: selectors.length + ' objects',
          });
          return;
        }
      }
      if (!selection) {
        publish(page, null);
        return;
      }
      const key = attr('template-key', selection);
      const instance = component(selection, block);
      const selector = doc.querySelector(key)
        ? key
        : doc.querySelector(instance)
          ? instance
          : layer(selection);
      const el = doc.querySelector(selector);
      if (!el) {
        publish(page, null);
        return;
      }
      const tag = el.tagName.toLowerCase();
      const names: Record<string, string> = {
        img: 'Image',
        svg: 'Illustration',
        p: 'Paragraph',
        a: 'Link',
        nav: 'Navigation',
        div: 'Container',
        span: 'Text',
      };
      const label = /^h[1-6]$/.test(tag)
        ? 'Heading'
        : names[tag] || tag[0].toUpperCase() + tag.slice(1);
      publish(page, {
        selector,
        layerId:
          el.closest('[data-layer-id]')?.getAttribute('data-layer-id') ||
          selection.split(':')[0],
        label,
      });
    };
    mark();
    const changes = new MutationObserver(mark);
    changes.observe(doc.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-quick-bound', 'data-quick-multi'],
    });
    return () => {
      changes.disconnect();
      publish(page, null);
    };
  }, [frame, page, selection, block, preview, publish]);
  useEffect(() => {
    const doc = frame.contentDocument,
      win = frame.contentWindow;
    const peers = (ctx.peers || [])
      .filter((p) => p.page === page && p.selection)
      .flatMap(targets);
    if (!doc || !win || preview || !peers.length) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const groups = new Map<Element, Box>();
      for (const peer of peers) {
        const el = locate(doc, peer);
        if (!el) continue;
        if (visit && visit !== visited.current && visit.peer.id === peer.id) {
          el.scrollIntoView({ block: 'center', inline: 'nearest' });
          visited.current = visit;
        }
        if(el.closest('[data-editing-text]') || el.querySelector('[data-editing-text]'))continue;
        const existing = groups.get(el);
        if (existing) {
          existing.name += ', ' + peer.name;
          continue;
        }
        const { left, top, width, height } = el.getBoundingClientRect();
        if (!width || !height || top + height < 0 || top > win.innerHeight)
          continue;
        groups.set(el, {
          left,
          top,
          width,
          height,
          name: peer.name,
          color: peer.color,
          id: peer.id,
        });
      }
      const next = [...groups.values()];
      draw((old) =>
        JSON.stringify(next) === JSON.stringify(old) ? old : next,
      );
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(doc.documentElement);
    const changes = new MutationObserver(schedule);
    changes.observe(doc.head, { childList: true, subtree: true });
    changes.observe(doc.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'data-editing-text'],
    });
    win.addEventListener('scroll', schedule, true);
    win.addEventListener('resize', schedule);
    schedule();
    return () => {
      cancelAnimationFrame(raf);
      resize.disconnect();
      changes.disconnect();
      win.removeEventListener('scroll', schedule, true);
      win.removeEventListener('resize', schedule);
    };
  }, [frame, ctx.peers, page, preview, visit]);
  return (
    <>
      {!preview && (
        <LivePointers
          ctx={ctx}
          page={page}
          frame={frame}
          onVisible={setPointers}
        />
      )}
      {!preview &&
        boxes
          .filter((box) =>
            ctx.peers?.some(
              (peer) =>
                peer.id === box.id && peer.selection && peer.page === page,
            ),
          )
          .map(({ id, name, color, ...rect }, i) => (
            <div
              key={id + '-' + i}
              className="nb-peer"
              style={{ ...rect, borderColor: color }}
            >
              <span
                style={{
                  visibility: pointers.includes(id) ? 'hidden' : undefined,
                  backgroundColor: color,
                  top: rect.top > 26 ? -25 : Math.max(0, -rect.top),
                }}
              >
                {name}
              </span>
            </div>
          ))}
    </>
  );
}
