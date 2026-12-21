import { CanvasFontDialog } from '../../font-library';
import { sendEditorPreview, type PreviewSnapshot } from '../../preview-sync';
import { VisualReview } from '../visual-review';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CanvasContextValue } from '../../page-canvas';
import { Presence, type Visit } from './presence';
import type { Note, Review } from './api';

import { MessageSquarePlus, FileText } from 'lucide-react';
import { CanvasPopup, type MenuPoint } from './order-panel';
import { QuickEdit, type QuickTools } from './quick-edit';
type Props = {
  quick?: QuickTools;
  ctx: CanvasContextValue;
  page: string;
  preview: boolean;
  width: number;
  selection?: string;
  selectedBlock?: string;
  visit?: Visit;
  arranging?: boolean;
  layout?: string;
  onWebsite?: (tool: 'Header'|'Footer'|'Contact'|'Collections'|'Sections') => void;
  onSidebar?: (key: string) => void;
  design?: Review['design'];
  notes: Note[];
  jump?: { note: Note };
  active?: Note;
  onPick: (note: Note, footerLink?: string) => void;
  onOpen: (note: Note) => void;
  onMissing: () => void;
  onNavigate: (slug: string, hash?: string) => void;
  onPreviewRendered?: (doc: Document) => void;
};
const attr = (el: Element | null, name: string) =>
  el?.getAttribute('data-' + name) || '';
const clean = (s: string | null | undefined, n = 480) =>
  (s || '').replace(/\s+/g, ' ').trim().slice(0, n);
function describe(
  t: Element,
  win: Window,
  e: Pick<MouseEvent, 'clientX' | 'clientY'>,
  page: string,
  revision: number,
): Note {
  const element = attr(t, 'template-key') || attr(t, 'layer-id');
  const instance = element
    ? ''
    : attr(t.closest('[data-design-instance]'), 'design-instance');
  const block = attr(t, 'design-block');
  const rect = t.getBoundingClientRect(),
    style = win.getComputedStyle(t);
  const tag = t.tagName.toLowerCase();
  const label =
    !instance && !element
      ? 'Page'
      : /^h[1-6]$/.test(tag)
        ? 'Heading'
        : (
            {
              p: 'Paragraph',
              a: 'Link',
              img: 'Image',
              svg: 'Illustration',
              button: 'Button',
              nav: 'Navigation',
              section: 'Section',
              video: 'Video',
              canvas: 'Canvas',
              header: 'Header',
              footer: 'Footer',
              span: 'Text',
              em: 'Text',
              strong: 'Text',
            } as Record<string, string>
          )[tag] || (block ? 'Block' : instance ? 'Component' : 'Element');
  const excerpt = clean(
    t.getAttribute('alt') ||
      t.getAttribute('aria-label') ||
      (t as HTMLElement).innerText ||
      t.textContent,
  );
  const pct = (v: number) =>
    Number.isFinite(v)
      ? Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000
      : 0.5;
  return {
    id: crypto.randomUUID(),
    team: true,
    body: '',
    done: false,
    page,
    element,
    instance,
    block,
    label,
    tag,
    excerpt,
    section: clean(
      t.closest('[data-layer-id]')?.querySelector('h1,h2,h3')?.textContent,
      160,
    ),
    style: [
      'font-family',
      'font-weight',
      'font-size',
      'line-height',
      'color',
      'background-color',
      'padding',
      'text-align',
      'display',
      'gap',
    ]
      .map((k) => k + ': ' + style.getPropertyValue(k))
      .join('; ')
      .slice(0, 440),
    viewport: [win.innerWidth, win.innerHeight],
    box: [
      rect.x + win.scrollX,
      rect.y + win.scrollY,
      rect.width,
      rect.height,
    ].map(Math.round),
    point: [
      pct((e.clientX - rect.left) / rect.width),
      pct((e.clientY - rect.top) / rect.height),
    ],
    revision,
  };
}
// Resolve the selected node again after design changes so a new pin captures current text and styles.
export function captureSelection(
  page: string,
  revision: number,
): Note | undefined {
  const frame = document.querySelector<HTMLIFrameElement>('.nb-frame iframe');
  const node = frame?.contentDocument?.querySelector('[data-pin-active]');
  if (!node || !frame?.contentWindow) return;
  const box = node.getBoundingClientRect();
  if (!box.width || !box.height) return;
  return describe(
    node,
    frame.contentWindow,
    { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 },
    page,
    revision,
  );
}
export function pageNote(page: string, revision: number): Note {
  const canvas = document.querySelector<HTMLIFrameElement>('.nb-frame iframe');
  const doc = canvas?.contentDocument?.documentElement;
  return {
    id: crypto.randomUUID(),
    team: true,
    body: '',
    done: false,
    page,
    element: '',
    instance: '',
    block: '',
    label: 'Whole page',
    tag: 'page',
    excerpt: '',
    section: '',
    style: '',
    viewport: [canvas?.clientWidth || 0, canvas?.clientHeight || 0],
    box: [0, 0, doc?.scrollWidth || 0, doc?.scrollHeight || 0],
    point: [0, 0],
    revision,
  };
}
function locate(doc: Document, n: Note) {
  const pick = (name: string, value: string) =>
    '[data-' + name + '="' + CSS.escape(value) + '"]';
  if (n.tag === 'page') return doc.documentElement;
  if (n.instance)
    return doc.querySelector(
      pick('design-instance', n.instance) +
        (n.block ? ' ' + pick('design-block', n.block) : ''),
    );
  if (n.element)
    return doc.querySelector(
      pick(n.element.includes(':') ? 'template-key' : 'layer-id', n.element),
    );
  return doc.documentElement;
}
export function Pins(props: Props) {
  const { ctx, page, preview, width, design, notes, active, jump } = props;
  const frame = useRef<HTMLIFrameElement>(null),
    latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const [ready, setReady] = useState(0);
  const sent = useRef<PreviewSnapshot | undefined>(undefined);
  const [loadedFrame, setLoadedFrame] = useState<HTMLIFrameElement>();
  const [annotation, setAnnotation] = useState<MenuPoint & { note: Note }>();
  const [positions, setPositions] = useState<Record<string, number[]>>({});
  const { selection, layout } = props;
  const editingCanvas = !!props.quick;
  const annotating = selection === undefined && !preview;
  useEffect(() => {
    if (!annotating || !annotation) return;
    const doc = frame.current?.contentDocument;
    const close = () => setAnnotation(undefined);
    const outside = (e: Event) => {
      if (!(e.target as Element)?.closest?.('.canvas-order')) close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
      frame.current?.contentWindow?.focus();
    };
    doc?.addEventListener('pointerdown', close, true);
    doc?.addEventListener('scroll', close, true);
    doc?.defaultView?.addEventListener('resize', close);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', escape, true);
    return () => {
      doc?.removeEventListener('pointerdown', close, true);
      doc?.removeEventListener('scroll', close, true);
      doc?.defaultView?.removeEventListener('resize', close);
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', escape, true);
    };
  }, [annotation, annotating, ready]);
  useEffect(() => {
    const doc = frame.current?.contentDocument;
    if (!doc || preview || !ready || selection === undefined) return;
    const replay = () => {
      doc
        .querySelectorAll('[data-fx]')
        .forEach((el) =>
          el.setAttribute('data-fx', el.getAttribute('data-fx')!),
        );
    };
    window.addEventListener('studio-replay', replay);
    let last: Element | null = null;
    const mark = () => {
      if (!selection) return;
      const key = CSS.escape(selection);
      const node = doc.querySelector(
        '[data-template-key="' +
          key +
          '"],[data-layer-id="' +
          key +
          '"],[data-design-instance="' +
          key +
          '"]',
      );
      if (!node || node === last) return;
      last?.removeAttribute('data-pin-active');
      last = node;
      node.setAttribute('data-pin-active', '');
      const r = node.getBoundingClientRect();
      if (r.bottom < 0 || r.top > doc.documentElement.clientHeight)
        node.scrollIntoView({ block: 'center', inline: 'nearest' });
    };
    const observer = new MutationObserver(mark);
    observer.observe(doc.body, { subtree: true, childList: true });
    mark();
    return () => {
      window.removeEventListener('studio-replay', replay);
      observer.disconnect();
      last?.removeAttribute('data-pin-active');
    };
  }, [ready, selection, preview, page]);
  const lastJump = useRef<Props['jump']>(undefined);
  useEffect(() => {
    const message = (e: MessageEvent) => {
      if (
        e.origin !== location.origin ||
        e.source !== frame.current?.contentWindow
      )
        return;
      if (e.data?.type === 'prion-preview-ready') setReady((v) => v + 1);
      if (e.data?.type === 'prion-preview-navigate' && preview)
        latest.current.onNavigate(e.data.page,typeof e.data.hash === 'string' ? e.data.hash : undefined);
      if (e.data?.type === 'prion-preview-rendered' && preview && frame.current?.contentDocument)
        latest.current.onPreviewRendered?.(frame.current.contentDocument);
    };
    window.addEventListener('message', message);
    return () => window.removeEventListener('message', message);
  }, [preview]);
  useEffect(() => {
    if (!ready) return;
    const data = {
      ...ctx.data,
      ...(layout
        ? {
            ['layout:' + page]: {
              ...ctx.data['layout:' + page],
              value: layout,
            },
          }
        : {}),
      ...(!preview
        ? { 'studio:inspect': { value: '1', version: 0, author: '' } }
        : {}),
      ...(design
        ? {
            'site:design': {
              value: JSON.stringify(design),
              version: ctx.data['site:design']?.version || 0,
              author: '',
            },
          }
        : {}),
    };
    const refresh = () => {
      const win = frame.current?.contentWindow;
      if (win)
        sent.current = sendEditorPreview(sent.current, {
          win, ready, projectId: ctx.projectId, page, data,
        });
    };
    // Refreshing the iframe during direct manipulation would replace the
    // focused node or break pointer capture. Flush the latest snapshot on exit.
    const doc=frame.current?.contentDocument;
    const active=()=>doc?.querySelector('[data-editing-text],[data-studio-drag]');
    if(!doc || !active()){refresh();return;}
    const observer=new MutationObserver(()=>{
      if(!active()){observer.disconnect();refresh();}
    });
    observer.observe(doc.body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-editing-text','data-studio-drag']});
    return ()=>observer.disconnect();
  }, [ready, ctx.data, ctx.projectId, page, design, preview, layout]);
  useEffect(() => {
    const doc = frame.current?.contentDocument,
      win = frame.current?.contentWindow;
    if (!ready || preview || !doc || !win) return;
    const style = doc.createElement('style');
    // Keep timed layers still and selectable in layout and annotation mode.
    // Preview replays the real page triggers from the beginning.
    doc.documentElement.setAttribute('data-studio-layout','');
    style.textContent =
      '[data-pin-hover]{outline:2px solid var(--studio-selection, #0871f6)!important;outline-offset:-2px!important;cursor:crosshair!important}[data-pin-active]{outline:2px solid var(--studio-selection, #0871f6)!important;outline-offset:2px!important}.ds-art-frame,.custom-html-frame{pointer-events:none!important}';
    if (editingCanvas)
      style.textContent +=
        '[data-quick-multi] [data-pin-active],[data-quick-multi] [data-pin-hover]:has([data-quick-bound]),[data-quick-bound],[data-quick-bound] [data-pin-active],[data-quick-bound] [data-pin-hover]{outline:none!important} [data-pin-hover]{cursor:move!important} [data-template-key],[data-layer-id],[data-design-block]{user-select:none}';
    if (editingCanvas) style.textContent +=
      '[data-editing-text],[data-editing-text] *{user-select:text!important;cursor:text!important} [data-editing-text]{outline:2px solid var(--studio-selection, #0871f6)!important;outline-offset:3px!important;white-space:pre-wrap!important;overflow-wrap:anywhere!important;min-width:1ch;min-height:1em} [data-editing-text] [data-formula]:hover{background:color-mix(in srgb,var(--studio-selection, #0871f6) 10%,transparent);border-radius:3px}';
    if(editingCanvas) style.textContent+='[data-inline-equation]{cursor:pointer!important;user-select:all!important} [data-editing-text] [data-inline-equation] *{user-select:none!important;cursor:pointer!important} [data-equation-selected]{background:color-mix(in srgb,var(--studio-selection, #0871f6) 13%,transparent)!important;outline:2px solid var(--studio-selection, #0871f6)!important;outline-offset:2px;border-radius:3px}';
    if (editingCanvas) style.textContent += '[data-website-tool]:hover{outline:2px solid var(--studio-selection, #0871f6);outline-offset:-2px;cursor:pointer}';
    if (editingCanvas) style.textContent += '[data-quick-bound]:not([data-editing-text]){touch-action:none}';
    style.textContent += 'html[data-motion-editing] :is([data-pin-hover],[data-pin-active]){outline:none!important}';
    doc.head.appendChild(style);
    // The canvas lives in a separate document. Only pass the temporary
    // outline color to editor overlays, never the surrounding Studio theme.
    const selectionStyle = doc.createElement('style');
    const syncSelection = () => {
      const color = getComputedStyle(document.documentElement).getPropertyValue('--studio-selection').trim();
      if (/^#[0-9a-f]{6}$/i.test(color)) {
        selectionStyle.textContent = `html[data-studio-layout]{--studio-selection:${color}}`;
      }
    };
    doc.head.appendChild(selectionStyle);
    syncSelection();
    window.addEventListener('studio-appearance-change', syncSelection);
    let hovered: Element | null = null;
    const sidebar = (e: MouseEvent) =>
      latest.current.onSidebar &&
      (e.target as Element)?.closest?.(
        '[data-index-key], .notebook-section-nav, .wiki-page-index',
      );
    const hit = (e: MouseEvent) =>
      sidebar(e) ||
      (e.target as Element)?.closest?.('svg[data-template-key]') ||
      (e.target as Element)?.closest?.(
        '[data-design-block],[data-design-instance],[data-template-key],[data-layer-id]',
      ) ||
      doc.documentElement;
    const move = (e: MouseEvent) => {
      if (e.buttons) return;
      if ((e.target as Element)?.closest?.('[data-editing-text]')) return;
      const el = hit(e);
      if (el === hovered) return;
      hovered?.removeAttribute('data-pin-hover');
      hovered = el;
      if (el !== doc.documentElement) el.setAttribute('data-pin-hover', '');
    };
    const clear = () => {
      hovered?.removeAttribute('data-pin-hover');
      hovered = null;
    };
    const click = (e: MouseEvent) => {
      if ((e.target as Element)?.closest?.('[data-editing-text]')) {
        if ((e.target as Element).closest('a')) e.preventDefault();
        return;
      }
      if(editingCanvas && (e.target as Element)?.closest?.('[data-equation-selected]')){
        e.preventDefault();
        return;
      }
      // Let the visitor's folding control work in Edit, too.
      if (
        latest.current.onSidebar &&
        (e.target as Element)?.closest?.('.wiki-page-index-head button')
      )
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!doc.querySelector('#root > *')) return;
      // The iframe suppresses navigation in Edit. Still expose the actual
      // children of a menu or an accordion so they can be edited in place.
      if (editingCanvas && e.detail < 2 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
        const summary = (e.target as Element).closest('summary[data-canvas-part], details[data-canvas-part] > summary');
        const details = summary?.closest('details');
        if (details) details.open = !details.open;
      }
      const tool = (e.target as Element)?.closest?.('[data-website-tool]')?.getAttribute('data-website-tool');
      if (editingCanvas && latest.current.onWebsite && (tool === 'Header' || tool === 'Footer' || tool === 'Sections' || tool === 'Contact' || tool === 'Collections')) {
        clear();
        latest.current.onWebsite(tool);
        return;
      }
      const link = sidebar(e);
      if (link) {
        latest.current.onSidebar?.(attr(link, 'index-key'));
        clear();
        return;
      }
      // Alt-click selects an object behind the event target in QuickEdit.
      if (latest.current.quick && e.altKey) {
        clear();
        return;
      }
      const changing =
        latest.current.quick && (e.ctrlKey || e.metaKey || e.shiftKey);
      const target = changing
        ? doc.querySelector('[data-quick-bound]')
        : hit(e);
      if (!target || doc.body.hasAttribute('data-quick-multi')) {
        clear();
        return;
      }
      latest.current.onPick(
        describe(
          target,
          win,
          e,
          page,
          latest.current.ctx.data['site:design']?.version || 0,
        ),
        attr(
          (e.target as Element).closest('[data-footer-link]'),
          'footer-link',
        ) || undefined,
      );
      clear();
    };
    // Keyboard events don't bubble out of iframes. Let the editor route
    // canvas shortcuts to the current design draft or section history.
    const shortcut = (e: KeyboardEvent) => {
      if (
        latest.current.selection === undefined ||
        e.defaultPrevented ||
        e.isComposing ||
        !(e.ctrlKey || e.metaKey) ||
        e.altKey ||
        !['z', 'y', 's'].includes(e.key.toLowerCase()) ||
        (e.target as Element)?.closest?.(
          'input,textarea,select,math-field,[contenteditable=true],[role=textbox]',
        )
      )
        return;
      const forwarded = new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: e.key,
        code: e.code,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
      });
      if (!document.body.dispatchEvent(forwarded)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    const context = (e: MouseEvent) => {
      if (
        !annotating ||
        (e.target as Element).closest(
          'input,select,textarea,[contenteditable]:not([contenteditable=false])',
        )
      )
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const revision = latest.current.ctx.data['site:design']?.version || 0;
      const target = hit(e);
      setAnnotation({
        x: e.clientX,
        y: e.clientY,
        atPointer: true,
        note:
          target === doc.documentElement
            ? pageNote(page, revision)
            : describe(target, win, e, page, revision),
      });
      clear();
    };
    doc.addEventListener('contextmenu', context, true);
    doc.addEventListener('keydown', shortcut, true);
    doc.addEventListener('pointermove', move, true);
    doc.addEventListener('click', click, true);
    doc.addEventListener('pointerleave', clear);
    return () => {
      clear();
      style.remove();
      window.removeEventListener('studio-appearance-change', syncSelection);
      selectionStyle.remove();
      doc.documentElement.removeAttribute('data-studio-layout');
      setAnnotation(undefined);
      doc.removeEventListener('contextmenu', context, true);
      doc.removeEventListener('keydown', shortcut, true);
      doc.removeEventListener('pointermove', move, true);
      doc.removeEventListener('pointerleave', clear);
      doc.removeEventListener('click', click, true);
    };
  }, [ready, preview, page, editingCanvas, annotating]);
  useEffect(() => {
    const doc = frame.current?.contentDocument,
      win = frame.current?.contentWindow;
    if (!ready || preview || !doc || !win) return;
    let highlighted: Element | null = null,
      raf = 0;
    const pins = notes.filter((n) => n.page === page && !n.done);
    if (active?.page === page && !pins.some((n) => n.id === active.id))
      pins.push(active);
    if (!pins.length && jump?.note.page !== page) {
      setPositions((old) => Object.keys(old).length ? {} : old);
      return;
    }
    const update = () => {
      raf = 0;
      const pos: Record<string, number[]> = {};
      const el = active?.page === page ? locate(doc, active) : null;
      if (el !== highlighted) {
        highlighted?.removeAttribute('data-pin-active');
        highlighted = el;
        if (el && el !== doc.documentElement)
          el.setAttribute('data-pin-active', '');
      }
      if (
        jump?.note.page === page &&
        jump !== lastJump.current &&
        doc.querySelector('#root > *')
      ) {
        if (jump.note.tag === 'page') {
          win.scrollTo(0, 0);
          lastJump.current = jump;
          return schedule();
        }
        const dest = locate(doc, jump.note);
        if (dest?.getClientRects().length) {
          lastJump.current = jump;
          dest.scrollIntoView({
            block: 'center',
            inline: 'nearest',
            behavior: 'instant',
          });
          const box = dest.getBoundingClientRect(),
            y = box.top + box.height * jump.note.point[1];
          if (y > win.innerHeight - 20 || y < 20)
            win.scrollBy(0, y - win.innerHeight / 2);
        }
      }
      for (const n of pins) {
        if (n.tag === 'page') continue;
        const r = locate(doc, n)?.getBoundingClientRect();
        if (!r || !r.width || !r.height) continue;
        const x = r.left + r.width * n.point[0],
          y = r.top + r.height * n.point[1];
        if (y >= 0 && y <= win.innerHeight && x >= 0 && x <= win.innerWidth) {
          // Offset coincident pins so every conversation remains clickable.
          const start = Math.max(16, Math.min(x, win.innerWidth - 20));
          let px = start,
            py = Math.max(16, Math.min(y, win.innerHeight - 16));
          const step = start + 96 < win.innerWidth ? 31 : -31;
          const below = py < win.innerHeight / 2;
          const prior = Object.values(pos);
          for (
            let k = 0;
            k < prior.length &&
            prior.some(
              ([a, b]) => Math.abs(a - px) < 29 && Math.abs(b - py) < 29,
            );
            k++
          ) {
            px += step;
            if (px < 16 || px > win.innerWidth - 20) {
              px = start;
              py += below ? 31 : -31;
            }
          }
          pos[n.id] = [px, py];
        }
      }
      setPositions((old) =>
        JSON.stringify(old) === JSON.stringify(pos) ? old : pos,
      );
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    const ro = new ResizeObserver(schedule);
    ro.observe(doc.documentElement);
    const mo = new MutationObserver(schedule);
    mo.observe(doc.body, { childList: true, subtree: true });
    win.addEventListener('scroll', schedule, true);
    win.addEventListener('resize', schedule);
    const timer = window.setTimeout(() => {
      if (jump?.note.page === page && jump !== lastJump.current) {
        lastJump.current = jump;
        latest.current.onMissing();
      }
    }, 3000);
    schedule();
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
      win.removeEventListener('scroll', schedule, true);
      win.removeEventListener('resize', schedule);
      highlighted?.removeAttribute('data-pin-active');
    };
  }, [page, ready, preview, notes, active, jump, width, ctx.data]);
  return (
    <div
      className="nb-frame"
      data-mobile={width === 390}
      style={width ? { maxWidth: width } : undefined}
    >
      <iframe
        ref={frame}
        title="Website canvas"
        src="/studio-preview"
        onLoad={(e) => {
          setLoadedFrame(e.currentTarget);
          setReady((v) => v + 1);
        }}
      />
      {preview&&!!ready&&loadedFrame?.contentDocument&&<VisualReview key={'check-'+ready} doc={loadedFrame.contentDocument}/>}
      {!!ready && loadedFrame && !props.arranging && (
        <Presence
          key={ready}
          frame={loadedFrame}
          ctx={ctx}
          page={page}
          selection={selection}
          block={props.selectedBlock}
          visit={props.visit}
          preview={preview}
        />
      )}
      {annotating && annotation && (
        <CanvasPopup name="Annotation actions" menu={annotation}>
          {annotation.note.tag !== 'page' && (
            <button
              type="button"
              onClick={() => {
                setAnnotation(undefined);
                props.onPick(annotation.note);
              }}
            >
              <MessageSquarePlus size={16} /> Annotate here
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setAnnotation(undefined);
              props.onPick(pageNote(page, annotation.note.revision));
            }}
          >
            <FileText size={16} /> Annotate whole page
          </button>
        </CanvasPopup>
      )}
      {!!props.quick && !!ready && loadedFrame && (
        <CanvasFontDialog>
          <QuickEdit
            key={ready}
            frame={loadedFrame}
            tools={props.quick}
            inspect={(node) => {
              const index = node.closest(
                '[data-index-key], .notebook-section-nav, .wiki-page-index, [data-page-index-sidebar]',
              );
              if (index && latest.current.onSidebar) {
                latest.current.onSidebar(attr(index, 'index-key'));
                return;
              }
              const target =
                node.closest<HTMLElement>(
                  '[data-design-block],[data-design-instance],[data-template-key],[data-layer-id]',
                ) || node;
              const r = target.getBoundingClientRect();
              latest.current.onPick(
                describe(
                  target,
                  node.ownerDocument.defaultView!,
                  { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 },
                  page,
                  latest.current.ctx.data['site:design']?.version || 0,
                ),
                attr(node.closest('[data-footer-link]'), 'footer-link') ||
                  undefined,
              );
            }}
          />
        </CanvasFontDialog>
      )}
      {!preview &&
        Object.entries(positions).map(([id, [x, y]]) => {
          const i = notes.findIndex((n) => n.id === id),
            note = notes[i] || active;
          if (!note) return null;
          return (
            <button
              key={id}
              className="nb-pin"
              data-team={note.id.startsWith('team:')}
              title={note.body || note.label}
              data-current={active?.id === id}
              style={{ left: x, top: y }}
              aria-label={i < 0 ? 'New pin' : 'Open pin ' + (i + 1)}
              onClick={() => {
                if (i >= 0) props.onOpen(note);
              }}
            >
              {i < 0 ? '+' : i + 1}
            </button>
          );
        })}
    </div>
  );
}
