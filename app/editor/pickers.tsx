'use client';
import { useState } from 'react';
import { Combobox } from '@base-ui/react/combobox';
import { Select } from '@base-ui/react/select';
import {
  Check,
  ChevronDown,
  FileText,
  Home,
  ListFilter,
  Monitor,
  Search,
  Smartphone,
  Tablet,
  type LucideIcon,
} from 'lucide-react';
import type { Note } from './brief/api';

type Page = { slug: string; title: string };

export function PagePicker({
  pages,
  page,
  notes,
  disabled,
  onChange,
}: {
  pages: Page[];
  page: string;
  notes: Note[];
  disabled: boolean;
  onChange: (slug: string) => void;
}) {
  const title = (id: string) => pages.find((p) => p.slug === id)?.title || id;
  const counts = new Map<string, number>();
  for (const n of notes) counts.set(n.page, (counts.get(n.page) || 0) + 1);
  return (
    <Combobox.Root
      items={pages.map((p) => p.slug)}
      value={page}
      itemToStringLabel={title}
      disabled={disabled}
      onValueChange={(slug) => {
        if (slug) onChange(slug);
      }}
      autoHighlight
    >
      <Combobox.Trigger
        className="nb-pages"
        aria-label={'Page, ' + title(page)}
        title="Switch page"
      >
        <span>{title(page)}</span>
        <ChevronDown />
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner
          className="studio-picker-position"
          align="start"
          sideOffset={9}
        >
          <Combobox.Popup className="studio-picker studio-picker-pages">
            <div className="studio-picker-search">
              <Search size={16} />
              <Combobox.Input
                aria-label="Search pages"
                placeholder="Search pages…"
              />
            </div>
            <Combobox.Empty className="studio-picker-empty">
              No matching pages
            </Combobox.Empty>
            <Combobox.List className="studio-picker-options" aria-label="Pages">
              {(slug: string) => {
                const Icon = slug === 'home' ? Home : FileText;
                const count = counts.get(slug);
                return (
                  <Combobox.Item
                    key={slug}
                    value={slug}
                    className="studio-picker-option"
                  >
                    <Icon size={16} />
                    <span>{title(slug)}</span>
                    {count && (
                      <small aria-label={count + ' open requests'}>
                        {count}
                      </small>
                    )}
                    <Combobox.ItemIndicator>
                      <Check size={16} />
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

type Option = {
  value: string;
  label: string;
  icon?: LucideIcon;
  hint?: string;
  fontFamily?: string;
};
export function ToolPicker({
  id,
  name,
  options,
  value,
  onChange,
  className = '',
  placeholder,
  showLabel = true,
  disabled = false,
}: {
  id?: string;
  name: string;
  options: Option[];
  value: string;
  onChange: (next: string) => void;
  className?: string;
  placeholder?: string;
  showLabel?: boolean;
  disabled?: boolean;
}) {
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const dialog = trigger?.closest('dialog');
  const panel =
    trigger?.closest<HTMLElement>('.ds-scroll, .index-editor') ??
    trigger?.closest<HTMLElement>('.studio-inspector');
  const current = options.find((o) => o.value === value);
  const Icon = current?.icon || ListFilter;
  const label = current?.label ?? placeholder ?? (value || 'No options');
  return (
    <Select.Root
      items={options}
      disabled={disabled || !options.length}
      value={current ? value : null}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      <Select.Trigger
        id={id}
        className={
          showLabel ? ('studio-choice ' + className).trim() : className
        }
        data-slot={showLabel ? 'select-trigger' : undefined}
        ref={setTrigger}
        aria-label={showLabel ? name : name + ', ' + label}
        title={name + ' · ' + label}
      >
        {showLabel ? <span>{label}</span> : <Icon size={16} />}
        <ChevronDown size={13} />
      </Select.Trigger>
      <Select.Portal container={dialog ?? undefined}>
        <Select.Positioner
          className="studio-picker-position"
          alignItemWithTrigger={false}
          collisionBoundary={panel ?? undefined}
          align="end"
          sideOffset={9}
        >
          <Select.Popup
            className={
              showLabel ? 'studio-picker studio-picker-field' : 'studio-picker'
            }
          >
            <Select.List className="studio-picker-options" aria-label={name}>
              {options.map(
                ({ value, label, icon: Glyph, hint, fontFamily }) => (
                  <Select.Item
                    className="studio-picker-option"
                    key={value}
                    value={value}
                  >
                    {Glyph && <Glyph size={16} />}
                    <Select.ItemText
                      style={
                        fontFamily ? { fontFamily, fontSize: 15 } : undefined
                      }
                    >
                      {label}
                    </Select.ItemText>
                    {hint && <em>{hint}</em>}
                    <Select.ItemIndicator>
                      <Check size={16} />
                    </Select.ItemIndicator>
                  </Select.Item>
                ),
              )}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
const screens = [
  { value: '0', label: 'Desktop', icon: Monitor },
  { value: '820', label: 'Tablet', icon: Tablet, hint: '820 px' },
  { value: '390', label: 'Phone', icon: Smartphone, hint: '390 px' },
];
export function ScreenPicker({
  width,
  onChange,
}: {
  width: number;
  onChange: (width: number) => void;
}) {
  return (
    <ToolPicker
      name="Screen size"
      showLabel={false}
      className="nb-size"
      options={screens}
      value={String(width)}
      onChange={(v) => onChange(Number(v))}
    />
  );
}
