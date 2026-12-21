import { LibraryButton } from '../../media-library';
import { HeaderSettings } from './header-settings';
import { LinkDestination, FooterSettings } from './footer-settings';
import { SettingSwitch } from '../setting-switch';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Image as Photo, RotateCcw, Upload } from 'lucide-react';
import { HexColorPicker } from '../../hex-color-picker';
import { uploadMedia } from '../../upload-media';
import { templateOutline } from '../../document/template-outline';
import {
  type Design,
  type Rule,
  type Look,
  pageRules,
  matchesScope,
  scopePriority,
} from '../../document/template-design';
import type { OutlineItem } from '../../document/template-tree';
import { Group, change } from './controls';

type Props = {
  data: Parameters<typeof templateOutline>[0];
  items: OutlineItem[];
  pages: { slug: string; title: string }[];
  page: string;
  scope: string;
  design: Design;
  edit: (d: Design) => void;
  footer?: boolean;
  selected?: OutlineItem;
  selectedLink?: string;
  resetPage?: () => void;
  busy: boolean;
};

export function Branding({
  data,
  items,
  pages,
  page,
  scope,
  design,
  edit,
  footer = false,
  selected,
  selectedLink,
  resetPage,
  busy,
}: Props) {
  const role = footer ? 'footerPart' : 'headerPart';
  const parts = items.filter((i) => i[role]);
  const part = (key: OutlineItem[typeof role]) =>
    parts.find((i) => i[role] === key);
  const root = part(footer ? 'footer' : 'header') || part('layer');
  const region = footer ? 'footer' : 'header';
  const actions = parts.filter((it) => it.footerPart === 'action');
  const copy = part('copy'),
    contact = part('contact');
  const name = part('name'),
    tagline = part('tagline'),
    logo = part('logo'),
    mark = part('mark') || logo;
  const link = part('link') || (name?.href !== undefined ? name : undefined);
  const shared = !!part('layer');
  const [loading, setLoading] = useState(false),
    [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Native layers have page-specific ids. Resolve their matching parts,
  // while imported layers share stable keys across the entire site.
  const peers = useMemo(() => {
    if (shared || scope === page) return [];
    return pages
      .filter((p) => p.slug !== page && matchesScope(scope, p.slug))
      .map((p) => templateOutline(data, p.slug).filter((it) => it[role]));
  }, [shared, scope, page, pages, data, role]);
  const at = (it?: OutlineItem) =>
    design.rules.find((r) => r.scope === scope && r.target === it?.key);
  const rules = pageRules(
    {
      ...design,
      rules: design.rules.filter(
        (r) => scopePriority(r.scope) <= scopePriority(scope),
      ),
    },
    page,
  );
  const effective = (it?: OutlineItem) => (it ? rules.get(it.key) : undefined);
  const overridden = design.rules.some(
    (r) =>
      matchesScope(r.scope, page) &&
      scopePriority(r.scope) > scopePriority(scope) &&
      parts.some((it) => it.key === r.target),
  );
  const update = (it: OutlineItem, patch: Partial<Rule>) => {
    const targets = new Set([it.key]);
    for (const list of peers) {
      const peer = list.find((p) => p[role] === it[role]);
      if (peer) targets.add(peer.key);
    }
    const kept = design.rules.filter(
      (r) => r.scope !== scope || !targets.has(r.target),
    );
    for (const target of targets) {
      const existing = design.rules.find(
        (r) => r.target === target && r.scope === scope,
      );
      const next = change<Rule>(existing || { target, scope }, patch);
      if (patch.style) {
        const style = change<Look>(existing?.style || {}, patch.style);
        if (Object.keys(style).length) next.style = style;
        else delete next.style;
      }
      if (Object.keys(next).length > 2) kept.push(next);
    }
    edit({ ...design, rules: kept });
  };
  const latest = useRef(update);
  latest.current = update;
  const visible = (it?: OutlineItem) => !effective(it)?.hidden;
  const reset = (label: string, enabled: boolean, action: () => void) => (
    <button
      type="button"
      className="identity-reset"
      title={'Reset ' + label}
      aria-label={'Reset ' + label}
      disabled={!enabled}
      onClick={action}
    >
      <RotateCcw size={14} />
    </button>
  );
  const inherited = pageRules(
    {
      ...design,
      rules: design.rules.filter(
        (r) => scopePriority(r.scope) < scopePriority(scope),
      ),
    },
    page,
  );
  const toggle = (it: OutlineItem, label: string) => (
    <SettingSwitch
      label={'Show ' + label}
      checked={visible(it)}
      onChange={(show) =>
        update(it, {
          hidden: !show === !!inherited.get(it.key)?.hidden ? undefined : !show,
        })
      }
    />
  );
  const input = (
    it: OutlineItem,
    field: 'text' | 'href' | 'alt' | 'src' | 'footerHeading',
    label: string,
    fallback: string,
    disabled = false,
  ) => (
    <div className="identity-field">
      {label !== 'Site name' && (
        <span>{it.footerPart === 'action' ? 'Label' : label}</span>
      )}
      <span className="identity-input">
        <input
          type="text"
          aria-label={label}
          value={effective(it)?.[field] ?? fallback}
          disabled={disabled}
          maxLength={
            field === 'footerHeading'
              ? 160
              : field === 'src' || field === 'href'
                ? 2048
                : field === 'alt'
                  ? 500
                  : 12000
          }
          onChange={(e) => update(it, { [field]: e.target.value })}
        />
        {reset(label, at(it)?.[field] !== undefined, () =>
          update(it, { [field]: undefined }),
        )}
      </span>
    </div>
  );
  const swatch = (
    it: OutlineItem,
    field: 'color' | 'background',
    label: string,
    base: string,
  ) => (
    <div className="identity-row">
      <span>{label}</span>
      <HexColorPicker
        label={label}
        disabled={!canEdit}
        valueText={!effective(it)?.style?.[field] ? 'Template' : undefined}
        value={effective(it)?.style?.[field] || base}
        onChange={(c) => update(it, { style: { [field]: c } })}
        onEnd={() => {}}
      />
      {reset(label, at(it)?.style?.[field] !== undefined, () =>
        update(it, { style: { [field]: undefined } }),
      )}
    </div>
  );
  const size = (it: OutlineItem, isLogo: boolean, base: number) => {
    const label = isLogo ? 'Logo size' : 'Name size';
    const value =
      (isLogo ? effective(it)?.logoSize : effective(it)?.style?.size) ?? base;
    const apply = (n?: number) =>
      update(it, isLogo ? { logoSize: n } : { style: { size: n } });
    return (
      <div className="identity-row identity-size">
        <span>{label}</span>
        <input
          type="range"
          aria-label={label}
          min={isLogo ? 16 : 12}
          max={isLogo ? 96 : 48}
          value={value}
          onChange={(e) => apply(e.target.valueAsNumber)}
        />
        <output>{value} px</output>
        {reset(
          label,
          (isLogo ? at(it)?.logoSize : at(it)?.style?.size) !== undefined,
          () => apply(),
        )}
      </div>
    );
  };
  if (!root) return null;
  const linkLabel = shared ? 'Logo and name link' : 'Name link';
  const image = effective(logo)?.src || logo?.src;
  // Only show embedded image data in the thumbnail. Never run a template's
  // HTML or JavaScript inside Studio's settings panel.
  const art = effective(logo)?.artwork?.markup || logo?.artwork?.markup || '';
  const embedded = art.match(
    /<img\b[^>]*\bsrc=["'](data:image\/(?:webp|png|jpeg|gif);base64,[a-zA-Z0-9+/=]+)["']/i,
  )?.[1];
  const svg = art.match(/<svg\b[^>]*>[\s\S]*?<\/svg>/i)?.[0];
  const picture =
    image && /^(\/(api\/media|templates)\/|https:\/\/)/.test(image)
      ? image
      : embedded ||
        (svg
          ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
          : undefined);
  const originalTag = tagline?.text ?? '';
  const originalName = (name?.text ?? '')
    .slice(0, originalTag.length ? -originalTag.length : undefined)
    .trim();
  const isSwiss = data['site:template']?.value === 'swiss';
  const canEdit = !(busy || loading || parts.some((it) => it.locked));
  const layer = part('layer') || root;
  const hidden = [layer, root].find((it) => !visible(it));
  const brandHidden = link && !visible(link);
  const brandFields = (
    <>
      {brandHidden && (
        <button type="button" onClick={() => update(link, { hidden: false })}>
          Show brand
        </button>
      )}
      {logo && mark && (
        <>
          <div className="identity-heading">
            <strong>Logo</strong>
            {toggle(mark, 'logo')}
          </div>
          <fieldset disabled={!visible(mark)} className="identity-section">
            <div className="identity-media">
              <button
                type="button"
                className="identity-thumb"
                aria-label="Choose new logo"
                onClick={() => file.current?.click()}
                style={{
                  backgroundColor:
                    effective(root)?.style?.background || '#ffffff',
                }}
              >
                {picture ? (
                  <img src={picture} alt="Current logo" />
                ) : (
                  <Photo size={23} />
                )}
              </button>
              <div>
                <button
                  type="button"
                  className="identity-upload"
                  onClick={() => file.current?.click()}
                >
                  <Upload size={14} />
                  {loading ? 'Uploading…' : 'Replace logo'}
                </button>
                <LibraryButton kind="image" disabled={loading} action="Use logo" onUse={x=>update(logo,{src:x.url,artwork:undefined})}/>
                <input
                  type="file"
                  hidden
                  ref={file}
                  aria-label="Upload logo"
                  accept="image/*"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    setError('');
                    setLoading(true);
                    try {
                      const media = await uploadMedia(f, () => {});
                      if (mounted.current)
                        latest.current(logo, {
                          src: media.url,
                          artwork: undefined,
                        });
                    } catch (err) {
                      if (mounted.current) setError((err as Error).message);
                    } finally {
                      if (mounted.current) setLoading(false);
                    }
                  }}
                />
                {at(logo)?.src ? (
                  <button
                    className="identity-restore"
                    onClick={() => update(logo, { src: undefined })}
                  >
                    <RotateCcw size={12} />
                    Restore logo
                  </button>
                ) : (
                  <small>{picture ? 'Current logo' : 'Template graphic'}</small>
                )}
              </div>
            </div>
            {error && <p role="alert">{error}</p>}
            {size(logo, true, shared ? (isSwiss ? 45 : 48) : 40)}
          </fieldset>
        </>
      )}
      {name && (
        <>
          <div className="identity-heading">
            <strong>Site name</strong>
            {toggle(name, 'site name')}
          </div>
          <fieldset disabled={!visible(name)} className="identity-section">
            {input(name, 'text', 'Site name', originalName)}
            {tagline && input(tagline, 'text', 'Tagline', originalTag)}
          </fieldset>
        </>
      )}
      {link && (
        <LinkDestination
          label={linkLabel}
          pages={pages}
          page={page}
          footer={footer}
          href={effective(link)?.href ?? link.href ?? '/'}
          canReset={at(link)?.href !== undefined}
          onChange={(href) => update(link, { href })}
        />
      )}
    </>
  );
  const nativeText = (
    it: OutlineItem,
    title: string,
    heading: string,
    body: string,
  ) => (
    <>
      <div className="identity-heading">
        <strong>{title}</strong>
        {toggle(it, title.toLowerCase())}
      </div>
      <fieldset disabled={!visible(it)} className="identity-section">
        {input(it, 'footerHeading', heading, it.footerHeading || '')}
        <div className="identity-field">
          <span>{body}</span>
          <span className="identity-input">
            <textarea
              rows={it === contact ? 4 : 2}
              aria-label={body}
              maxLength={12000}
              value={effective(it)?.text ?? it.text ?? ''}
              onChange={(e) => update(it, { text: e.target.value })}
            />
            {reset(body, at(it)?.text !== undefined, () =>
              update(it, { text: undefined }),
            )}
          </span>
        </div>
      </fieldset>
    </>
  );
  const brandSelected =
    !!selected?.footerPart &&
    ['link', 'mark', 'logo', 'name', 'tagline'].includes(selected.footerPart);
  const headerSettings = !footer && (
    <HeaderSettings
      root={root}
      page={page}
      pages={pages}
      data={data}
      items={items}
      value={effective(root)}
      local={at(root)}
      effective={effective}
      patch={(patch) => update(root, patch)}
    />
  );
  const footerSettings = footer && (
    <FooterSettings
      key={selectedLink || selected?.key}
      root={root}
      pages={pages}
      page={page}
      selected={selectedLink || selected?.key}
      actions={actions}
      update={update}
      at={at}
      effective={effective}
      inherited={inherited}
    />
  );
  return (
    <div className="identity">
      {overridden && (
        <p className="identity-message">
          Some {region} fields have overrides. Choose <strong>This page</strong>{' '}
          to see what appears here.
        </p>
      )}
      {parts.some((it) => it.locked) && (
        <p role="status">Unlock the {region} in Layers to edit it.</p>
      )}
      <fieldset disabled={!canEdit}>
        {resetPage && (
          <button
            type="button"
            className="identity-restore"
            onClick={resetPage}
          >
            <RotateCcw size={13} /> Clear page overrides
          </button>
        )}
        {footer ? (
          <div className="identity-heading identity-visibility">
            <strong>Show footer</strong>
            {toggle(hidden || layer, 'footer')}
          </div>
        ) : (
          hidden && (
            <button
              type="button"
              onClick={() => update(hidden, { hidden: false })}
            >
              Show header
            </button>
          )
        )}
        <fieldset disabled={footer && !!hidden} inert={footer && !!hidden}>
          {footerSettings}
          {!footer &&
            !['logo', 'name', 'link', 'tagline', 'mark'].includes(
              selected?.headerPart || '',
            ) &&
            headerSettings}
          {copy &&
            nativeText(copy, 'Team information', 'Team name', 'Footer text')}
          {contact &&
            nativeText(
              contact,
              'Contact',
              'Contact heading',
              'Contact details',
            )}

          {footer
            ? (name || logo || link) && (
                <Group
                  label="Logo & site name"
                  open={brandSelected || !actions.length}
                >
                  {brandFields}
                </Group>
              )
            : brandFields}
          {!footer &&
            ['logo', 'name', 'link', 'tagline', 'mark'].includes(
              selected?.headerPart || '',
            ) &&
            headerSettings}
          <Group label={footer ? 'Footer appearance' : 'Header appearance'}>
            {swatch(
              root,
              'background',
              footer ? 'Footer background' : 'Header background',
              '#ffffff',
            )}
            {copy && swatch(copy, 'color', 'Team text', '#222b35')}
            {contact && swatch(contact, 'color', 'Contact text', '#222b35')}
            {name && swatch(name, 'color', 'Name color', '#222b35')}
            {name && size(name, false, shared && !isSwiss ? 26 : 21)}
          </Group>
          {logo && (
            <Group label="Image details" open={false}>
              {input(logo, 'alt', 'Logo description', logo.alt || '')}
              {input(logo, 'src', 'Image address', logo.src || '')}
            </Group>
          )}
        </fieldset>
      </fieldset>
    </div>
  );
}
