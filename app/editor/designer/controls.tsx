import { LibraryButton } from '../../media-library';
import { useFontOptions, useFontLabel } from '../../font-store';
import { FontLibraryButton } from '../../font-library';
import { joinRuns, reconcileRuns } from '../../document/text-runs';
import { useState } from 'react';
import { ToolPicker } from '../pickers';
import {
  RotateCcw,
  Upload,
  ChevronDown,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  type LucideIcon,
} from 'lucide-react';
import { bounds, type Theme, type Part } from '../../document/template-design';
import { uploadMedia } from '../../upload-media';
export const uid = () => 'item-' + crypto.randomUUID().slice(0, 12);
export function change<T extends object>(original: T, patch: Partial<T>): T {
  const next = { ...original, ...patch };
  for (const k of Object.keys(next) as (keyof T)[])
    if (next[k] === undefined) delete next[k];
  return next;
}
export function Group({
  label,
  children,
  open = true,
}: {
  label: string;
  children: React.ReactNode;
  open?: boolean;
}) {
  return (
    <details className="ds-group" open={open}>
      <summary>
        {label}
        <ChevronDown size={14} />
      </summary>
      <div>{children}</div>
    </details>
  );
}
export function Select({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: string;
  items: [string, string, LucideIcon?][];
  onChange: (v: string) => void;
}) {
  return (
    <div className="ds-control">
      <span>{label}</span>
      <ToolPicker
        className="ds-choice"
        name={label}
        value={value}
        options={items.map(([value, label, icon]) => ({ value, label, icon }))}
        showLabel
        onChange={onChange}
      />
    </div>
  );
}
export function Looks({
  style: s,
  onChange,
  global = false,
  textFirst = false,
}: {
  style: Theme;
  onChange: (s: Theme) => void;
  global?: boolean;
  textFirst?: boolean;
}) {
  const menuFonts = useFontOptions();
  const fontLabel = useFontLabel();
  function set(k: keyof Theme, value: unknown) {
    onChange(change(s, { [k]: value }));
  }
  const reset = (k: keyof Theme, label: string) => (
    <button
      type="button"
      className="ds-reset"
      title={'Reset ' + label}
      aria-label={'Reset ' + label}
      disabled={s[k] === undefined}
      onClick={() => set(k, undefined)}
    >
      <RotateCcw size={13} />
    </button>
  );
  function color(key: keyof Theme, label: string, fallback: string) {
    const value = s[key] as string | undefined;
    return (
      <div className="ds-control" key={key}>
        <label htmlFor={'ds-' + key}>{label}</label>
        <div className="ds-swatch">
          <input
            id={'ds-' + key}
            type="color"
            value={value || fallback}
            onChange={(e) => set(key, e.target.value)}
          />
          <input
            aria-label={label + ' hex'}
            key={value}
            placeholder="Inherit"
            defaultValue={value}
            maxLength={7}
            onBlur={(e) => {
              const v = e.target.value.trim().replace(/^#/, '');
              if (/^[0-9a-f]{6}$/i.test(v)) set(key, '#' + v);
              else if (!v) set(key, undefined);
              else e.target.value = value || '';
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
          {reset(key, label)}
        </div>
      </div>
    );
  }
  const number = (key: keyof Theme, label: string) => {
    const [min, max] = bounds[key];
    return (
      <div className="ds-control" key={key}>
        <label htmlFor={'ds-' + key}>{label}</label>
        <div className="ds-swatch">
          <input
            type="number"
            id={'ds-' + key}
            min={min}
            max={max}
            step={key === 'lineHeight' ? 0.1 : 1}
            placeholder="Auto"
            value={String(s[key] ?? '')}
            onChange={(e) =>
              set(
                key,
                e.target.value === '' ? undefined : e.target.valueAsNumber,
              )
            }
          />
          {reset(key, label)}
        </div>
      </div>
    );
  };
  const font = (k: 'headingFont' | 'font', label: string) => (
    <div className="ds-control">
      <span>{label}</span>
      <ToolPicker
        className="ds-choice"
        name={label}
        value={s[k] || ''}
        placeholder={fontLabel(s[k])}
        options={[{ value: '', label: 'Original' }, ...menuFonts]}
        showLabel
        onChange={(v) => set(k, v || undefined)}
      />
    </div>
  );
  const typography = (
    <Group label="Typography" open={false}>
      {global && font('headingFont', 'Headings')}
      {global && number('headingSize', 'Title size')}
      {font('font', global ? 'Body font' : 'Font')}
      <FontLibraryButton />
      {number('size', 'Text size')}
      {number('weight', 'Weight')}
      {global && number('lineHeight', 'Line height')}
      <Select
        label="Align"
        value={s.align || ''}
        items={[
          ['', 'Original', RotateCcw],
          ['left', 'Left', AlignLeft],
          ['center', 'Center', AlignCenter],
          ['right', 'Right', AlignRight],
          ['justify', 'Justified', AlignJustify],
        ]}
        onChange={(v) => set('align', v || undefined)}
      />
    </Group>
  );
  return (
    <>
      {textFirst && typography}
      <Group label="Colors" open={global}>
        {global && color('accent', 'Accent', '#225e55')}
        {color('background', 'Background', '#ffffff')}
        {global && color('heading', 'Headings', '#122d35')}
        {color('color', global ? 'Body text' : 'Text color', '#1f2937')}
        {!global && color('border', 'Border', '#d3d9e3')}
      </Group>

      {!textFirst && typography}
      <Group label="Layout & spacing" open={false}>
        {global && (
          <Select
            label="Default sidebar"
            value={s.sidebar === undefined ? '' : String(s.sidebar)}
            items={[
              ['', 'Per page'],
              ['true', 'Show'],
              ['false', 'Hide'],
            ]}
            onChange={(v) =>
              set('sidebar', v === '' ? undefined : v === 'true')
            }
          />
        )}
        {number('maxWidth', 'Max width')}
        {number('gap', 'Gap')}
        {number('padding', 'Padding')}
        {number('margin', 'Outer space')}
        {number('radius', 'Corner radius')}
        {!global && number('columns', 'Columns')}
      </Group>
    </>
  );
}
export function ContentFields({
  part,
  update,
  text,
  src,
  alt,
}: {
  part: Part;
  update: (patch: Partial<Part>) => void;
  text?: string;
  src?: string;
  alt?: string;
}) {
  const [error, setError] = useState(''),
    [loading, setLoading] = useState(false);
  if (text === undefined && src === undefined)
    return null;
  return (
    <Group label="Content">
      {text !== undefined && (
        <label className="ds-field">
          Text
          <textarea
            aria-label="Text"
            rows={3}
            maxLength={12000}
            value={part.text ?? text}
            onChange={(e) => {
              const value = e.target.value;
              const runs = part.textRuns;
              const formatted =
                runs?.length && joinRuns(runs) === (part.text ?? text);
              update(
                formatted
                  ? {
                      text: value,
                      textRuns: reconcileRuns(
                        runs,
                        value,
                        e.target.selectionEnd,
                      ),
                    }
                  : { text: value },
              );
            }}
          />
        </label>
      )}
      {src !== undefined && (
        <>
          <label className="ds-field">
            Image address
            <input
              value={part.src ?? src}
              placeholder="https://"
              onChange={(e) => update({ src: e.target.value })}
            />
          </label>
          <LibraryButton disabled={loading} kind="image" action="Use image" onUse={x=>update({src:x.url})}/>
          <label className="ds-file">
            <Upload size={14} />
            {loading ? 'Uploading…' : 'Upload image'}
            <input
              type="file"
              accept="image/*"
              disabled={loading}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setLoading(true);
                setError('');
                try {
                  const result = await uploadMedia(f, () => {});
                  update({ src: result.url });
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setLoading(false);
                }
              }}
            />
          </label>
          <label className="ds-field">
            Image description
            <input
              value={part.alt ?? alt ?? ''}
              onChange={(e) => update({ alt: e.target.value })}
            />
          </label>
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </Group>
  );
}
