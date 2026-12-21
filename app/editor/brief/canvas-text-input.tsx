import {
  createProse,
  frameText,
  type TextFrame,
  type TextField,
} from '../../document/shared-prose';
import { fieldKey, type LiveText } from '../../live-text';
import { useFontLabel } from '../../font-store';
import { FontLibraryButton } from '../../font-library';
import { ToolPicker } from '../pickers';
import type { TextRun, WordStyle } from '../../document/template-design';
import {
  joinRuns,
  styleAt,
  sliceRuns,
  replaceRuns,
  reconcileRuns,
} from '../../document/text-runs';
import {
  draw,
  select,
  offsets,
  serialize,
  typography,
  initialRuns,
  type SelectionOffsets,
} from './canvas-prose';
import { useLayoutEffect, useRef, useState } from 'react';
import {
  Check,
  X,
  Bold,
  Italic,
  Underline,
  RemoveFormatting,
} from 'lucide-react';
import { splitMathText } from '../../equation-block';
import {
  EquationPopup,
  inlineAt,
  insertion,
  anchorFor,
  InsertEquationButton,
  type Formula,
} from '../canvas-equation';

// DOM offsets include MathML annotations. Count each formula once using its
// original delimiters, and fall back to the end for transformed template text.
export function caretAtPoint(
  root: HTMLElement,
  event: MouseEvent,
  value: string,
) {
  const doc = root.ownerDocument;
  const point = doc.caretPositionFromPoint?.(event.clientX, event.clientY);
  const range = point
    ? doc.createRange()
    : doc.caretRangeFromPoint?.(event.clientX, event.clientY);
  if (!range) return value.length;
  if (point) range.setStart(point.offsetNode, point.offset);
  if (!root.contains(range.startContainer)) return value.length;
  const before = doc.createRange();
  before.selectNodeContents(root);
  before.setEnd(range.startContainer, range.startOffset);
  const content = before.cloneContents();
  const tokens = content.querySelectorAll('[data-inline-equation]');
  if (tokens.length) {
    const math = splitMathText(value).filter(
      (part) => part.source !== undefined,
    );
    tokens.forEach((token, index) =>
      token.replaceWith(math[index]?.text || ''),
    );
  }
  content.querySelectorAll('br').forEach((br) => br.replaceWith(' '));
  const prefix = content.textContent || '';
  return value.startsWith(prefix) ? prefix.length : value.length;
}

type State = { runs: TextRun[]; selection: SelectionOffsets };
type Actions = {
  format: (style?: WordStyle) => void;
  toggle: (key: 'weight' | 'italic' | 'underline') => void;
  finish: (cancel?: boolean) => void;
  equation: (formula?: Formula) => void;
  closeEquation: (value?: string, caret?: number) => void;
};

export function CanvasTextInput(props: {
  root: HTMLElement;
  frame: HTMLIFrameElement;
  value: string;
  runs?: TextRun[];
  initialCaret?: number;
  fontOptions: { value: string; label: string; fontFamily?: string }[];
  maxLength: number;
  change: (runs?: TextRun[]) => void;
  finish: (runs?: TextRun[], prior?: TextRun[], shared?: Set<string>) => void;
  field: TextField;
  channel?: LiveText;
}) {
  const fontLabel = useFontLabel();
  const latest = useRef(props);
  latest.current = props;
  const { root, frame, fontOptions } = props;
  const toolbar = useRef<HTMLDivElement>(null);
  const actions = useRef<Actions | null>(null);
  const [formula, show] = useState<{ formula: Formula; text: string }>();
  const [syncPaused,setSyncPaused] = useState(false);
  const [message, report] = useState('');
  const [style, display] = useState<WordStyle>({});
  useLayoutEffect(() => {
    const bar = toolbar.current!;
    const doc = root.ownerDocument,
      win = doc.defaultView!;
    const {
      value,
      runs,
      initialCaret = value.length,
      maxLength,
    } = latest.current;
    const base = typography(root);
    const original = initialRuns(root, value, runs);
    const caret = (offset: number) => ({ start: offset, end: offset });
    let state: State = { runs: original, selection: caret(initialCaret) };
    let pending: WordStyle | undefined, activeFormula: Formula | undefined;
    let ended = false,
      composing = false;
    const { channel, field } = latest.current;
    const matches = (entry: TextFrame) => fieldKey(field) === fieldKey(entry);
    const peers = Array.from(channel?.latest.values() ?? []).filter(matches);
    let overflow = false;
    const shared = createProse(original, maxLength, peers, () => {
      overflow = true;
      report('Combined edits exceed the field limit. Shorten the text or clear some formatting to continue syncing.');
    });
    const sharedTexts = new Set(peers.map(frameText));
    const lastReceived = new Map<string, string>();
    let peerFinished = false;
    let hasPeer = peers.length > 0;
    let ownChanges = false;
    const deferred = new Map<string, TextFrame>();
    state.runs = shared.runs();
    if (state.selection.end > joinRuns(state.runs).length)
      state.selection = caret(joinRuns(state.runs).length);
    const changed = () =>
      shared.hasEdits() || (peerFinished && ownChanges)
        ? state.runs
        : undefined;
    const publish = (closed = false, update = shared.snapshot()) => {
      if (!channel) return;
      channel.send({
        ...field,
        ...state.selection,
        seed: shared.seed,
        update,
        closed,
      });
    };
    function receive(id: string, frame: TextFrame) {
      if (ended || !matches(frame) || frame.seed !== shared.seed) return;
      if (composing || activeFormula) {
        deferred.set(id, frame);
        return;
      }
      hasPeer = true;
      if (frame.closed) {
        peerFinished = true;
        sharedTexts.add(frameText(frame));
      }
      if (lastReceived.get(id) === frame.update) return;
      lastReceived.set(id, frame.update);
      const before = JSON.stringify(state.runs);
      const next = shared.receive(frame, state.selection);
      if (!next) return;
      if (before === JSON.stringify(next.runs)) return;
      state = next;
      sharedTexts.add(joinRuns(state.runs));
      if (sharedTexts.size > 128)
        sharedTexts.delete(sharedTexts.values().next().value!);
      refresh(doc.activeElement === root);
      latest.current.change(changed());
      publish();
    }
    const unwatch = channel?.watch(setSyncPaused);
    const unsubscribe = channel?.subscribe(({ id, frame }) => {
      if (frame) receive(id, frame);
    });
    function flushDeferred() {
      for (const [id, frame] of deferred) receive(id, frame);
      deferred.clear();
    }
    const currentStyle = () => {
      const { start, end } = state.selection;
      return {
        ...base,
        ...(pending ??
          styleAt(state.runs, start === end ? Math.max(0, start - 1) : start)),
      };
    };
    function formulas() {
      let pos = 0,
        index = 0;
      const tokens = root.querySelectorAll('[data-formula]');
      const spans = [];
      for (const part of splitMathText(joinRuns(state.runs))) {
        const start = pos;
        pos += part.text.length;
        if (part.source !== undefined)
          spans.push({ start, end: pos, element: tokens[index++] });
      }
      return spans;
    }
    function highlight() {
      const { start, end } = state.selection;
      for (const token of formulas())
        token.element?.toggleAttribute(
          'data-equation-selected',
          start < token.end && end > token.start && start !== end,
        );
    }
    function selectFormula(event: MouseEvent) {
      if (event.button !== 0 || event.shiftKey) return;
      const target = (event.target as Element).closest('[data-formula]');
      if (!target) return;
      const token = formulas().find((t) => t.element === target);
      if (!token) return;
      event.preventDefault();
      pending = undefined;
      state = { ...state, selection: { start: token.start, end: token.end } };
      publish();
      select(root, state.selection);
      highlight();
      display(currentStyle());
    }
    function eraseFormula(backward: boolean) {
      remember();
      let { start, end } = state.selection;
      const matched = formulas().filter((t) =>
        start !== end
          ? t.start < end && start < t.end
          : backward
            ? t.end === start
            : t.start === end,
      );
      if (!matched.length) return false;
      start = Math.min(start, matched[0].start);
      end = Math.max(end, matched[matched.length - 1].end);
      pending = undefined;
      update({
        runs: replaceRuns(state.runs, start, end, []),
        selection: caret(start),
      });
      return true;
    }
    function remember() {
      if (doc.activeElement !== root || composing || activeFormula) return;
      const next = offsets(root);
      if (
        !next ||
        (next.start === state.selection.start &&
          next.end === state.selection.end &&
          !!next.backwards === !!state.selection.backwards)
      )
        return;
      pending = undefined;
      state = { ...state, selection: next };
      shared.boundary();
      publish();
      highlight();
      display(currentStyle());
    }
    function refresh(focus = true) {
      draw(root, state.runs);
      highlight();
      if (focus) select(root, state.selection);
      display(currentStyle());
    }
    function update(next: State, history = true) {
      if (joinRuns(next.runs).length > maxLength || next.runs.length > 500) {
        report(
          next.runs.length > 500
            ? 'Too many formatting changes. Clear some styles first.'
            : 'Text is too long. Shorten it before adding more.',
        );
        refresh();
        return;
      }
      if (history)
        shared.edit(state.runs, next.runs, state.selection, next.selection);
      state = next;
      ownChanges = true;
      report('');
      refresh();
      latest.current.change(changed());
      publish();
    }
    function history(forward: boolean) {
      const item = shared.history(forward, state.selection);
      if (!item) return;
      pending = undefined;
      update(item, false);
    }
    function format(patch?: WordStyle) {
      remember();
      const { start, end } = state.selection;
      if (start === end) {
        pending = patch
          ? {
              ...(pending ?? styleAt(state.runs, Math.max(0, start - 1))),
              ...patch,
            }
          : {};
        select(root, state.selection);
        display(currentStyle());
        return;
      }
      shared.boundary();
      const selected = sliceRuns(state.runs, start, end).map((run) => ({
        text: run.text,
        style: patch ? { ...run.style, ...patch } : undefined,
      }));
      update({ ...state, runs: replaceRuns(state.runs, start, end, selected) });
      shared.boundary();
    }
    function toggle(key: 'weight' | 'italic' | 'underline') {
      remember();
      const { start, end } = state.selection;
      const styles =
        start === end
          ? [currentStyle()]
          : sliceRuns(state.runs, start, end).map((r) => ({
              ...base,
              ...r.style,
            }));
      const enabled = styles.every((s) =>
        key === 'weight' ? (s.weight || 400) >= 600 : s[key],
      );
      format(
        key === 'weight'
          ? { weight: enabled ? 400 : 700 }
          : { [key]: !enabled },
      );
    }
    function finish(cancel = false) {
      if (ended) return;
      if (composing && !cancel) {
        composing = false;
        input();
      }
      flushDeferred();
      ended = true;
      const committed = changed();
      const needsRollback = peerFinished && ownChanges;
      const finalState = shared.snapshot();
      const before = shared.withoutMine();
      if (cancel) state = { runs: before, selection: caret(0) };
      publish(true, cancel ? shared.snapshot() : finalState);
      const newValue =
        committed && JSON.stringify(committed) !== JSON.stringify(before);
      // A teammate can finish and save our shared string while we are
      // still typing. If we subsequently undo to the beginning, the final
      // value must also reach the saved revision.
      const result =
        cancel || !newValue ? (needsRollback ? before : undefined) : committed;
      latest.current.finish(
        result,
        hasPeer ? before : undefined,
        hasPeer && !overflow ? sharedTexts : undefined,
      );
    }
    function equation(existing?: Formula) {
      remember();
      const { start, end } = state.selection;
      const text = joinRuns(state.runs);
      activeFormula = existing || {
        ...insertion(text, start, end, root),
        anchor: anchorFor(root, frame),
      };
      show({ formula: activeFormula, text });
    }
    function closeEquation(value?: string, after?: number) {
      if (!activeFormula) return;
      const { start, end } = activeFormula;
      activeFormula = undefined;
      show(undefined);
      if (value !== undefined && after !== undefined) {
        const style = pending ?? styleAt(state.runs, start);
        update({
          runs: replaceRuns(state.runs, start, end, [
            { text: value.slice(start, after), style },
          ]),
          selection: caret(after),
        });
      } else select(root, state.selection);
      flushDeferred();
    }
    actions.current = { format, toggle, finish, equation, closeEquation };

    function input() {
      if (composing) return;
      const text =
        root.childNodes.length === 1 && root.firstChild?.nodeName === 'BR'
          ? ''
          : serialize(root);
      const pos = offsets(root) ?? caret(text.length);
      const selection = pos.end > text.length ? caret(text.length) : pos;
      if (text === joinRuns(state.runs)) {
        refresh();
        return;
      }
      update({
        runs: reconcileRuns(state.runs, text, selection.end, pending),
        selection,
      });
    }
    function before(e: InputEvent) {
      if (composing || e.isComposing) return;
      remember();
      if (
        ['deleteContentBackward', 'deleteContentForward'].includes(
          e.inputType,
        ) &&
        eraseFormula(e.inputType === 'deleteContentBackward')
      ) {
        e.preventDefault();
        return;
      }
      if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
        e.preventDefault();
        history(e.inputType === 'historyRedo');
      } else if (
        e.inputType === 'insertParagraph' ||
        e.inputType === 'insertLineBreak'
      ) {
        e.preventDefault();
        const { start, end } = state.selection;
        update({
          runs: replaceRuns(state.runs, start, end, [
            {
              text: '\n',
              style: pending ?? styleAt(state.runs, Math.max(0, start - 1)),
            },
          ]),
          selection: caret(start + 1),
        });
      }
    }
    function keydown(e: KeyboardEvent) {
      if (e.isComposing || composing || activeFormula) return;
      const cmd = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (
        (key === 'backspace' || key === 'delete') &&
        eraseFormula(key === 'backspace')
      ) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (key === 'escape') finish(true);
      else if (cmd && key === 'enter') finish();
      else if (e.altKey && key === '=') equation();
      else if (cmd && (key === 'z' || key === 'y'))
        history(key === 'y' || e.shiftKey);
      else if (cmd && ['b', 'i', 'u'].includes(key))
        toggle(key === 'b' ? 'weight' : key === 'i' ? 'italic' : 'underline');
      else return;
      e.preventDefault();
      e.stopPropagation();
    }
    function doubleClick(e: MouseEvent) {
      const token = inlineAt(
        joinRuns(state.runs),
        root,
        e.target as Element,
        frame,
      );
      if (token) {
        e.preventDefault();
        equation(token);
      }
    }
    function copy(e: ClipboardEvent) {
      const range = offsets(root);
      if (!range || range.start === range.end || !e.clipboardData) return;
      e.preventDefault();
      e.clipboardData.setData(
        'text/plain',
        joinRuns(state.runs).slice(range.start, range.end),
      );
      if (e.type === 'cut')
        update({
          runs: replaceRuns(state.runs, range.start, range.end, []),
          selection: caret(range.start),
        });
    }
    function outside(e: PointerEvent) {
      const target = e.target as Element;
      if (
        activeFormula ||
        bar.contains(target) ||
        root.contains(target) ||
        target.closest?.('.studio-picker-position,.font-library')
      )
        return;
      finish();
    }
    function position() {
      const rect = root.getBoundingClientRect();
      const { offsetHeight: h, offsetWidth: w } = bar;
      bar.style.left =
        Math.max(5, Math.min(rect.left, frame.clientWidth - w - 5)) + 'px';
      bar.style.top =
        Math.max(
          5,
          Math.min(
            rect.top >= h + 10 ? rect.top - h - 8 : rect.bottom + 8,
            frame.clientHeight - h - 5,
          ),
        ) + 'px';
    }

    // Retain the preview's original nodes and listeners until React applies the edit.
    const children = Array.from(root.childNodes);
    const attrs = {
      contenteditable: 'plaintext-only',
      role: 'textbox',
      'aria-label': 'Edit text on canvas',
      'aria-multiline': 'true',
      'data-editing-text': '',
    };
    const saved = Object.keys(attrs).map(
      (name) => [name, root.getAttribute(name)] as const,
    );
    Object.entries(attrs).forEach(([name, v]) => root.setAttribute(name, v));
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    doc.addEventListener('selectionchange', remember, options);
    root.addEventListener('keydown', keydown, options);
    root.addEventListener('mousedown', selectFormula, options);
    root.addEventListener('dblclick', doubleClick, options);
    root.addEventListener('beforeinput', before, options);
    root.addEventListener('input', input, options);
    root.addEventListener(
      'compositionstart',
      () => {
        composing = true;
      },
      options,
    );
    root.addEventListener(
      'compositionend',
      () => {
        composing = false;
        input();
        flushDeferred();
      },
      options,
    );
    root.addEventListener('copy', copy, options);
    root.addEventListener('cut', copy, options);
    for (const d of [doc, document])
      d.addEventListener('pointerdown', outside, { ...options, capture: true });
    win.addEventListener('scroll', position, { ...options, capture: true });
    win.addEventListener('resize', position, options);
    const observer = new ResizeObserver(position);
    observer.observe(bar);
    observer.observe(root);
    refresh();
    position();
    publish();
    latest.current.change(undefined);
    return () => {
      unwatch?.();
      unsubscribe?.();
      if (!ended) {
        publish(true);
        if (!ownChanges) latest.current.finish();
      }
      shared.destroy();
      listeners.abort();
      observer.disconnect();
      root.replaceChildren(...children);
      saved.forEach(([name, v]) =>
        v === null ? root.removeAttribute(name) : root.setAttribute(name, v),
      );
      actions.current = null;
    };
  }, [root, frame]);

  return (
    <div
      ref={toolbar}
      className="quick-bar quick-input"
      role="toolbar"
      aria-label="Format selected text"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (!formula && e.key === 'Escape') actions.current?.finish(true);
      }}
    >
      <div className="quick-format">
        <ToolPicker
          name="Font family"
          className="quick-font"
          options={fontOptions}
          value={style.font || 'original'}
          placeholder={fontLabel(style.font)}
          onChange={(v) =>
            actions.current?.format({ font: v === 'original' ? undefined : v })
          }
        />
        <FontLibraryButton compact />
        <input
          aria-label="Font size"
          type="number"
          min={8}
          max={168}
          key={style.size ?? 0}
          defaultValue={style.size}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          onBlur={(e) => {
            const value = Math.round(e.target.valueAsNumber);
            if (value >= 8 && value <= 168 && value !== style.size)
              actions.current?.format({ size: value });
            else e.target.value = String(style.size ?? '');
          }}
        />
        <input
          type="color"
          aria-label="Text color"
          value={style.color || '#202030'}
          onChange={(e) => actions.current?.format({ color: e.target.value })}
        />
        {(
          [
            ['weight', 'Bold', Bold],
            ['italic', 'Italic', Italic],
            ['underline', 'Underline', Underline],
          ] as const
        ).map(([key, name, Icon]) => (
          <button
            key={key}
            aria-label={name}
            title={name + ' (Ctrl+' + name[0] + ')'}
            aria-pressed={
              key === 'weight' ? (style.weight || 400) >= 600 : !!style[key]
            }
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => actions.current?.toggle(key)}
          >
            <Icon size={15} />
          </button>
        ))}
        <button
          aria-label="Clear formatting"
          title="Clear formatting"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => actions.current?.format()}
        >
          <RemoveFormatting size={15} />
        </button>
        <i />
        <InsertEquationButton open={() => actions.current?.equation()} />
        <button
          aria-label="Cancel text edit"
          title="Cancel (Esc)"
          onClick={() => actions.current?.finish(true)}
        >
          <X size={15} />
        </button>
        <button
          title="Done (Ctrl+Enter)"
          onClick={() => actions.current?.finish()}
        >
          <Check size={15} /> Done
        </button>
      </div>
      {syncPaused && <p role="status">Live typing paused. Finish editing to save your changes.</p>}
      {message && <p role="alert">{message}</p>}
      {formula && (
        <EquationPopup
          {...formula}
          maxLength={props.maxLength}
          onCancel={() => actions.current?.closeEquation()}
          onSave={(v, pos) => actions.current?.closeEquation(v, pos)}
        />
      )}
    </div>
  );
}
