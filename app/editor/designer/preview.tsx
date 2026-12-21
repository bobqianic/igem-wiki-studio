import { useEffect, useRef, useState } from 'react';
import { Monitor, Tablet, Smartphone, MousePointer2, Eye } from 'lucide-react';
import type { Blocks } from '../../content';
import { sendEditorPreview, type PreviewSnapshot } from '../../preview-sync';
import { CanvasContext, type CanvasContextValue } from '../../page-canvas';
import { ImportedPage } from '../../template-renderer';
export type CompareCanvas = {
  title: string;
  side: 0 | 1;
  targets: Set<string>;
  focus: string[];
  width: number;
  pick: (key: string) => void;
  scroll: { panes: (HTMLElement | undefined)[]; ignore: number[] };
};

function markChanges(root: HTMLElement, comparison: CompareCanvas) {
  const { side, targets, focus, scroll } = comparison;
  const doc = root.ownerDocument;
  const page =
    root === doc.documentElement
      ? ((doc.scrollingElement as HTMLElement) ?? root)
      : root;
  scroll.panes[side] = page;
  const scroller = page === root && root !== doc.documentElement ? root : doc;
  function follow() {
    const top = page.scrollTop;
    if (Math.abs(scroll.ignore[side] - top) < 1) return;
    scroll.ignore[side] = -1;
    const other = scroll.panes[1 - side];
    const height = page.scrollHeight - page.clientHeight;
    if (other && height > 0) {
      other.scrollTop =
        (top / height) * (other.scrollHeight - other.clientHeight);
      scroll.ignore[1 - side] = other.scrollTop;
    }
  }
  scroller.addEventListener('scroll', follow, { passive: true });
  const style = doc.createElement('style');
  const color = side ? '#067d70' : '#a55009';
  style.textContent = `
    html,.ds-local-preview{scroll-behavior:auto!important;overflow-anchor:none!important}
    [data-ds-change]{outline:2px dashed ${color}!important;outline-offset:-2px;cursor:pointer!important}
    [data-ds-change="focus"],[data-ds-change]:hover{outline:3px solid ${color}!important;outline-offset:-2px;box-shadow:inset 0 0 0 9999px ${color}12!important}
    [data-ds-change] iframe,iframe[data-ds-change]{pointer-events:none!important}
  `;
  root.appendChild(style);
  const painted = new Map<Element, string>();
  let focused: Element | undefined;
  // When a selection moves, center each side on its own element. Syncing
  // animated intermediate positions causes feedback and loses the selection.
  function center() {
    if (!focused?.isConnected) return;
    const rect = focused.getBoundingClientRect();
    const top =
      rect.top -
      (page === doc.scrollingElement ? 0 : page.getBoundingClientRect().top);
    const view = page.clientHeight;
    const offset = top - Math.max(0, (view - rect.height) / 2);
    page.scrollTo({ top: page.scrollTop + offset, behavior: 'instant' });
    scroll.ignore[side] = page.scrollTop;
  }
  let pending = 0;
  function align() {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(center);
  }
  function rendered(e: MessageEvent) {
    if (
      e.source === doc.defaultView &&
      e.data?.type === 'prion-preview-rendered'
    )
      align();
  }
  window.addEventListener('message', rendered);
  function paint() {
    const found = new Map<Element, string>();
    for (const node of root.querySelectorAll(
      '[data-template-key],[data-layer-id],[data-design-block],[data-design-instance]',
    )) {
      const block = node.getAttribute('data-design-block');
      const keys = [
        block && node.getAttribute('data-block-owner') + '/' + block,
        node.getAttribute('data-template-key'),
        node.getAttribute('data-layer-id'),
        node.getAttribute('data-design-instance'),
      ];
      const matches = keys.filter((k): k is string => !!k && targets.has(k));
      if (!matches.length) continue;
      const key = matches.find((k) => focus.includes(k)) ?? matches[0];
      found.set(node, key);
      node.setAttribute(
        'data-ds-change',
        focus.includes(key) ? 'focus' : 'changed',
      );
      painted.set(node, key);
    }
    for (const node of painted.keys())
      if (!found.has(node)) {
        node.removeAttribute('data-ds-change');
        painted.delete(node);
      }
    const active = Array.from(found).find(
      ([el, key]) => focus.includes(key) && el.getClientRects().length,
    )?.[0];
    if (active && active !== focused) {
      focused = active;
      align();
    }
  }
  function pick(e: Event) {
    const target = (e.target as Element)?.closest?.('[data-ds-change]');
    if (!target && !(e.target as Element)?.closest?.('a')) return;
    e.preventDefault();
    if (!target) return;
    e.stopPropagation();
    const id = painted.get(target);
    if (id) comparison.pick(id);
  }
  root.addEventListener('click', pick, true);
  const observer = new MutationObserver(paint);
  observer.observe(root, { childList: true, subtree: true });
  paint();
  return () => {
    observer.disconnect();
    cancelAnimationFrame(pending);
    window.removeEventListener('message', rendered);
    style.remove();
    for (const el of painted.keys()) el.removeAttribute('data-ds-change');
    root.removeEventListener('click', pick, true);
    scroller.removeEventListener('scroll', follow);
    scroll.panes[side] = undefined;
  };
}

export function DesignPreview({
  data,
  ctx,
  page,
  select,
  selected = '',
  comparison,
}: {
  data: Blocks;
  ctx: CanvasContextValue;
  page: string;
  select?: (id: string, placement?: string, block?: string) => void;
  selected?: string;
  comparison?: CompareCanvas;
}) {
  const frame = useRef<HTMLIFrameElement>(null),
    stage = useRef<HTMLDivElement>(null);
  const [device, setWidth] = useState(0),
    [room, setRoom] = useState(900),
    [ready, setReady] = useState(0),
    [interactive, setInteractive] = useState(false);
  const width = comparison ? comparison.width || Math.max(390, room) : device;
  const source = Boolean(
    (window as Window & { __studioSourceBuild?: boolean }).__studioSourceBuild,
  );
  const picker = useRef(select);
  const sent = useRef<PreviewSnapshot | undefined>(undefined);
  useEffect(() => {
    picker.current = select;
  }, [select]);
  useEffect(() => {
    const host = stage.current!;
    const dialog = host.closest('.ds');
    const replay = () => {
      const target = frame.current?.contentDocument || host;
      target
        .querySelectorAll('[data-fx]')
        .forEach((el) =>
          el.setAttribute('data-fx', el.getAttribute('data-fx')!),
        );
    };
    dialog?.addEventListener('studio-replay', replay);
    const obs = new ResizeObserver(() =>
      setRoom(Math.max(80, host.clientWidth - (comparison ? 16 : 32))),
    );
    obs.observe(host);
    const message = (e: MessageEvent) => {
      if (
        e.source === frame.current?.contentWindow &&
        e.origin === location.origin &&
        e.data?.type === 'prion-preview-ready'
      )
        setReady((v) => v + 1);
    };
    window.addEventListener('message', message);
    return () => {
      dialog?.removeEventListener('studio-replay', replay);
      obs.disconnect();
      window.removeEventListener('message', message);
    };
  }, []);
  useEffect(() => {
    if (!ready || source) return;
    const win = frame.current?.contentWindow;
    if (win)
      sent.current = sendEditorPreview(sent.current, {
        win, ready, projectId: ctx.projectId, page, data,
      });
  }, [ready, data, page, ctx.projectId, source]);
  useEffect(() => {
    if (!comparison || (!ready && !source)) return;
    const node = source
      ? stage.current?.querySelector<HTMLElement>('.ds-local-preview')
      : frame.current?.contentDocument?.documentElement;
    if (node) return markChanges(node, comparison);
  }, [source, ready, comparison, page, room]);
  useEffect(() => {
    const doc = source ? stage.current : frame.current?.contentDocument;
    if (!doc || !picker.current) return;
    const el = source
      ? stage.current
      : frame.current?.contentDocument?.documentElement;
    if (!el) return;
    const style = el.ownerDocument.createElement('style');
    style.textContent =
      '[data-ds-hit]{outline:2px solid #4266ee!important;outline-offset:-2px;cursor:crosshair!important;}[data-ds-active]{outline:2px solid #2144cf!important;outline-offset:-2px}';
    el.appendChild(style);
    let hit: Element | null = null,
      active: Element | null = null;
    function find(event: Event) {
      const target = event.target as Element;
      if (!target?.closest) return null;
      return target.closest(
        '[data-design-block],[data-design-instance],[data-template-key],[data-layer-id]',
      );
    }
    const hover = (e: Event) => {
      const next = find(e);
      if (next === hit) return;
      hit?.removeAttribute('data-ds-hit');
      hit = next;
      hit?.setAttribute('data-ds-hit', '');
    };
    const handle = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      const target = find(e);
      if (!target) return;
      const placement =
        target
          .closest('[data-design-instance]')
          ?.getAttribute('data-design-instance') || undefined;
      picker.current?.(
        target.getAttribute('data-template-key') ||
          target.getAttribute('data-layer-id') ||
          '',
        placement,
        target.getAttribute('data-design-block') || undefined,
      );
    };
    if (!interactive) {
      style.textContent +=
        ' .ds-art-frame,.custom-html-frame{pointer-events:none!important}';
      doc.addEventListener('pointermove', hover, true);
      doc.addEventListener('click', handle, true);
      const mark = () => {
        const key = CSS.escape(selected);
        const next = key
          ? doc.querySelector(
              '[data-template-key="' +
                key +
                '"],[data-layer-id="' +
                key +
                '"],[data-design-instance="' +
                key +
                '"]',
            )
          : null;
        if (next && next !== active) {
          active?.removeAttribute('data-ds-active');
          active = next;
          next.setAttribute('data-ds-active', '');
          const rect = next.getBoundingClientRect();
          if (rect.bottom < 0 || rect.top > el.clientHeight)
            next.scrollIntoView({ block: 'center', inline: 'nearest' });
        }
      };
      const mutation = new MutationObserver(mark);
      mutation.observe(el, { subtree: true, childList: true });
      mark();
      return () => {
        mutation.disconnect();
        style.remove();
        hit?.removeAttribute('data-ds-hit');
        active?.removeAttribute('data-ds-active');
        doc.removeEventListener('pointermove', hover, true);
        doc.removeEventListener('click', handle, true);
      };
    }
    return () => style.remove();
  }, [source, ready, interactive, page, selected]);
  const scale = width ? Math.min(1, room / width) : 1;
  return (
    <div className="ds-preview">
      {!comparison && (
        <div className="ds-viewbar">
          <div className="ds-inline">
            {(
              [
                [0, 'Fit', null],
                [1440, 'Desktop', Monitor],
                [820, 'Tablet', Tablet],
                [390, 'Mobile', Smartphone],
              ] as const
            ).map(([v, label, Icon]) => (
              <button
                key={v}
                aria-pressed={v === width}
                title={label}
                aria-label={label}
                onClick={() => setWidth(v)}
              >
                {Icon ? <Icon size={16} /> : label}
              </button>
            ))}
          </div>
          <small>
            {width || room}px · {Math.round(100 * scale)}%
          </small>
          {select && (
            <button
              aria-pressed={interactive}
              onClick={() => setInteractive(!interactive)}
            >
              {interactive ? (
                <>
                  <MousePointer2 size={15} />
                  Select
                </>
              ) : (
                <>
                  <Eye size={15} />
                  Preview
                </>
              )}
            </button>
          )}
        </div>
      )}
      <div ref={stage} className="ds-board">
        <div
          className="ds-sheet"
          style={{ width: Math.min(room, width || room) }}
        >
          {source ? (
            <div
              className="ds-local-preview"
              style={{
                width: width || room,
                transform: 'scale(' + scale + ')',
                transformOrigin: 'top left',
              }}
            >
              <CanvasContext.Provider
                value={{ ...ctx, data, editing: false, publication: true }}
              >
                <ImportedPage
                  page={page}
                  data={data}
                  field={(id) => <span>{data[id]?.value}</span>}
                />
              </CanvasContext.Provider>
            </div>
          ) : (
            <iframe
              title={comparison?.title ?? 'Template canvas'}
              ref={frame}
              src="/studio-preview"
              onLoad={() => setReady((v) => v + 1)}
              style={{
                width: width || room,
                height: 100 / scale + '%',
                transform: 'scale(' + scale + ')',
                transformOrigin: 'top left',
              }}
            />
          )}
        </div>
      </div>
      {select && (
        <div className="ds-foot">
          {interactive
            ? 'Preview mode · Select to resume editing'
            : 'Click an element to edit it · Changes stay private until you apply them'}
        </div>
      )}
    </div>
  );
}
