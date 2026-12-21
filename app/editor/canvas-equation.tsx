import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Sigma, Check } from 'lucide-react';
import {
  equationSource,
  renderEquation,
  splitMathText,
} from '../equation-block';
import type { MathfieldElement } from 'mathlive';
import { EquationEditor, mathSource } from './equation-editor';

export type Anchor = { left: number; top: number; bottom: number };
export type Formula = {
  start: number;
  end: number;
  source: string;
  open: string;
  close: string;
  anchor: Anchor;
  existing?: boolean;
};

export function anchorFor(el: Element, frame?: HTMLIFrameElement): Anchor {
  const r = el.getBoundingClientRect();
  const offset = frame?.getBoundingClientRect();
  return {
    left: r.left + (offset?.left || 0),
    top: r.top + (offset?.top || 0),
    bottom: r.bottom + (offset?.top || 0),
  };
}

export function inlineAt(
  text: string,
  root: Element,
  target: Element,
  frame?: HTMLIFrameElement,
) {
  const token = target.closest('[data-inline-equation]');
  if (!token || !root.contains(token)) return;
  let index = Array.from(
    root.querySelectorAll('[data-inline-equation]'),
  ).indexOf(token);
  let start = 0;
  for (const part of splitMathText(text)) {
    if (part.source !== undefined && index === 0) {
      const n = part.text.startsWith('$') && !part.display ? 1 : 2;
      return {
        start,
        end: start + part.text.length,
        source: part.source,
        existing: true,
        open: part.text.slice(0, n),
        close: part.text.slice(-n),
        anchor: anchorFor(token, frame),
      };
    }
    if (part.source !== undefined) index--;
    start += part.text.length;
  }
}

export function insertion(
  text: string,
  start: number,
  end: number,
  el: Element,
): Formula {
  return {
    start,
    end,
    source: equationSource(text.slice(start, end)),
    open: '\\(',
    close: '\\)',
    anchor: anchorFor(el),
  };
}

export function replaceFormula(text: string, formula: Formula, source: string) {
  const { start, end, open, close } = formula;
  const token = open + source + close;
  return {
    text: text.slice(0, start) + token + text.slice(end),
    caret: start + token.length,
  };
}

export function InsertEquationButton({
  open,
  disabled,
}: {
  open: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      aria-label="Insert inline equation"
      type="button"
      disabled={disabled}
      title="Insert inline equation (Alt+=)"
      onMouseDown={(e) => e.preventDefault()}
      onClick={open}
    >
      <Sigma size={16} /> Equation
    </button>
  );
}

export function EquationPopup({
  formula,
  text,
  maxLength,
  onSave,
  onCancel,
}: {
  formula: Formula;
  text: string;
  maxLength: number;
  onSave: (value: string, caret: number) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [body, setBody] = useState(formula.source);
  const inline = !!formula.open;
  const title = formula.existing ? 'Edit equation' : 'Insert equation';
  function validate(value: string) {
    const source = equationSource(value);
    const result = replaceFormula(text, formula, source);
    const tooLong = result.text.length > maxLength;
    return {
      ...result,
      tooLong,
      invalid: !source || tooLong || !!renderEquation(source).error,
    };
  }
  const { tooLong, invalid } = validate(body);
  const save = (value: string) => {
    const result = validate(value);
    if (!result.invalid) onSave(result.text, result.caret);
  };
  useLayoutEffect(() => {
    const popup = ref.current!;
    popup.showModal();
    const { left, top, bottom } = formula.anchor;
    function position() {
      const w = popup.offsetWidth,
        h = popup.offsetHeight;
      const y =
        bottom + 8 + h <= window.innerHeight - 10
          ? bottom + 8
          : top - h - 8 >= 10
            ? top - h - 8
            : (window.innerHeight - h) / 2;
      popup.style.left =
        Math.max(10, Math.min(left, window.innerWidth - w - 10)) + 'px';
      popup.style.top = Math.max(10, y) + 'px';
    }
    position();
    const observer = new ResizeObserver(position);
    observer.observe(popup);
    window.addEventListener('resize', position);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      popup.close();
    };
  }, [formula]);
  return createPortal(
    <dialog
      className="canvas-equation"
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      onKeyDownCapture={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.stopPropagation();
          e.preventDefault();
          // MathLive can deliver its final input notification after a fast
          // Ctrl+Enter. Read the live model when confirming from that field.
          const el = e.target as HTMLElement;
          save(
            el.localName === 'math-field'
              ? mathSource(el as MathfieldElement)
              : body,
          );
        }
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <header>
        <Sigma size={18} />
        {title}
      </header>
      <div className="canvas-equation-body">
        <EquationEditor
          canvas
          body={body}
          disabled={false}
          patch={({ body }) => {
            if (body !== undefined) setBody(body);
          }}
          onEnd={() => {}}
        />
        {tooLong && (
          <p role="alert">
            This {inline ? 'text' : 'equation'} exceeds the{' '}
            {maxLength.toLocaleString()} character limit.
          </p>
        )}
      </div>
      <footer>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" disabled={invalid} onClick={() => save(body)}>
          <Check size={16} />
          {formula.existing ? 'Done' : 'Insert'}
        </button>
      </footer>
    </dialog>,
    document.body,
  );
}

export function useTextareaEquation(
  input: RefObject<HTMLTextAreaElement | null>,
  value: string,
  change: (s: string) => void,
  maxLength: number,
) {
  const [formula, show] = useState<Formula>();
  function open() {
    const el = input.current;
    if (el && !el.disabled)
      show(insertion(value, el.selectionStart, el.selectionEnd, el));
  }
  return {
    open,
    popup: formula && (
      <EquationPopup
        formula={formula}
        text={value}
        maxLength={maxLength}
        onCancel={() => show(undefined)}
        onSave={(next, caret) => {
          change(next);
          show(undefined);
          requestAnimationFrame(() => {
            input.current?.focus();
            input.current?.setSelectionRange(caret, caret);
          });
        }}
      />
    ),
  };
}
