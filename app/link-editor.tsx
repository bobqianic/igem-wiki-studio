import { useId, useState } from 'react';
import { Combobox } from '@base-ui/react/combobox';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Crosshair,
  FileText,
  Globe,
  Hash,
  PanelsTopLeft,
  Search,
  Unlink2,
} from 'lucide-react';
import type { SectionLinkTarget } from './section-link-targets';
import { safeLink } from './link-url';
import './link-editor.css';

type Option = {
  value: string;
  label: string;
  hint?: string;
  primary?: boolean;
};
function sectionOptions(targets: SectionLinkTarget[]): Option[] {
  const totals = new Map<string, number>();
  const indices = new Map<string, number>();
  for (const { label } of targets)
    totals.set(label, (totals.get(label) ?? 0) + 1);
  return targets.map(({ anchor, label, primary }) => {
    const number = (indices.get(label) ?? 0) + 1;
    indices.set(label, number);
    return {
      value: anchor,
      primary,
      label: totals.get(label)! > 1 ? label + ' · ' + number : label,
    };
  });
}
type Mode = 'page' | 'section' | 'url';
const destinations = [
  ['page', 'Page', FileText],
  ['section', 'Section', Hash],
  ['url', 'URL', Globe],
] as const;

function DestinationPicker({
  name,
  value,
  options,
  disabled,
  onChange,
  section = false,
}: {
  name: string;
  value: string;
  options: Option[];
  disabled: boolean;
  onChange: (value: string) => void;
  section?: boolean;
}) {
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const items = new Map(options.map((o) => [o.value, o]));
  const selected = items.get(value);
  const noun = section ? 'section' : 'page';
  const text = selected?.label ?? 'Choose a ' + noun;
  const dialog = trigger?.closest('dialog');
  return (
    <Combobox.Root
      items={options.map((o) => o.value)}
      value={selected?.value ?? null}
      itemToStringLabel={(v: string) => items.get(v)?.label || ''}
      disabled={disabled || !options.length}
      autoHighlight
      onValueChange={(v) => {
        if (v && items.has(v)) onChange(v);
      }}
    >
      <Combobox.Trigger
        className="studio-choice"
        data-slot="select-trigger"
        ref={setTrigger}
        aria-label={name}
        title={text}
        data-placeholder={!selected || undefined}
      >
        <span>{text}</span>
        {selected?.hint === 'This page' && <small>This page</small>}
        <ChevronDown size={15} />
      </Combobox.Trigger>
      <Combobox.Portal container={dialog ?? undefined}>
        <Combobox.Positioner
          className="studio-picker-position"
          sideOffset={5}
          align="start"
        >
          <Combobox.Popup className="studio-picker studio-picker-field destination-list">
            <div className="studio-picker-search">
              <Search size={15} />
              <Combobox.Input
                aria-label={'Search ' + noun + 's'}
                placeholder={'Search ' + noun + 's…'}
              />
            </div>
            <Combobox.Empty className="studio-picker-empty">
              No matching {noun}s
            </Combobox.Empty>
            <Combobox.List className="studio-picker-options" aria-label={name}>
              {(v: string) => {
                const option = items.get(v)!;
                return (
                  <Combobox.Item
                    key={v}
                    value={v}
                    className="studio-picker-option"
                  >
                    {option.primary ? (
                      <PanelsTopLeft size={14} />
                    ) : section ? (
                      <Hash size={14} />
                    ) : (
                      <FileText size={14} />
                    )}
                    <span>{option.label}</span>
                    {option.hint && <em>{option.hint}</em>}
                    <Combobox.ItemIndicator>
                      <Check size={15} />
                    </Combobox.ItemIndicator>
                  </Combobox.Item>
                );
              }}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}

export function LinkEditor({
  value,
  onChange,
  pages,
  currentPage,
  disabled = false,
  label = 'Link to',
  optional = true,
  sections,
  onShow,
  onPending,
}: {
  value: string;
  onChange: (value: string) => void;
  pages: [string, string][];
  currentPage?: string;
  disabled?: boolean;
  label?: string;
  optional?: boolean;
  sections?: (href: string) => SectionLinkTarget[];
  onShow?: (anchor: string) => void;
  onPending?: (pending: boolean) => void;
}) {
  const id = useId();
  const here =
    currentPage && (currentPage === 'home' ? '/' : '/' + currentPage);
  const [path, fragment] = value.split('#');
  const savedPage = pages.find(
    ([p]) => p === (path || (fragment && here)),
  )?.[0];
  const canPick = !!pages.length;
  const canJump = !!sections && canPick;
  const savedMode: Mode =
    savedPage && fragment && canJump && /^(section|citation)-/.test(fragment)
      ? 'section'
      : (savedPage && !fragment) || (!value && canPick)
        ? 'page'
        : 'url';
  const defaultPage =
    savedPage || pages.find(([p]) => p === here)?.[0] || pages[0]?.[0] || '';
  const [mode, setMode] = useState<Mode>(savedMode);
  const [page, setPage] = useState(defaultPage);
  const [url, setUrl] = useState(value);
  const [error, setError] = useState('');
  const [sourceValue, setSourceValue] = useState(value);
  if (sourceValue !== value) {
    setSourceValue(value);
    setMode(savedMode);
    setPage(defaultPage);
    setUrl(value);
    setError('');
  }

  const pageOptions = pages
    .map(([value, label]) => ({
      value,
      label,
      hint: value === here ? 'This page' : undefined,
    }))
    .sort((a, b) => Number(b.value === here) - Number(a.value === here));
  const targets = mode === 'section' && canJump && page ? sections(page) : [];
  const selected =
    page === savedPage && savedMode === 'section' ? fragment : '';
  const missing = !!selected && !targets.some((t) => t.anchor === selected);
  const pending =
    mode !== savedMode || (mode === 'section' && page !== savedPage);
  const changed = url.trim() !== value;
  function save(next: string) {
    if (disabled) return;
    if ((!optional || next) && !safeLink(next)) {
      setError(
        'Use a web address starting with https:// or http://, a mailto: or tel: link, or a site path.',
      );
      return;
    }
    setError('');
    setUrl(next);
    onPending?.(false);
    if (next !== value) onChange(next);
    else setMode(savedMode);
  }
  function switchTo(next: Mode) {
    setError('');
    setMode(next);
    setPage(defaultPage);
    setUrl(value);
    onPending?.(next !== savedMode);
  }
  return (
    <div className="studio-link-editor" role="group" aria-label={label}>
      <div className="link-heading">
        <span>{label}</span>
        {value && (pending || (mode === 'url' && changed)) ? (
          <button
            type="button"
            className="link-quiet link-cancel"
            title="Keep current link"
            disabled={disabled}
            onClick={() => switchTo(savedMode)}
          >
            Cancel
          </button>
        ) : (
          optional &&
          value && (
            <button
              type="button"
              className="link-quiet"
              aria-label="Remove link"
              title="Remove link"
              disabled={disabled}
              onClick={() => save('')}
            >
              <Unlink2 size={14} />
              Remove
            </button>
          )
        )}
      </div>
      {canPick && (
        <div className="link-modes" role="group" aria-label="Destination type">
          {destinations.map(([kind, name, Icon]) =>
            kind === 'section' && !canJump ? null : (
              <button
                key={kind}
                type="button"
                aria-pressed={mode === kind}
                disabled={disabled}
                onClick={() => {
                  if (kind !== mode) switchTo(kind);
                }}
              >
                <Icon size={15} />
                {name}
              </button>
            ),
          )}
        </div>
      )}
      {mode === 'page' && (
        <DestinationPicker
          name="Choose a website page"
          disabled={disabled}
          value={savedMode === 'page' ? savedPage || '' : ''}
          options={pageOptions}
          onChange={save}
        />
      )}
      {mode === 'section' && (
        <>
          {pages.length > 1 && (
            <div className="link-field">
              <span>Page</span>
              <DestinationPicker
                name="Choose a website page"
                value={page}
                options={pageOptions}
                disabled={disabled}
                onChange={(p) => {
                  setPage(p);
                  setError('');
                  onPending?.(savedMode !== 'section' || p !== savedPage);
                }}
              />
            </div>
          )}
          <div className="link-field">
            <span>
              {pages.length === 1 && page === here
                ? 'Section on this page'
                : 'Jump to section'}
            </span>
            {targets.length > 0 && (
              <DestinationPicker
                key={page}
                name="Choose a page section"
                value={selected}
                disabled={disabled}
                section
                options={sectionOptions(targets)}
                onChange={(anchor) => save(page + '#' + anchor)}
              />
            )}
            {missing ? (
              <small role="alert">
                The linked section is hidden or missing. Choose a new
                destination.
              </small>
            ) : (
              !targets.length && (
                <small>
                  No sections on this page yet. Add a section or a heading
                  first.
                </small>
              )
            )}
          </div>
          {onShow && page === here && !!selected && !missing && (
            <button
              type="button"
              className="link-show"
              disabled={disabled}
              onClick={() => onShow(selected)}
            >
              <Crosshair size={15} /> Show on canvas
            </button>
          )}
        </>
      )}
      {mode === 'url' && (
        <div className="link-field">
          <div className="link-address">
            <input
              id={id}
              type="text"
              aria-label={label}
              autoComplete="off"
              spellCheck={false}
              value={url}
              maxLength={2048}
              disabled={disabled}
              placeholder="https://example.org"
              aria-invalid={!!error}
              onFocus={(e) => {
                if (savedMode !== 'url' && !changed) e.currentTarget.select();
              }}
              onChange={(e) => {
                setUrl(e.target.value);
                setError('');
                onPending?.(
                  savedMode !== 'url' || e.target.value.trim() !== value,
                );
              }}
              onBlur={(e) => {
                if (
                  changed &&
                  url.trim() &&
                  !e.currentTarget
                    .closest('.studio-link-editor')
                    ?.contains(e.relatedTarget as Node | null)
                )
                  save(url.trim());
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  save(url.trim());
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  switchTo(savedMode);
                }
              }}
            />
            {changed && !!url.trim() && (
              <button
                type="button"
                aria-label="Apply link"
                title="Apply link"
                disabled={disabled}
                onClick={() => save(url.trim())}
              >
                <Check size={16} />
              </button>
            )}
          </div>
          {savedMode === 'url' &&
            value &&
            !changed &&
            /^https?:\/\//i.test(value) &&
            safeLink(value) && (
              <a
                className="link-external"
                href={value}
                target="_blank"
                rel="noopener noreferrer"
                title={value}
              >
                <ArrowUpRight size={14} />
                <span>Open {new URL(value).hostname}</span>
              </a>
            )}
        </div>
      )}
      {error && (
        <small className="link-error" role="alert">
          {error}
        </small>
      )}
    </div>
  );
}
