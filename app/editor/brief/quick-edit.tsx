import { textRoot } from './canvas-prose';
import { focusLinkSettings } from '../object-link';
import { useFontOptions, useFontLabel } from '../../font-store';
import { fontKey } from '../../studio-fonts';
import { FontLibraryButton } from '../../font-library';
import { joinRuns, replaceRuns, styleAt } from '../../document/text-runs';
import {
  EquationPopup,
  anchorFor,
  inlineAt,
  type Formula,
} from '../canvas-equation';
import { CanvasTextInput, caretAtPoint } from './canvas-text-input';
import { FlipButtons } from './rotation-handle';
import { CanvasHandles, type PaintGesture } from './canvas-handles';
import { trackSelection } from './selection-tracker';
import { selectionFrame } from './transform-math';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useLayoutEffect,
} from 'react';
import {
  Crop,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Bold,
  Italic,
  Underline,
  Move,
  Pencil,
  Copy,
  ClipboardPaste,
  CopyPlus,
  Trash2,
  Ellipsis,
  Layers,
  ChevronDown,
  SlidersHorizontal,
  Scaling,
  CornerLeftUp,
  ChevronsUp,
  Link2,
  FolderOutput,
} from 'lucide-react';
import {
  type BoxGeometry,
  type Rule,
  type TextRun,
  type Look,
} from '../../document/template-design';
import { snapshot, paste, removeObjects } from './canvas-clipboard';
import { ancestors, objectName, dropTarget, reparent, staysInRegion } from './canvas-parents';
import {
  objectsAt,
  cycleAt,
  stackFor,
  applyOrder,
  type OrderAction,
} from './canvas-order';
import {
  CanvasPopup,
  OrderPanel,
  orderMenu,
  type OrderMenu,
  type MenuPoint,
} from './order-panel';
import { pictureIn } from '../picture-target';
import { MultiTools } from './multi-tools';
import { ToolPicker } from '../pickers';
import {
  GeometryFields,
  beginGesture,
  geometryPatch,
  compact,
  subjectBounds,
  translateBy,
  resizeSelection,
  excluded as skip,
} from './box-edit';

import {
  hit,
  applyBoxes,
  settings,
  selectObject,
  includeGroups,
  marquee,
  resolveHit,
  subjects,
  arrangeObjects,
  selectionUnits,
  type Hit,
  type QuickTools,
  type Arrange,
} from './canvas-selection';
export type { QuickTools } from './canvas-selection';
function color(hex: string) {
  const rgb = hex.match(/\d+/g);
  return rgb?.length
    ? '#' +
        rgb
          .slice(0, 3)
          .map((v) => Number(v).toString(16).padStart(2, '0'))
          .join('')
    : '#202030';
}
const limit = (n: number, max: number) => Math.max(5, Math.min(n, max - 5));
function textPatch(runs: TextRun[], heading?: boolean) {
  const value = joinRuns(runs);
  const overrides = runs.some((run) => run.style) ? runs : [];
  return heading
    ? { textHeading: value, headingRuns: overrides }
    : { text: value, textRuns: overrides };
}
export function QuickEdit({
  frame,
  tools,
  inspect,
}: {
  inspect: (node: HTMLElement) => void;
  frame: HTMLIFrameElement;
  tools: QuickTools;
}) {
  const menuFonts = useFontOptions();
  const fontLabel = useFontLabel();
  const [commands, menu] = useState(false);
  const [dimensions, setDimensions] = useState(false);
  const [order, openOrder] = useState<OrderMenu>();
  const [pageMenu, openPage] = useState<
    MenuPoint & { target: HTMLElement; label?: string }
  >();
  const [pending, selectAfterPaste] = useState<string>();
  const [current, show] = useState<Hit>();
  const [pinned, pin] = useState(false);
  const [extra, extend] = useState<Hit[]>([]);
  const selected = current && pinned ? [current, ...extra] : [];
  const multi = selected.length > 1;
  const [typing, type] = useState<string>();
  const initialCaret = useRef<number | undefined>(undefined);
  const [atom, selectAtom] = useState<{
    range: Formula;
    text: string;
    token: Element;
    target: Hit;
  }>();
  useLayoutEffect(() => {
    if (!atom) return;
    atom.token.setAttribute('data-equation-selected', '');
    return () => {
      atom.token.removeAttribute('data-equation-selected');
    };
  }, [atom]);
  const [formula, setFormula] = useState<{ range: Formula; text: string }>();
  const [dragging, setDragging] = useState(false);
  const renderer = useRef<PaintGesture | null>(null);
  const paint: PaintGesture = (next) => {
    setDragging(!!next);
    renderer.current?.(next);
  };
  const [locked, lock] = useState(false);
  const [barSize, measure] = useState({ width: 0, height: 0 });
  const [revision, refresh] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const latest = useRef(tools);
  latest.current = tools;
  const timer = useRef(0);
  const cancelMove = useRef<() => void>(() => {});
  const keep = () => window.clearTimeout(timer.current);
  const win = frame.contentWindow!,
    doc = frame.contentDocument!;
  const editing = typing !== undefined || !!formula;
  const saveBox = (hit: Hit, patch: BoxGeometry, reset = false) => {
    const t = latest.current;
    t.apply(
      hit.key,
      geometryPatch(hit.box, settings(hit, t).local, patch, reset),
      hit.instance,
    );
  };

  function choose(items: Hit[]) {
    selectAtom(undefined);
    keep();
    openPage(undefined);
    openOrder(undefined);
    menu(false);
    if (items.length > 1 && !multi) inspect(items[0].box);
    show(items[0]);
    extend(items.slice(1));
    pin(items.length > 0);
    if (
      items.length !== selected.length ||
      items.some((v, i) => v.box !== selected[i]?.box)
    ) {
      setDimensions(false);
      lock(items.length === 1 && !!pictureIn(items[0].box));
    }
  }
  function editAtom(item: NonNullable<typeof atom>) {
    selectAtom(undefined);
    setFormula({ range: item.range, text: item.text });
  }
  function deleteAtom(item: NonNullable<typeof atom>) {
    const t = latest.current,
      target = item.target;
    choose([]);
    if (!item.token.isConnected || hit(target.el, t)?.text !== item.text) {
      t.notify('The paragraph changed. Select the equation again.');
      return;
    }
    const saved = target.heading
      ? t.rules.get(target.key)?.headingRuns
      : settings(target, t).part?.textRuns;
    const runs =
      saved?.length && joinRuns(saved) === item.text
        ? saved
        : [{ text: item.text }];
    const next = replaceRuns(runs, item.range.start, item.range.end, []);
    t.apply(target.key, textPatch(next, target.heading), target.instance);
  }
  function pickObject(item: Hit, toggle = false) {
    const next = selectObject(
      item,
      toggle ? selected : [],
      toggle,
      latest.current,
    );
    choose(next);
    if (next.length === 1) inspect(next[0].box);
    win.focus();
  }
  function layerAction(action: OrderAction) {
    const t = latest.current;
    try {
      const design = applyOrder(
        order?.units ?? stackFor(selected, t),
        action,
        t,
      );
      if (design) t.commit(design, true);
      else
        t.notify(
          action === 'front' || action === 'forward'
            ? 'Already at the front of this frame.'
            : 'Already at the back of this frame.',
        );
    } catch (error) {
      t.notify((error as Error).message);
    }
    openOrder(undefined);
    menu(false);
    win.focus();
  }
  function selectParent(top: boolean) {
    const t = latest.current;
    const choices = ancestors(selected, t);
    const parent = top ? choices.at(-1) : choices[0];
    if (!parent) return;
    pickObject(parent);
  }
  function attach(items: Hit[], target?: Hit, delta?: BoxGeometry[]) {
    const t = latest.current;
    try {
      t.commit(reparent(items, t, target, delta), true);
      if (items.length === 1) inspect(items[0].box);
      menu(false);
      win.focus();
    } catch (error) {
      t.notify((error as Error).message);
    }
  }
  function command(action: 'copy' | 'paste' | 'duplicate' | 'delete') {
    menu(false);
    openOrder(undefined);
    openPage(undefined);
    win.focus();
    const t = latest.current;
    try {
      if (action === 'delete') {
        if (!selected.length) return;
        t.commit(removeObjects(selected, t));
        choose([]);
        t.notify('Removed from this page. Ctrl+Z to undo.');
        return;
      }
      const clip =
        action === 'paste' ? t.clipboard.current : snapshot(selected, t);
      if (!clip) return;
      if (action === 'copy') {
        const shared = t.clipboard.write(clip);
        // Only the label leaves Studio. Replace an earlier OS image, while
        // retaining the internal snapshot if clipboard access is denied.
        void navigator.clipboard?.writeText(clip.label).catch(() => {});
        t.notify(
          shared
            ? 'Copied. Paste in any Studio project or template with Ctrl+V.'
            : 'Copied in this editor only. Browser storage is unavailable.',
        );
        return;
      }
      const next = paste(clip, t, doc);
      t.commit(next.design);
      if (next.samePage) clip.count++;
      choose([]);
      selectAfterPaste(next.id);
    } catch (error) {
      t.notify((error as Error).message);
    }
  }
  // The iframe receives the design asynchronously. Select the new instances
  // only after their DOM exists, without retaining nodes across page changes.
  useEffect(() => {
    if (!pending) return;
    const select = () => {
      const layer = doc.querySelector<HTMLElement>(
        '[data-design-instance="' + pending + '"]',
      );
      if (!layer) return false;
      const items = Array.from(layer.children).flatMap(
        (el) => hit(el as HTMLElement, latest.current, true) ?? [],
      );
      if (!items.length) return false;
      const first = items[0].box;
      const r = first.getBoundingClientRect();
      if (r.bottom <= 0 || r.top >= win.innerHeight)
        first.scrollIntoView({ block: 'center', inline: 'nearest' });
      if (items.length === 1) inspect(first);
      choose(items);
      win.focus();
      selectAfterPaste(undefined);
      return true;
    };
    if (select()) return;
    const observer = new MutationObserver(() => {
      if (select()) observer.disconnect();
    });
    observer.observe(doc.body, { childList: true, subtree: true });
    const timeout = setTimeout(() => selectAfterPaste(undefined), 3000);
    return () => {
      observer.disconnect();
      clearTimeout(timeout);
    };
  }, [pending, doc]);
  function commitBoxes(items: Hit[], values: BoxGeometry[]) {
    applyBoxes(items, values, latest.current);
  }
  function openLink() {
    if (!selected.length) return;
    menu(false);
    openOrder(undefined);
    inspect(selected[0].box);
    focusLinkSettings();
  }
  function group(remove: boolean) {
    const t = latest.current;
    const { grouped, hasGroups } = selectionUnits(selected, t);
    if (selected.length < 2 || (remove ? !hasGroups : grouped)) return;
    const id = remove ? null : crypto.randomUUID();
    t.batch(
      selected.flatMap((item) => {
        const { part } = settings(item, t);
        if (remove && !part?.groupId) return [];
        return [
          {
            target: item.key,
            instance: item.instance,
            patch: { groupId: id, groupLink: part?.groupLink ? '' : undefined },
          },
        ];
      }),
    );
  }
  function arrange(action: Arrange) {
    const t = latest.current;
    commitBoxes(
      selected,
      arrangeObjects(
        action,
        subjects(selected, t),
        selectionUnits(selected, t).parts,
      ),
    );
  }
  function start(
    e: PointerEvent,
    mode: Parameters<typeof beginGesture>[1],
    item: Hit,
    items?: Hit[],
    tap?: () => void,
  ) {
    if (e.button !== 0 || !e.isPrimary) return;
    const active =
      items ??
      (pinned && current?.box === item.box
        ? selected
        : selectObject(item, [], false, latest.current));
    if (!active.length) return;
    keep();
    choose(active);
    cancelMove.current();
    let candidate: Hit | undefined;
    cancelMove.current = beginGesture(
      e,
      mode,
      subjects(active, latest.current),
      current?.box === item.box && locked,
      (r) => {
        keep();
        paint(r ? { live: r, destination: candidate } : undefined);
      },
      (values) =>
        candidate
          ? attach(active, candidate, values)
          : commitBoxes(active, values),
      (x, y, alt) => {
        candidate = alt ? undefined : dropTarget(active, latest.current, x, y);
      },
      tap,
    );
  }
  useLayoutEffect(() => {
    if (!current || !pinned || editing) return;
    const elements = [current, ...extra].map((v) => v.box);
    elements.forEach((el) => el.setAttribute('data-quick-bound', ''));
    if (multi) doc.body.setAttribute('data-quick-multi', '');
    return () => {
      elements.forEach((el) => el.removeAttribute('data-quick-bound'));
      doc.body.removeAttribute('data-quick-multi');
    };
  }, [current, extra, editing, pinned, doc]);
  // Scrolling or zooming can unmount the bar without changing the selection.
  // Observe each mounted node so positioning never reuses its old dimensions.
  const observeBar = useCallback((el: HTMLDivElement | null) => {
    bar.current = el;
    if (!el) return;
    const size = () =>
      measure((old) =>
        old.width === el.offsetWidth && old.height === el.offsetHeight
          ? old
          : { width: el.offsetWidth, height: el.offsetHeight },
      );
    const observer = new ResizeObserver(size);
    observer.observe(el);
    size();
    return () => {
      observer.disconnect();
      bar.current = null;
    };
  }, []);
  // Desktop browsers can start their own image/link drag *after* our first
  // animation frame. Keep this listener alive across the dragging state,
  // otherwise the browser sends pointercancel and the object snaps back.
  useEffect(() => {
    if (!doc || editing) return;
    const blockNativeDrag = (e: DragEvent) => {
      if (hit(e.target as HTMLElement, latest.current, true)) e.preventDefault();
    };
    doc.addEventListener('dragstart', blockNativeDrag, true);
    return () => doc.removeEventListener('dragstart', blockNativeDrag, true);
  }, [doc, editing]);
  useEffect(() => {
    if (!doc || !win || dragging || editing) return;
    const hover = (e: PointerEvent) => {
      if (
        e.buttons ||
        pageMenu ||
        pinned ||
        bar.current?.querySelector('[aria-expanded="true"]') ||
        (bar.current?.contains(document.activeElement) &&
          document.activeElement?.tagName === 'INPUT')
      )
        return;
      const next = hit(e.target as HTMLElement, latest.current);
      keep();
      if (current?.el === next?.el) return;
      timer.current = window.setTimeout(() => show(next), next ? 140 : 300);
    };
    const reset = () => choose([]);
    const context = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (
        target.closest(
          'input,select,textarea,[contenteditable]:not([contenteditable=false])',
        )
      )
        return;
      const overlay = target.ownerDocument !== doc;
      if (overlay && !target.closest('.object-bounds, .quick-bar')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const rect = frame.getBoundingClientRect();
      const x = e.clientX - (overlay ? rect.left : 0);
      const y = e.clientY - (overlay ? rect.top : 0);
      const t = latest.current;
      // Header, footer and index have dedicated inspectors. Never target
      // movable content that happens to be underneath a fixed page control.
      const region = !overlay && target.closest<HTMLElement>(skip);
      const choices = region || overlay ? [] : objectsAt(doc, x, y, t);
      if (!overlay && !choices.length) {
        reset();
        const label = !region
          ? undefined
          : region.matches('header,[data-site-header]')
            ? 'Edit header & logo'
            : region.matches('footer')
              ? 'Edit footer'
              : 'Edit sidebar';
        openPage({ x, y, atPointer: true, target, label });
        return;
      }
      const items = overlay
        ? selected.length
          ? selected
          : current
            ? selectObject(current, [], false, t)
            : []
        : choices.some((it) => selected.some((v) => v.box.contains(it.box)))
          ? selected
          : selectObject(choices[0], [], false, t);
      if (!items.length) return;
      choose(items);
      if (items.length === 1) inspect(items[0].box);
      openOrder({
        ...orderMenu(items, t, x, y, overlay ? undefined : choices),
        atPointer: true,
      });
    };
    const point = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const el = e.target as HTMLElement;
      const toggle = e.ctrlKey || e.metaKey || e.shiftKey;
      const t = latest.current;
      const next = hit(el, t, true);
      const token = el.closest('[data-inline-equation]');
      if (token && next?.text !== undefined && !toggle && !e.altKey) {
        const range = inlineAt(next.text, next.el, el, frame);
        if (range) {
          e.preventDefault();
          win.focus();
          choose([next]);
          selectAtom({ range, token, text: next.text, target: next });
          return;
        }
      }
      selectAtom(undefined);
      if (
        next &&
        !toggle &&
        (e.altKey ||
          selected.some((v) => v.box !== next.box && !v.box.contains(next.box)))
      ) {
        const choices = objectsAt(doc, e.clientX, e.clientY, t);
        const keepSelection = choices.some((it) =>
          selected.some((v) => v.box === it.box),
        );
        const choice = e.altKey ? cycleAt(choices, selected, t) : undefined;
        if (choice || keepSelection) {
          // Don't change selection until release. An Alt-drag still bypasses
          // snapping, and a covered selection can be dragged in place.
          const active = keepSelection
            ? selected
            : selectObject(next, [], false, t);
          start(e, 'move', active[0], active, () => pickObject(choice ?? next));
          return;
        }
      }
      const insideParent =
        next &&
        !toggle &&
        selected.length === 1 &&
        selected[0].box !== next.box &&
        selected[0].box.contains(next.box);
      // Keep marquee selection on blank space in the page wrapper. Drag its
      // selection frame (or use Parent) to move the whole page content.
      const onObject =
        next && ((next.key !== 'custom-content' && hit(el, t)) || selected.some((v) => v.box.contains(next.box)));
      const prior = toggle ? selected : [];
      if (
        !el.closest(skip) &&
        e.pointerType !== 'touch' &&
        (!onObject || toggle)
      ) {
        cancelMove.current();
        cancelMove.current = marquee(e, t, prior, choose);
      }
      if (!next) {
        if (!toggle) reset();
        return;
      }
      const active = selectObject(next, selected, toggle, t);
      // A selected frame can be dragged by its covered interior. A simple
      // click still drills back into the child.
      if (insideParent && e.pointerType !== 'touch') {
        start(e, 'move', selected[0], selected, () => choose(active));
        return;
      }
      const selectedTouch = e.pointerType === 'touch' && selected.some(v=>v.box === next.box);
      if (!toggle && onObject && (e.pointerType !== 'touch' || selectedTouch) && active.length)
        start(e, 'move', next, active);
      else choose(active);
    };
    const dbl = (e: MouseEvent) => {
      if (multi || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const target = e.target as HTMLElement;
      const equation = target.closest(
        '.media-equation .equation-render,.media-equation .equation-placeholder,.media-equation .equation-error',
      );
      const layer = equation?.closest<HTMLElement>('[data-layer-id]');
      if (layer && equation && latest.current.openEquation) {
        e.preventDefault();
        e.stopImmediatePropagation();
        keep();
        latest.current.openEquation(
          layer.dataset.layerId!,
          anchorFor(equation, frame),
        );
        return;
      }
      const next = hit(target, latest.current);
      const img = next && pictureIn(next.box);
      if (img && latest.current.cropImage) {
        keep();
        e.preventDefault();
        e.stopImmediatePropagation();
        latest.current.cropImage(img);
        return;
      }
      if (next?.text === undefined) return;
      keep();
      e.preventDefault();
      pin(true);
      show(next);
      const range = inlineAt(next.text, next.el, target, frame);
      selectAtom(undefined);
      if (range) setFormula({ range, text: next.text });
      else {
        initialCaret.current = caretAtPoint(textRoot(next.el), e, next.text);
        type(next.text);
      }
    };
    const reposition = () => {
      keep();
      if (pageMenu) openPage(undefined);
      if (order) openOrder(undefined);
      if (current && !pinned) show(undefined);
    };
    const hide = (e: Event) => {
      const target = e.target as Element;
      if (target.closest('.font-library')) return;
      if (!target.closest('.canvas-order,.show-order')) {
        openPage(undefined);
        openOrder(undefined);
      }
      if (
        !bar.current?.contains(target) &&
        !target.closest(
          '.studio-picker-position,.object-bounds,.canvas-rotation-handle,.multi-panel,.unified-actions,.canvas-order,.image-crop-editor',
        )
      ) {
        if (
          bar.current?.contains(document.activeElement) &&
          document.activeElement instanceof HTMLInputElement
        )
          document.activeElement.blur();
        reset();
      }
    };
    const typing = (target: EventTarget | null) =>
      (target as Element)?.closest?.(
        'input,textarea,select,math-field,[contenteditable]:not([contenteditable=false]),.studio-picker,.studio-tutorial,[role=textbox],[role=combobox]:not(.nb-pages[aria-expanded=false])',
      );
    // Handle paste when the browser supplies its data so an image copied
    // from another app always wins over an older in-editor selection.
    const pasteObjects = (e: ClipboardEvent) => {
      if (
        frame.parentElement?.querySelector('.motion-workbench') ||
        e.defaultPrevented ||
        typing(e.target) ||
        !latest.current.clipboard.current ||
        e.clipboardData?.types.includes('Files') ||
        e.clipboardData?.files.length
      )
        return;
      e.preventDefault();
      command('paste');
    };
    const keys = (e: KeyboardEvent) => {
      if (
        frame.parentElement?.querySelector('.motion-workbench') ||
        e.defaultPrevented ||
        e.isComposing ||
        typing(e.target) ||
        (e.target as Element)?.closest?.(
          '.image-crop-editor,.canvas-rotation-handle',
        )
      )
        return;
      if (atom) {
        if (['Delete', 'Backspace', 'Escape', 'Enter'].includes(e.key)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (!e.repeat) {
            if (e.key === 'Escape') reset();
            else if (e.key === 'Enter') editAtom(atom);
            else deleteAtom(atom);
          }
        }
        return;
      }
      if ((order || pageMenu) && e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        openOrder(undefined);
        openPage(undefined);
        win.focus();
        return;
      }
      if (
        (e.target as Element)?.closest?.('.canvas-order') &&
        !(e.ctrlKey || e.metaKey)
      )
        return;
      if (e.altKey) {
        if (
          e.key === 'ArrowUp' &&
          selected.length &&
          !e.ctrlKey &&
          !e.metaKey
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          selectParent(e.shiftKey);
        }
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        const key = e.key.toLowerCase();
        if (key === 'k' && !e.shiftKey &&
            (selected.length === 1 || selectionUnits(selected, latest.current).grouped)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (!e.repeat) openLink();
          return;
        }
        const right = e.code === 'BracketRight' || key === ']' || key === '}';
        if (
          selected.length &&
          (right || e.code === 'BracketLeft' || key === '[' || key === '{')
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (!e.repeat)
            layerAction(
              right
                ? e.shiftKey
                  ? 'front'
                  : 'forward'
                : e.shiftKey
                  ? 'back'
                  : 'backward',
            );
          return;
        }
        if (order) openOrder(undefined);
        if (!e.shiftKey && selected.length && (key === 'c' || key === 'd')) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (!e.repeat) command(key === 'c' ? 'copy' : 'duplicate');
          return;
        }
        if (e.key.toLowerCase() === 'g' && multi) {
          e.preventDefault();
          e.stopImmediatePropagation();
          group(e.shiftKey);
        }
        return;
      }
      if (!current || !pinned) return;
      if (e.key === 'Delete') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) command('delete');
        return;
      }
      if (e.key === 'Escape') {
        if (commands) {
          menu(false);
          return;
        }
        reset();
        return;
      }
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key))
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const step = e.shiftKey ? 10 : 1;
      commitBoxes(
        selected,
        translateBy(
          subjects(selected, latest.current),
          e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0,
          e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0,
        ),
      );
    };
    doc.addEventListener('pointermove', hover, true);
    doc.addEventListener('pointerdown', point, true);
    const host = frame.parentElement;
    host?.addEventListener('contextmenu', context, true);
    doc.addEventListener('contextmenu', context, true);
    doc.addEventListener('dblclick', dbl, true);
    doc.addEventListener('paste', pasteObjects, true);
    window.addEventListener('paste', pasteObjects, true);
    doc.addEventListener('keydown', keys, true);
    window.addEventListener('keydown', keys, true);
    win.addEventListener('scroll', reposition, true);
    win.addEventListener('resize', reposition);
    document.addEventListener('pointerdown', hide, true);
    return () => {
      keep();
      doc.removeEventListener('pointermove', hover, true);
      doc.removeEventListener('pointerdown', point, true);
      host?.removeEventListener('contextmenu', context, true);
      doc.removeEventListener('contextmenu', context, true);
      doc.removeEventListener('dblclick', dbl, true);
      doc.removeEventListener('paste', pasteObjects, true);
      window.removeEventListener('paste', pasteObjects, true);
      doc.removeEventListener('keydown', keys, true);
      window.removeEventListener('keydown', keys, true);
      win.removeEventListener('scroll', reposition, true);
      win.removeEventListener('resize', reposition);
      document.removeEventListener('pointerdown', hide, true);
    };
  }, [
    doc,
    win,
    current,
    extra,
    dragging,
    editing,
    pinned,
    locked,
    commands,
    pageMenu,
    order,
    atom,
  ]);
  // Let a modifier-click reach objects covered by the floating toolbar.
  useEffect(() => {
    const host = frame.parentElement;
    const update = (e: KeyboardEvent) => {
      host?.toggleAttribute(
        'data-selecting',
        e.shiftKey || e.ctrlKey || e.metaKey || e.altKey,
      );
    };
    const reset = () => host?.removeAttribute('data-selecting');
    for (const target of [win, window]) {
      target.addEventListener('keydown', update, true);
      target.addEventListener('keyup', update, true);
      target.addEventListener('blur', reset);
    }
    return () => {
      reset();
      for (const target of [win, window]) {
        target.removeEventListener('keydown', update, true);
        target.removeEventListener('keyup', update, true);
        target.removeEventListener('blur', reset);
      }
    };
  }, [frame, win]);
  useEffect(() => () => cancelMove.current(), []);
  useLayoutEffect(() => {
    if (!current || dragging || editing) return;
    const redraw = () => refresh((n) => n + 1);
    if (!pinned) {
      const observer = new ResizeObserver(redraw);
      observer.observe(current.box);
      return () => observer.disconnect();
    }
    const members = [current, ...extra];
    function rebind() {
      const resolved = members.flatMap(
        (v) => resolveHit(v, latest.current) ?? [],
      );
      const valid = includeGroups(resolved, latest.current);
      if (
        valid.length !== members.length ||
        valid.some((v, i) => v !== members[i])
      ) {
        choose(valid);
        return true;
      }
      return false;
    }
    return trackSelection(win, members, rebind, redraw);
  }, [current, extra, tools.draft, dragging, editing, win, pinned]);
  if (pageMenu) {
    const open = (target: HTMLElement) => {
      openPage(undefined);
      inspect(target);
    };
    return (
      <CanvasPopup name="Page actions" menu={pageMenu}>
        {pageMenu.label && (
          <button type="button" onClick={() => open(pageMenu.target)}>
            <Pencil size={16} /> {pageMenu.label}
          </button>
        )}
        <button type="button" onClick={() => open(doc.documentElement)}>
          <SlidersHorizontal size={16} /> Page settings
        </button>
        <button
          type="button"
          aria-label="Paste"
          disabled={!tools.clipboard.current}
          onClick={() => command('paste')}
        >
          <ClipboardPaste size={16} /> Paste <kbd>Ctrl+V</kbd>
        </button>
      </CanvasPopup>
    );
  }
  if (!current) return null;
  const { box, el, heading, instance, key } = current;
  const maxLength = box.dataset.canvasPart === 'nav' ||
    (heading && tools.items.some(it => it.key === key && it.footerPart)) ? 160 : heading ? 500 : 12000;
  const img = !multi && pictureIn(box);
  const boxes = subjects(multi ? selected : [current], tools);
  const bounds = subjectBounds(boxes);
  const pose =
    !multi && !boxes[0].base.rotation
      ? { rect: bounds, angle: 0 }
      : selectionFrame(boxes);
  const space = multi && dimensions
    ? {
        offsetX: Math.round(
          bounds.left -
            Math.min(
              ...boxes.map(
                (s) =>
                  s.box.getBoundingClientRect().left - (s.base.offsetX ?? 0),
              ),
            ),
        ),
        offsetY: Math.round(
          bounds.top -
            Math.min(
              ...boxes.map(
                (s) =>
                  s.box.getBoundingClientRect().top - (s.base.offsetY ?? 0),
              ),
            ),
        ),
        boxWidth: bounds.width,
        boxHeight: bounds.height,
      }
    : boxes[0].base;
  function adjust(patch: BoxGeometry, reset = false) {
    if (reset) lock(!multi && !!pictureIn(box));
    if (!multi) {
      saveBox(current!, patch, reset);
      return;
    }
    if (reset) {
      tools.batch(
        selected.map((v) => ({
          target: v.key,
          instance: v.instance,
          patch: geometryPatch(v.box, settings(v, tools).local, patch, true),
        })),
      );
      return;
    }
    if (patch.boxWidth || patch.boxHeight)
      commitBoxes(
        selected,
        resizeSelection(boxes, patch.boxWidth, patch.boxHeight),
      );
    else if ('offsetX' in patch || 'offsetY' in patch)
      commitBoxes(
        selected,
        translateBy(
          boxes,
          'offsetX' in patch ? (patch.offsetX ?? 0) - (space.offsetX ?? 0) : 0,
          'offsetY' in patch ? (patch.offsetY ?? 0) - (space.offsetY ?? 0) : 0,
        ),
      );
    else
      tools.batch(
        selected.map((v) => ({
          target: v.key,
          instance: v.instance,
          patch: geometryPatch(v.box, settings(v, tools).local, patch),
        })),
      );
  }
  const units = selectionUnits(selected, tools);
  const parents = ancestors(selected, tools);
  const canDetach = !staysInRegion(selected) && selected.some((v) =>
    v.box.parentElement?.closest(
      '[data-template-key],[data-layer-id],[data-design-block],[data-canvas-instance="flow"]',
    ),
  );
  const style = win.getComputedStyle(el);
  const text = hit(el, tools)?.text ?? current.text;
  const rect = multi || el === box ? bounds : el.getBoundingClientRect();
  const width = frame.clientWidth,
    height = frame.clientHeight;
  if (
    !dragging &&
    !editing &&
    !multi &&
    (bounds.top >= height ||
      bounds.bottom <= 0 ||
      bounds.right <= 0 ||
      bounds.left >= width)
  )
    return null;
  const patch = (v: Partial<Rule>) => tools.apply(key, v, instance);
  const format = (v: Look) =>
    patch(heading ? { headingStyle: v } : { style: v });
  const bold = Number(style.fontWeight) >= 600,
    italic = style.fontStyle === 'italic',
    underline = style.textDecorationLine.includes('underline');
  const font = fontKey(style.fontFamily) || '';
  const barWidth = barSize.width || 475;
  const barHeight = barSize.height || 42;
  const left = limit(rect.left, width - barWidth);
  // Prefer the open side of the selection so the bar doesn't cover the
  // previous or next object (especially in a stack of text blocks).
  // Measure each neighbour at most once per layout, and skip this work
  // entirely while the toolbar is hidden during a pointer gesture.
  let neighbours: DOMRect[] | undefined;
  const nearby = () => {
    if (neighbours) return neighbours;
    neighbours = [];
    const excluded = new Set<Element>([box, ...selected.map((it) => it.box)]);
    for (const sibling of box.parentElement?.children ?? []) {
      if (excluded.has(sibling)) continue;
      const r = sibling.getBoundingClientRect();
      if (r.right > left && r.left < left + barWidth) neighbours.push(r);
    }
    return neighbours;
  };
  const overlaps = (y: number) => {
    if (dragging) return 0;
    let count = 0;
    for (const r of nearby())
      if (r.bottom > y && r.top < y + barHeight) count++;
    return count;
  };
  const barGap = pinned && rect.top >= barHeight + 62 ? 54 : 8;
  const fitsAbove = rect.top >= barHeight + barGap + 5;
  const fitsBelow = rect.bottom + barHeight + 13 <= height;
  const above = fitsAbove
    ? !fitsBelow ||
      overlaps(rect.top - barHeight - barGap) <= overlaps(rect.bottom + 8)
    : !fitsBelow && rect.top > height - rect.bottom;
  let top = limit(
    above
      ? rect.top - barHeight - barGap
      : multi && rect.bottom + barHeight >= height
        ? 8
        : rect.bottom + 8,
    height - barHeight,
  );
  // Leave a nearby sibling clickable for Shift-selection at the top
  // of the canvas, where the toolbar cannot fit above the selection.
  if (pinned && !above && !multi && overlaps(top)) {
    for (const r of nearby()) {
      if (
        r.top >= rect.bottom - 1 &&
        r.bottom <= rect.bottom + 80 &&
        r.bottom + barHeight + 12 <= height &&
        overlaps(r.bottom + 8) < overlaps(top)
      )
        top = r.bottom + 8;
    }
  }
  const fontOptions = [
    {
      value: 'original',
      label: font
        ? 'Template default'
        : style.fontFamily.split(',')[0].replaceAll('"', '') ||
          'Template default',
    },
    ...menuFonts,
  ];
  const savedRuns = heading
    ? tools.rules.get(key)?.headingRuns
    : settings(current, tools).part?.textRuns;
  if (atom && atom.target.key === key && atom.token.isConnected) {
    const r = atom.token.getBoundingClientRect();
    return (
      <div
        ref={observeBar}
        className="quick-bar equation-actions"
        role="toolbar"
        aria-label="Selected equation"
        style={{
          left: limit(r.left, width - 196),
          top: limit(r.top > 52 ? r.top - 47 : r.bottom + 8, height - 42),
        }}
      >
        <button onClick={() => editAtom(atom)}>
          <Pencil size={15} /> Edit equation
        </button>
        <i />
        <button
          aria-label="Delete equation"
          title="Delete equation"
          onClick={() => deleteAtom(atom)}
        >
          <Trash2 size={16} />
        </button>
      </div>
    );
  }
  if (formula) {
    return (
      <EquationPopup
        formula={formula.range}
        text={formula.text}
        maxLength={maxLength}
        onCancel={() => setFormula(undefined)}
        onSave={(value, after) => {
          if (text !== formula.text)
            tools.notify(
              'The text changed. Reopen the equation to edit the latest version.',
            );
          else if (value !== text) {
            const { start, end } = formula.range;
            const runs =
              savedRuns?.length && joinRuns(savedRuns) === formula.text
                ? savedRuns
                : [{ text: formula.text }];
            patch(
              textPatch(
                replaceRuns(runs, start, end, [
                  {
                    text: value.slice(start, after),
                    style: styleAt(runs, start),
                  },
                ]),
                heading,
              ),
            );
          }
          setFormula(undefined);
        }}
      />
    );
  }
  if (typing !== undefined) {
    const root = textRoot(el);
    return (
      <CanvasTextInput
        root={root}
        frame={frame}
        fontOptions={fontOptions}
        channel={tools.prose}
        field={{ page: tools.page, target: key, instance, heading }}
        initialCaret={initialCaret.current}
        value={typing}
        runs={savedRuns}
        maxLength={maxLength}
        change={(next) =>
          tools.stageText(
            next
              ? { target: key, instance, patch: textPatch(next, heading) }
              : undefined,
            true,
          )
        }
        finish={(next, prior, shared) => {
          tools.stageText();
          if (next)
            tools.finishText(
              { target: key, instance, patch: textPatch(next, heading) },
              prior && textPatch(prior, heading),
              shared,
            );
          type(undefined);
        }}
      />
    );
  }
  const clipboardActions = (
    <div className="object-actions" role="group" aria-label="Clipboard">
      {(
        [
          ['copy', 'Copy', 'Ctrl+C', Copy],
          ['paste', 'Paste', 'Ctrl+V', ClipboardPaste],
          ['duplicate', 'Duplicate', 'Ctrl+D', CopyPlus],
          ['delete', 'Delete', 'Del', Trash2],
        ] as const
      ).map(([id, label, key, Icon]) => (
        <button
          type="button"
          key={id}
          aria-label={label}
          title={label + ' (' + key + ')'}
          disabled={id === 'paste' && !tools.clipboard.current}
          onClick={() => command(id)}
        >
          <Icon size={14} />
          {label}
        </button>
      ))}
    </div>
  );
  return (
    <>
      {order && pinned && !dragging && (
        <OrderPanel
          menu={order}
          tools={tools}
          clipboard={clipboardActions}
          selected={selected}
          act={layerAction}
          pick={pickObject}
        />
      )}
      {pinned && (
        <CanvasHandles
          renderer={renderer}
          paint={paint}
          selected={selected}
          boxes={boxes}
          tools={tools}
          rest={pose}
          view={new DOMRect(0, 0, width, height)}
          avoid={new DOMRect(left, top, barWidth, barHeight)}
          start={(event, mode) => start(event, mode, current)}
          commit={(changes) => commitBoxes(selected, changes)}
        />
      )}
      <div
        ref={observeBar}
        className="quick-bar"
        data-multiple={multi || undefined}
        data-compact={(pinned && !multi && !dimensions && !commands && !parents.length && !canDetach && text===undefined) || undefined}
        role="toolbar"
        aria-label="Canvas formatting"
        data-revision={revision}
        data-dragging={dragging}
        onPointerEnter={keep}
        style={{
          left,
          top,
          // Keep small selections usable when neither side fits the full bar.
          maxHeight:
            height < 440
              ? Math.min(
                  Math.max(44, height * 0.48),
                  Math.max(44, Math.max(rect.top, height - rect.bottom) - 14),
                )
              : undefined,
        }}
      >
        <div className="quick-format">
          <button
            aria-label="Move element"
            title="Drag to move or click for size and position"
            className="quick-move"
            onPointerDown={(e) => {
              e.preventDefault();
              start(e.nativeEvent, 'move', current);
            }}
            onClick={() => {
              pin(true);
              setDimensions(true);
            }}
          >
            <Move size={16} />
          </button>
          {pinned && (
            <button
              type="button"
              title="Size and position"
              className="quick-size"
              aria-label="Size and position"
              aria-pressed={dimensions}
              onClick={() => {
                menu(false);
                setDimensions(!dimensions);
              }}
            >
              <Scaling size={15} />
              {!multi && text === undefined && <span>Size</span>}
            </button>
          )}
          {pinned && (!multi || units.grouped) && (
            <button
              type="button"
              className="quick-link"
              aria-label={multi ? 'Group link settings' : 'Link settings'}
              title={multi ? 'Link this group to a page, section or URL (Ctrl+K)' : 'Link to a page, section or URL (Ctrl+K)'}
              aria-keyshortcuts="Control+k Meta+k"
              onClick={openLink}
            >
              <Link2 size={16} />
              {!multi && text === undefined && <span>Link</span>}
            </button>
          )}
          {pinned && (
            <button
              type="button"
              aria-label="Object actions"
              title="Copy, paste, duplicate or delete"
              aria-expanded={commands}
              onClick={() => {
                openOrder(undefined);
                menu(!commands);
              }}
            >
              <Ellipsis size={17} />
            </button>
          )}
          {img && tools.cropImage && (
            <button
              type="button"
              className="quick-crop"
              aria-label="Crop image"
              title="Crop image"
              onClick={() => {
                keep();
                if (!pinned) choose([current]);
                tools.cropImage?.(img);
              }}
            >
              <Crop size={16} /> Crop
            </button>
          )}
          {multi ? (
            <MultiTools
              items={selected}
              tools={tools}
              grouped={units.grouped}
              hasGroups={units.hasGroups}
              units={units.parts.length}
              group={group}
              arrange={arrange}
              clear={() => choose([])}
            />
          ) : (
            text !== undefined && (
              <>
                <button
                  title="Double-click text to edit it and format individual words"
                  aria-label="Edit text"
                  onClick={() => {
                    initialCaret.current = undefined;
                    type(text);
                  }}
                >
                  <Pencil size={15} />
                </button>
                <ToolPicker
                  name="Font family"
                  className="quick-font"
                  options={fontOptions}
                  value={font || 'original'}
                  placeholder={fontLabel(font)}
                  showLabel
                  onChange={(value) =>
                    format({ font: value === 'original' ? undefined : value })
                  }
                />
                <FontLibraryButton compact />
                <input
                  aria-label="Font size"
                  type="number"
                  min={8}
                  max={168}
                  key={style.fontSize}
                  defaultValue={Math.round(parseFloat(style.fontSize))}
                  onBlur={(e) => {
                    if (
                      e.target.valueAsNumber >= 8 &&
                      e.target.valueAsNumber <= 168
                    )
                      format({ size: Math.round(e.target.valueAsNumber) });
                    else
                      e.target.value = String(
                        Math.round(parseFloat(style.fontSize)),
                      );
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }}
                />
                <input
                  type="color"
                  aria-label="Text color"
                  value={color(style.color)}
                  onChange={(e) => format({ color: e.target.value })}
                />
                <button
                  aria-label="Bold"
                  title="Bold"
                  aria-pressed={bold}
                  onClick={() => format({ weight: bold ? 400 : 700 })}
                >
                  <Bold size={15} />
                </button>
                <button
                  aria-label="Italic"
                  title="Italic"
                  aria-pressed={italic}
                  onClick={() => format({ italic: !italic })}
                >
                  <Italic size={15} />
                </button>
                <button
                  aria-label="Underline"
                  title="Underline"
                  aria-pressed={underline}
                  onClick={() => format({ underline: !underline })}
                >
                  <Underline size={15} />
                </button>
                <i />
                {(['left', 'center', 'right'] as const).map((align, i) => {
                  const Icon = [AlignLeft, AlignCenter, AlignRight][i];
                  return (
                    <button
                      key={align}
                      title={'Align ' + align}
                      aria-label={'Align ' + align}
                      aria-pressed={style.textAlign === align}
                      onClick={() => format({ align })}
                    >
                      <Icon size={15} />
                    </button>
                  );
                })}
              </>
            )
          )}
        </div>
        {commands && pinned && clipboardActions}
        {pinned && dimensions && (
          <GeometryFields
            key={instance + ':' + key}
            value={space}
            rect={pose.rect}
            locked={locked}
            toggle={() => lock(!locked)}
            small={compact(box)}
            save={adjust}
          >
            <FlipButtons
              objects={boxes}
              commit={(changes) => commitBoxes(selected, changes)}
            />
          </GeometryFields>
        )}
        {pinned && (
          <fieldset
            className="quick-parents"
            aria-label={
              'Parent controls for ' +
              (multi
                ? units.grouped
                  ? 'group'
                  : 'selection'
                : objectName(current, tools))
            }
          >
            <button
              className="show-order"
              type="button"
              aria-label="Order"
              title="Change layer order or pick an overlapping object"
              aria-expanded={!!order}
              aria-haspopup="dialog"
              onClick={(e) => {
                if (order) {
                  openOrder(undefined);
                  return;
                }
                menu(false);
                const button = e.currentTarget.getBoundingClientRect(),
                  host = frame.getBoundingClientRect();
                const near = bar.current!.getBoundingClientRect();
                const x =
                  near.right + 280 < host.right
                    ? near.right
                    : near.left - 280 > host.left
                      ? near.left
                      : button.right;
                openOrder(
                  orderMenu(
                    selected,
                    latest.current,
                    x - host.left,
                    button.bottom - host.top,
                  ),
                );
              }}
            >
              <Layers size={14} />
              Order
              <ChevronDown size={12} />
            </button>
            {parents.length > 0 && (
              <>
                <button
                  type="button"
                  aria-label="Select parent"
                  title={
                    'Select ' + objectName(parents[0], tools) + ' (Alt+Up)'
                  }
                  onClick={() => selectParent(false)}
                >
                  <CornerLeftUp size={14} />
                  Parent
                </button>
                <button
                  type="button"
                  aria-label="Select top parent"
                  title={
                    'Select ' +
                    objectName(parents.at(-1)!, tools) +
                    ' (Alt+Shift+Up)'
                  }
                  onClick={() => selectParent(true)}
                >
                  <ChevronsUp size={15} />
                  Top parent
                </button>
              </>
            )}
            {canDetach && (
              <button
                type="button"
                aria-label="Detach from parent"
                title="Move to page level and keep the current position"
                onClick={() => attach(selected)}
              >
                <FolderOutput size={15} />
                Detach
              </button>
            )}
          </fieldset>
        )}
      </div>
    </>
  );
}
