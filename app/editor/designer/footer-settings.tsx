import { LibraryButton } from '../../media-library';
import { uploadMedia } from '../../upload-media';
import { ImagePlus, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Plus,
  RotateCcw,
  Trash2,
  AlignLeft,
  AlignCenter,
  AlignRight,
  LayoutTemplate,
  LayoutGrid,
  Rows3,
  Columns3,
} from 'lucide-react';
import { ToolPicker } from '../pickers';
import { SettingSwitch } from '../setting-switch';
import { HexColorPicker } from '../../hex-color-picker';
import { orderFooterLinks } from '../../document/footer';
import type { FooterLink, Rule } from '../../document/template-design';
import type { OutlineItem } from '../../document/template-tree';
import { change, uid } from './controls';

type Page = { slug: string; title: string };
function Reset({
  label,
  enabled,
  reset,
}: {
  label: string;
  enabled: boolean;
  reset: () => void;
}) {
  return (
    <button
      type="button"
      className="identity-reset"
      title={'Reset ' + label}
      aria-label={'Reset ' + label}
      disabled={!enabled}
      onClick={reset}
    >
      <RotateCcw size={14} />
    </button>
  );
}

export function LinkDestination({
  label,
  pages,
  page,
  footer,
  href,
  canReset,
  onChange,
  linkName,
}: {
  label: string;
  pages: Page[];
  page: string;
  footer: boolean;
  href: string;
  canReset: boolean;
  onChange: (value?: string) => void;
  linkName?: string;
}) {
  const [custom, setCustom] = useState(false);
  const options = pages.map((p) => ({
    value: p.slug === 'home' ? '/' : '/' + p.slug,
    label: p.title,
  }));
  if (footer)
    options.unshift({
      value: href === '#home' && page === 'home' ? '#home' : '#top',
      label: 'Top of page',
    });
  const external = custom || !options.some((p) => p.value === href);
  options.push({ value: 'custom', label: 'Custom address…' });
  return (
    <div className="identity-field">
      <span>{linkName ? 'Destination' : label}</span>
      <div className="identity-input">
        <ToolPicker
          showLabel
          name={label}
          className="ds-choice"
          options={options}
          value={external ? 'custom' : href}
          onChange={(url) => {
            setCustom(url === 'custom');
            if (url !== 'custom') onChange(url);
          }}
        />
        <Reset
          label={label}
          enabled={custom || canReset}
          reset={() => {
            setCustom(false);
            if (canReset) onChange();
          }}
        />
      </div>
      {external && (
        <input
          type="text"
          aria-label={
            linkName ? linkName + ' custom address' : 'Custom address'
          }
          maxLength={2048}
          value={href}
          onFocus={(e) => e.target.select()}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}

type Props = {
  pages: Page[];
  page: string;
  selected?: string;
  actions: OutlineItem[];
  root: OutlineItem;
  update: (item: OutlineItem, patch: Partial<Rule>) => void;
  at: (item: OutlineItem) => Rule | undefined;
  effective: (item: OutlineItem) => Rule | undefined;
  inherited: Map<string, Rule>;
};
type Entry = {
  key: string;
  item?: OutlineItem;
  value: FooterLink;
  local?: FooterLink;
  parent?: FooterLink;
};
function fromRule(id: string, rule?: Rule): FooterLink {
  return {
    id,
    href: rule?.href,
    text: rule?.text,
    color: rule?.style?.color,
    linkImage: rule?.linkImage,
    linkWidth: rule?.linkWidth,
    hidden: rule?.hidden,
    removed: rule?.footerRemoved,
  };
}
const layouts = [
  ['template', 'Template', LayoutTemplate],
  ['row', 'Row', Columns3],
  ['stack', 'Stack', Rows3],
  ['columns', 'Grid', LayoutGrid],
] as const;
const alignments = [
  ['start', 'Left', AlignLeft],
  ['center', 'Center', AlignCenter],
  ['end', 'Right', AlignRight],
] as const;

function FooterLayout({
  value,
  local,
  patch,
}: {
  value?: Rule;
  local?: Rule;
  patch: (r: Partial<Rule>) => void;
}) {
  const layout = value?.footerLayout || 'template';
  const alignment = value?.footerAlign || 'start';
  const measure = (
    key: 'footerGap' | 'footerPadding',
    label: string,
    base: number,
  ) => {
    const n = value?.[key] ?? base;
    return (
      <div className="identity-row identity-size">
        <span>{label}</span>
        <input
          type="range"
          aria-label={'Footer ' + label.toLowerCase()}
          value={n}
          min={0}
          max={96}
          onChange={(e) => patch({ [key]: e.target.valueAsNumber })}
        />
        <output>
          {value?.[key] === undefined &&
          (layout === 'template' || key === 'footerPadding')
            ? 'Auto'
            : n + ' px'}
        </output>
        <Reset
          label={label}
          enabled={local?.[key] !== undefined}
          reset={() => patch({ [key]: undefined })}
        />
      </div>
    );
  };
  return (
    <section className="footer-layout">
      <div className="identity-heading">
        <strong>Footer layout</strong>
        <Reset
          label="footer layout"
          enabled={
            !!(
              local?.footerLayout ||
              local?.footerAlign ||
              local?.footerGap !== undefined ||
              local?.footerPadding !== undefined
            )
          }
          reset={() =>
            patch({
              footerLayout: undefined,
              footerAlign: undefined,
              footerGap: undefined,
              footerPadding: undefined,
            })
          }
        />
      </div>
      <div
        role="group"
        className="footer-layout-options"
        aria-label="Footer layout"
      >
        {layouts.map(([mode, label, Icon]) => (
          <button
            type="button"
            key={mode}
            aria-pressed={layout === mode}
            onClick={() => patch({ footerLayout: mode })}
          >
            <Icon size={19} strokeWidth={1.6} />
            {label}
          </button>
        ))}
      </div>
      {layout !== 'template' && (
        <div className="footer-alignment">
          <span>Align</span>
          <div role="group" aria-label="Footer alignment">
            {alignments.map(([id, label, Icon]) => (
              <button
                type="button"
                key={id}
                aria-label={'Align ' + label.toLowerCase()}
                title={label}
                aria-pressed={alignment === id}
                onClick={() => patch({ footerAlign: id })}
              >
                <Icon size={15} />
              </button>
            ))}
          </div>
        </div>
      )}
      <details className="footer-spacing">
        <summary>
          Spacing
          <ChevronDown size={14} />
        </summary>
        {measure('footerGap', 'Gap', 20)}
        {measure('footerPadding', 'Padding', 32)}
      </details>
    </section>
  );
}

export function FooterSettings({
  pages,
  page,
  selected,
  actions,
  root,
  update,
  at,
  effective,
  inherited,
}: Props) {
  const current = effective(root),
    local = at(root),
    parent = inherited.get(root.key);
  const patch = (next: Partial<Rule>) => update(root, next);
  const entries: Entry[] = actions.map((item) => {
    const key = item.key;
    const value = fromRule(key, effective(item));
    return {
      key,
      item,
      value: {
        ...value,
        text: value.text ?? item.text ?? item.label,
        href: value.href ?? item.href ?? '/',
      },
      parent: fromRule(key, inherited.get(key)),
      local: fromRule(key, at(item)),
    };
  });
  for (const value of current?.footerLinks || []) {
    if (value.href === undefined || value.text === undefined) continue;
    entries.push({
      key: value.id,
      value,
      local: local?.footerLinks?.find((l) => l.id === value.id),
      parent: parent?.footerLinks?.find((l) => l.id === value.id),
    });
  }
  const rows = orderFooterLinks(
    entries.filter((row) => !row.value.removed),
    current?.footerOrder,
  );
  const removed = entries.filter((row) => row.value.removed);
  const [expanded, setExpanded] = useState<string | undefined>(
    () => rows.find((r) => r.key === selected)?.key ?? rows[0]?.key,
  );
  const [drag, setDrag] = useState<string>();
  const [drop, setDrop] = useState<string>();
  const [newId, setNewId] = useState<string>();
  function edit(row: Entry, changes: Partial<FooterLink>) {
    if (row.item) {
      const { color, removed, id, ...fields } = changes;
      update(row.item, {
        ...fields,
        ...('color' in changes ? { style: { color } } : {}),
        ...('removed' in changes ? { footerRemoved: removed } : {}),
      });
      return;
    }
    const links = [...(local?.footerLinks || [])];
    const index = links.findIndex((l) => l.id === row.key);
    const next = change<FooterLink>(row.local || { id: row.key }, changes);
    if (Object.keys(next).length === 1) {
      if (index >= 0) links.splice(index, 1);
    } else if (index >= 0) links[index] = next;
    else links.push(next);
    patch({ footerLinks: links.length ? links : undefined });
  }
  const [imageId, setImageId] = useState('');
  function add(image = false) {
    const id = uid();
    patch({
      footerLinks: [
        ...(local?.footerLinks || []),
        { id, text: image ? 'New image link' : 'New link', href: '/' },
      ],
    });
    setImageId(image ? id : '');
    setNewId(id);
    setExpanded(id);
  }
  function remove(row: Entry) {
    if (row.item || row.parent) edit(row, { removed: true });
    else {
      const links = local?.footerLinks?.filter((l) => l.id !== row.key);
      const order = local?.footerOrder?.filter((k) => k !== row.key);
      patch({
        footerLinks: links?.length ? links : undefined,
        footerOrder: order?.length ? order : undefined,
      });
    }
    if (row.key === expanded) setExpanded(undefined);
  }
  function move(start: number, end: number) {
    if (start < 0 || end < 0 || end >= rows.length || start === end) return;
    const order = rows.map((r) => r.key);
    order.splice(end, 0, ...order.splice(start, 1));
    patch({ footerOrder: order });
  }
  function iconButton(
    title: string,
    icon: ReactNode,
    action: () => void,
    disabled = false,
  ) {
    return (
      <button
        type="button"
        title={title}
        aria-label={title}
        disabled={disabled}
        onClick={action}
      >
        {icon}
      </button>
    );
  }
  return (
    <>
      <section className="footer-links">
        <div className="identity-heading">
          <strong>Footer links</strong>
          <div className="footer-actions">
            {local?.footerOrder && (
              <Reset
                label="link order"
                enabled
                reset={() => patch({ footerOrder: undefined })}
              />
            )}
          </div>
        </div>
        <div className="link-create">
          <button
            type="button"
            className="footer-add"
            onClick={() => add()}
            disabled={entries.length >= 100}
          >
            <Plus size={15} />
            Add link
          </button>
          <button
            type="button"
            className="footer-add"
            onClick={() => add(true)}
            disabled={entries.length >= 100}
          >
            <ImagePlus size={15} />
            Add image link
          </button>
        </div>
        {rows.map((row, i) => {
          const { key, value, local: own, parent: base } = row;
          const title = 'Link ' + (i + 1);
          const open = key === expanded;
          const picture = !!value.linkImage || key === imageId;
          const canReset = (field: 'href' | 'text') =>
            own?.[field] !== undefined &&
            (!!row.item || base?.[field] !== undefined);
          return (
            <div
              className="identity-action"
              key={key}
              data-expanded={open || undefined}
              data-drop={drop === key || undefined}
              onDragOver={(e) => {
                if (drag && drag !== key) {
                  e.preventDefault();
                  setDrop(key);
                }
              }}
              onDrop={(e) => {
                if (drag) {
                  e.preventDefault();
                  move(
                    rows.findIndex((r) => r.key === drag),
                    i,
                  );
                  setDrop(undefined);
                  setDrag(undefined);
                }
              }}
            >
              <div className="footer-link-row">
                <button
                  type="button"
                  aria-expanded={open}
                  className="footer-edit"
                  aria-label={'Edit ' + title}
                  title="Edit or drag to reorder"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', key);
                    e.dataTransfer.effectAllowed = 'move';
                    setDrag(key);
                  }}
                  onDragEnd={() => {
                    setDrag(undefined);
                    setDrop(undefined);
                  }}
                  onClick={() => setExpanded(open ? undefined : key)}
                >
                  <ChevronDown size={14} />
                  {picture && <ImagePlus size={14} />}
                  <span>{value.text || title}</span>
                  {value.hidden && <small>Hidden</small>}
                </button>
                {iconButton(
                  'Move ' + title + ' up',
                  <ArrowUp size={14} />,
                  () => move(i, i - 1),
                  i === 0,
                )}
                {iconButton(
                  'Move ' + title + ' down',
                  <ArrowDown size={14} />,
                  () => move(i, i + 1),
                  i === rows.length - 1,
                )}
                {iconButton('Remove ' + title, <Trash2 size={14} />, () =>
                  remove(row),
                )}
              </div>
              {open && (
                <div className="footer-link-fields">
                  <div className="footer-label">
                    <span>{picture ? 'Image description' : 'Label'}</span>
                    <label className="footer-link-visibility">
                      Show link
                      <SettingSwitch
                        label={'Show link ' + (i + 1)}
                        checked={!value.hidden}
                        onChange={(show) =>
                          edit(row, {
                            hidden:
                              !show === !!base?.hidden ? undefined : !show,
                          })
                        }
                      />
                    </label>
                  </div>
                  <fieldset disabled={value.hidden}>
                    <div className="identity-input">
                      <input
                        type="text"
                        aria-label={title + ' text'}
                        value={value.text ?? ''}
                        maxLength={row.item ? 12000 : 200}
                        autoFocus={newId === key}
                        onFocus={(e) => {
                          if (newId === key) {
                            e.target.select();
                            setNewId(undefined);
                          }
                        }}
                        onChange={(e) => edit(row, { text: e.target.value })}
                      />
                      <Reset
                        label={title + ' text'}
                        enabled={canReset('text')}
                        reset={() => edit(row, { text: undefined })}
                      />
                    </div>
                    {picture && (
                      <Picture
                        value={value}
                        change={(next) => edit(row, next)}
                      />
                    )}
                    <LinkDestination
                      label={title + ' destination'}
                      linkName={title}
                      pages={pages}
                      page={page}
                      href={value.href || ''}
                      footer
                      canReset={canReset('href')}
                      onChange={(href) => edit(row, { href })}
                    />
                    <div className="footer-actions">
                      <button
                        type="button"
                        className="footer-add"
                        onClick={() => {
                          setImageId(picture ? '' : key);
                          if (picture)
                            edit(row, {
                              linkImage: base?.linkImage ? '' : undefined,
                              linkWidth: undefined,
                            });
                        }}
                      >
                        {picture ? 'Use text instead' : 'Use an image'}
                      </button>
                      {own?.linkImage !== undefined && (
                        <Reset
                          label={title + ' image'}
                          enabled
                          reset={() => {
                            setImageId('');
                            edit(row, {
                              linkImage: undefined,
                              linkWidth: undefined,
                            });
                          }}
                        />
                      )}
                    </div>
                    {!picture && (
                      <div className="identity-row">
                        <span>Color</span>
                        <HexColorPicker
                          label={title + ' color'}
                          valueText={!value.color ? 'Template' : undefined}
                          value={value.color || '#222b35'}
                          onChange={(color) => edit(row, { color })}
                          onEnd={() => {}}
                        />
                        <Reset
                          label={title + ' color'}
                          enabled={!!own?.color}
                          reset={() => edit(row, { color: undefined })}
                        />
                      </div>
                    )}
                  </fieldset>
                </div>
              )}
            </div>
          );
        })}
        {removed.map((row) => (
          <button
            type="button"
            className="identity-restore"
            key={row.key}
            onClick={() => {
              edit(row, { removed: row.parent?.removed ? false : undefined });
              setExpanded(row.key);
            }}
          >
            <RotateCcw size={13} />
            Restore {row.value.text}
          </button>
        ))}
      </section>
      <FooterLayout value={current} local={local} patch={patch} />
    </>
  );
}

function Picture({
  value,
  change,
}: {
  value: FooterLink;
  change: (patch: Partial<FooterLink>) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const latest = useRef<typeof change | undefined>(change);
  useEffect(() => {
    latest.current = change;
    return () => {
      latest.current = undefined;
    };
  }, [change]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <div className="identity-field">
      <span>Image</span>
      <div className="footer-actions">
        {value.linkImage && (
          <img
            src={value.linkImage}
            alt=""
            width="48"
            height="36"
            style={{ objectFit: 'contain' }}
          />
        )}
        <button
          type="button"
          disabled={busy}
          className="footer-add"
          onClick={() => file.current?.click()}
        >
          <Upload size={14} />
          {busy ? 'Uploading...' : 'Upload image'}
        </button>
        <LibraryButton kind="image" disabled={busy} action="Use link image" onUse={x=>change({linkImage:x.url})}/>
        <input
          type="file"
          hidden
          ref={file}
          aria-label="Footer link image file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            setBusy(true);
            setError('');
            try {
              const media = await uploadMedia(f, () => {});
              latest.current?.({ linkImage: media.url });
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        />
      </div>
      {error && <small role="alert">{error}</small>}
      <input
        type="text"
        placeholder="Or paste an HTTPS image URL"
        aria-label="Footer image URL"
        maxLength={2048}
        value={value.linkImage || ''}
        onChange={(e) => change({ linkImage: e.target.value })}
      />
      <label className="identity-row identity-size">
        <span>Width</span>
        <input
          type="range"
          min={12}
          max={480}
          aria-label="Link image width"
          value={value.linkWidth ?? 80}
          onChange={(e) => change({ linkWidth: e.target.valueAsNumber })}
        />
        <output>{value.linkWidth ?? 80} px</output>
      </label>
    </div>
  );
}
