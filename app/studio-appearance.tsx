'use client';
import { useEffect, useLayoutEffect, useState } from 'react';
import { Check, Monitor, Moon, Palette, RotateCcw, Sun, X } from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover';
import { appearanceKey, studioStorage } from './studio-storage';
import { normalizeHex } from './hex-color';
import {
  contrast,
  defaults,
  palette,
  readAppearance,
  type Appearance,
} from './studio-palette';
import './studio-appearance.css';

const modes = [
  ['light', 'Light', Sun],
  ['dark', 'Dark', Moon],
  ['system', 'System', Monitor],
] as const;
const colors = [
  ['Blue', defaults.accent],
  ['Sky', '#0284C7'],
  ['Teal', '#008575'],
  ['Green', '#16A34A'],
  ['Orange', '#F97316'],
  ['Rose', '#E11D48'],
  ['Pink', '#C02685'],
  ['Violet', '#7749DE'],
] as const;

function storageKey(account: string, lesson: boolean) {
  // Advanced lessons use a [user ID, course] pair for progress only.
  if (lesson) {
    try {
      const pair = JSON.parse(account);
      if (Array.isArray(pair) && typeof pair[0] === 'string')
        return appearanceKey(pair[0]);
    } catch {
      /* Older tutorials used the account ID directly. */
    }
  }
  return appearanceKey(account);
}

export function StudioAppearance({
  account = '',
  workspace = false,
  lessonAccount = false,
}: {
  account?: string;
  workspace?: boolean;
  lessonAccount?: boolean;
}) {
  const key = storageKey(account, lessonAccount);
  return <AppearancePicker key={key} preference={key} workspace={workspace} />;
}

function AppearancePicker({
  preference,
  workspace,
}: {
  preference: string;
  workspace: boolean;
}) {
  const [settings, setSettings] = useState(() =>
    readAppearance(studioStorage.getItem(preference)),
  );
  const [systemDark, setSystemDark] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches,
  );
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string>();
  const { mode, accent } = settings;
  const dark = mode === 'system' ? systemDark : mode === 'dark';
  const invalid = draft !== undefined && !normalizeHex(draft);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const follow = () => setSystemDark(media.matches);
    const sync = (event: StorageEvent) => {
      if (event.key !== preference && event.key !== null) return;
      setDraft(undefined);
      setSettings(readAppearance(event.newValue));
    };
    follow();
    media.addEventListener('change', follow);
    window.addEventListener('storage', sync);
    return () => {
      media.removeEventListener('change', follow);
      window.removeEventListener('storage', sync);
    };
  }, [preference]);

  useLayoutEffect(() => {
    // Portaled menus are siblings of the editor. Only Studio variables live
    // here. Do not set a global dark class, color-scheme or website colors.
    const root = document.documentElement;
    const values = palette(accent, dark);
    root.dataset.studioMode = dark ? 'dark' : 'light';
    for (const [name, value] of Object.entries(values))
      root.style.setProperty(name, value);
    window.dispatchEvent(new Event('studio-appearance-change'));
    return () => {
      delete root.dataset.studioMode;
      for (const name of Object.keys(values)) root.style.removeProperty(name);
    };
  }, [dark, accent]);

  function update(change: Partial<Appearance>) {
    const next = { ...settings, ...change };
    if (change.accent) setDraft(undefined);
    setSettings(next);
    studioStorage.setItem(preference, JSON.stringify(next));
  }
  function commitHex() {
    if (draft === undefined) return;
    const hex = normalizeHex(draft);
    if (hex) update({ accent: hex });
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setDraft(undefined);
      }}
    >
      <PopoverTrigger
        className={
          workspace ? 'studio-look-trigger' : 'nb-icon studio-look-trigger'
        }
        aria-label="Studio appearance"
        title="Studio appearance"
      >
        <Palette size={17} />
        {workspace && <span>Appearance</span>}
      </PopoverTrigger>
      <PopoverContent className="studio-look" align="end" sideOffset={9}>
        <div className="studio-look-title">
          <PopoverTitle>Studio appearance</PopoverTitle>
          <button
            type="button"
            aria-label="Close appearance"
            onClick={() => setOpen(false)}
          >
            <X size={17} />
          </button>
        </div>
        <fieldset className="studio-look-modes" aria-label="Color mode">
          {modes.map(([value, label, Icon]) => (
            <button
              type="button"
              key={value}
              aria-pressed={mode === value}
              onClick={() => update({ mode: value })}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </fieldset>
        <div className="studio-look-label">Accent color</div>
        <fieldset className="studio-look-colors" aria-label="Accent color">
          {colors.map(([label, color]) => (
            <button
              type="button"
              key={color}
              aria-label={label}
              title={label}
              style={{ backgroundColor: color }}
              aria-pressed={accent === color}
              onClick={() => update({ accent: color })}
            >
              {accent === color && (
                <Check
                  size={15}
                  strokeWidth={3}
                  color={contrast(color, '#ffffff') >= 3 ? 'white' : 'black'}
                />
              )}
            </button>
          ))}
        </fieldset>
        <div className="studio-look-custom">
          <div>
            <input
              type="color"
              value={accent}
              aria-label="Custom accent color"
              title="Choose custom color"
              onChange={(e) => update({ accent: e.target.value.toUpperCase() })}
            />
            <input
              type="text"
              aria-label="Accent hex code"
              spellCheck={false}
              value={draft ?? accent}
              aria-invalid={invalid}
              onBlur={commitHex}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitHex();
                if (e.key === 'Escape' && draft !== undefined) {
                  e.stopPropagation();
                  setDraft(undefined);
                }
              }}
            />
          </div>
          <button
            type="button"
            onClick={() => update(defaults)}
            title="Restore light mode and blue accent"
          >
            <RotateCcw size={14} />
            Reset
          </button>
        </div>
        {invalid && (
          <small role="alert">Enter 3 or 6 hex digits, like #075DE1.</small>
        )}
        <p>Only Studio changes. Your website keeps its colors.</p>
      </PopoverContent>
    </Popover>
  );
}
