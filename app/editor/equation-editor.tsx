import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { MathfieldElement } from 'mathlive';
import 'mathlive/fonts.css';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { equationSource, renderEquation } from '../equation-block';

const structures = [
  ['Fraction', '\\frac{a}{b}', '\\frac{#0}{#?}'],
  ['Power', 'x^n', '#0^{#?}'],
  ['Subscript', 'x_i', '#0_{#?}'],
  ['Root', '\\sqrt{x}', '\\sqrt{#0}'],
  ['Sum', '\\sum', '\\sum_{#?}^{#?} #0'],
  ['Integral', '\\int', '\\int_{#?}^{#?} #0\\,dx'],
  [
    'Matrix',
    '\\left(\\begin{smallmatrix}a&b\\\\c&d\\end{smallmatrix}\\right)',
    '\\begin{pmatrix}#0&#?\\\\#?&#?\\end{pmatrix}',
  ],
  ['Brackets', '(x)', '\\left(#0\\right)'],
].map(([name, sample, command]) => ({
  name,
  command,
  html: renderEquation(sample, false).html,
}));

const symbols = [
  ['Pi', '\\pi'],
  ['Theta', '\\theta'],
  ['Delta', '\\Delta'],
  ['Infinity', '\\infty'],
  ['Plus or minus', '\\pm'],
  ['Times', '\\times'],
  ['Less than or equal', '\\leq'],
  ['Arrow', '\\rightarrow'],
].map(([name, command]) => ({
  name,
  command,
  html: renderEquation(command, false).html,
}));

type Props = {
  body: string;
  caption?: string;
  canvas?: boolean;
  patch: (changes: { body?: string; caption?: string }, group: string) => void;
  onEnd: () => void;
  disabled: boolean;
};

// MathLive defers its own focus transfer for 60 ms. Delegate native focus to
// its shadow input immediately so early keys cannot go to the previous button.
function focusInput(mf: MathfieldElement | null) {
  if (mf && !mf.readOnly && document.activeElement !== mf)
    HTMLElement.prototype.focus.call(mf, { preventScroll: true });
}

export function mathSource(mf: MathfieldElement) {
  // MathLive's empty slots are editor-specific. Store portable LaTeX for KaTeX and export.
  return mf
    .getValue('latex')
    .replace(/\\placeholder(?:\[[^\]]*\])?\{[^{}]*\}/g, '\\square ');
}

export function EquationEditor(props: Props) {
  const { body, caption, patch, onEnd, disabled } = props;
  const host = useRef<HTMLDivElement>(null);
  const field = useRef<MathfieldElement | null>(null);
  const latest = useRef(props);
  const synced = useRef(body);
  const [status, setStatus] = useState<'loading' | 'ready' | 'source'>(
    'loading',
  );
  const [limit, setLimit] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { error } = renderEquation(body);

  useLayoutEffect(() => {
    latest.current = props;
    const mf = field.current;
    if (!mf) return;
    if (mf.readOnly !== disabled) mf.readOnly = disabled;
    // Do not replace live slots or move the caret on our own input events.
    if (synced.current !== body) {
      synced.current = body;
      mf.setValue(equationSource(body), { silenceNotifications: true });
      setLimit(false);
    }
  }, [props]);

  const commit = useCallback(() => {
    const mf = field.current;
    if (!mf || latest.current.disabled) return;
    const source = mathSource(mf);
    if (source.length > 12000) {
      setLimit(true);
      mf.setValue(equationSource(synced.current), {
        silenceNotifications: true,
      });
      return;
    }
    setLimit(false);
    if (source === synced.current) return;
    synced.current = source;
    latest.current.patch({ body: source }, 'body');
  }, []);

  useEffect(() => {
    let active = true;
    const target = host.current!;
    const finish = () => latest.current.onEnd();
    const localKeys = (e: KeyboardEvent) => e.stopPropagation();
    void import('mathlive')
      .then(({ MathfieldElement }) => {
        if (!active) return;
        MathfieldElement.fontsDirectory = null;
        MathfieldElement.soundsDirectory = null;
        const mf = new MathfieldElement();
        mf.mathVirtualKeyboardPolicy = 'manual';
        mf.setAttribute('aria-label', 'Equation');
        mf.setAttribute('placeholder', '\\text{Type math here}');
        mf.readOnly = latest.current.disabled;
        synced.current = latest.current.body;
        mf.setValue(equationSource(synced.current), {
          silenceNotifications: true,
        });
        target.replaceChildren(mf);
        field.current = mf;
        mf.addEventListener('input', commit);
        mf.addEventListener('blur', finish);
        mf.addEventListener('keydown', localKeys);
        if (latest.current.canvas) {
          window.mathVirtualKeyboard.container = target.closest('dialog');
          focusInput(mf);
          mf.position = -1;
        }
        setStatus('ready');
      })
      .catch(() => {
        if (active) setStatus('source');
      });
    return () => {
      active = false;
      const mf = field.current;
      if (!mf) return;
      mf.removeEventListener('input', commit);
      mf.removeEventListener('blur', finish);
      mf.removeEventListener('keydown', localKeys);
      if (latest.current.canvas) {
        window.mathVirtualKeyboard.hide();
        window.mathVirtualKeyboard.container = null;
      }
      mf.remove();
      field.current = null;
    };
  }, [commit]);

  const insert = (command: string) => {
    const mf = field.current;
    if (disabled || !mf) return;
    onEnd();
    focusInput(mf);
    mf.insert(command, {
      format: 'latex',
      selectionMode: 'placeholder',
      focus: true,
    });
    commit();
    onEnd();
  };

  return (
    <div className="equation-editor">
      <div
        ref={host}
        className="equation-field"
        onPointerDownCapture={() => focusInput(field.current)}
        hidden={status === 'source'}
      />
      {status === 'source' ? (
        <p role="status">
          Visual editing is unavailable. Edit the LaTeX below.
        </p>
      ) : (
        <>
          <p>Select math to wrap it. Press Tab to move between boxes.</p>
          {[structures, symbols].map((options, i) => (
            <div
              key={i}
              role="group"
              className={i ? 'equation-symbols' : 'equation-structures'}
              aria-label={i ? 'Symbols' : 'Math structures'}
            >
              {options.map(({ name, command, html }) => (
                <button
                  key={name}
                  type="button"
                  aria-label={name}
                  title={name}
                  disabled={disabled || status !== 'ready'}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insert(command)}
                >
                  <span
                    aria-hidden="true"
                    dangerouslySetInnerHTML={{ __html: html }}
                  />
                  {!i && name}
                </button>
              ))}
            </div>
          ))}
        </>
      )}
      {limit && (
        <p role="alert">The equation can contain up to 12,000 characters.</p>
      )}
      {error && <p role="alert">{error}</p>}
      <details
        open={status === 'source' || expanded}
        onToggle={(e) => setExpanded(e.currentTarget.open)}
      >
        <summary>LaTeX source</summary>
        <Textarea
          id={props.canvas ? undefined : 'studio-equation'}
          aria-label="LaTeX source"
          className="studio-equation-source"
          rows={4}
          maxLength={12000}
          spellCheck={false}
          disabled={disabled}
          value={body}
          onChange={(e) => patch({ body: e.target.value }, 'body')}
          onBlur={onEnd}
        />
      </details>
      {caption !== undefined && (
        <label className="studio-field" htmlFor="studio-equation-caption">
          <span>Caption (optional)</span>
          <Input
            id="studio-equation-caption"
            value={caption}
            disabled={disabled}
            maxLength={2000}
            onChange={(e) => patch({ caption: e.target.value }, 'caption')}
            onBlur={onEnd}
          />
        </label>
      )}
    </div>
  );
}
