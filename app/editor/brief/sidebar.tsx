import { ToolPicker } from '../pickers';
import { SettingSwitch } from '../setting-switch';
import { useEffect, useMemo, useRef, useState } from 'react';
import { sidebarPlan } from '../../document/sidebar-plan';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  RotateCcw,
  ChevronDown,
} from 'lucide-react';
import { HexColorPicker } from '../../hex-color-picker';
import type {
  PageIndex,
  SidebarItem,
  SidebarAppearance,
} from '../../canvas-schema';
import {
  sectionIndexEntries,
  sectionIndexAnchors,
} from '../../section-navigator';
import { resolveSidebar } from '../../canvas-schema';
import type { DesignTools } from '../designer/designer';
import type { StudioController } from '../use-studio-controller';

type Heading = {
  automatic: boolean;
  key: string;
  original: string;
  excerpt: string;
  excluded: boolean;
};
type Snapshot = { entries: Heading[]; anchors: string[] };

function useHeadings() {
  const [snapshot, setSnapshot] = useState<Snapshot>({
    entries: [],
    anchors: [],
  });
  useEffect(() => {
    const frame = document.querySelector<HTMLIFrameElement>('.nb-frame iframe');
    let animation = 0;
    const read = () => {
      animation = 0;
      const main = frame?.contentDocument?.querySelector('main');
      if (!main) return;
      const host =
        main.querySelector('[data-page-index-host]') &&
        !main.matches('[data-page-index-grid="sections"]');
      const entries = sectionIndexEntries(main, !!host, true).map(
        ({ key, original, excerpt, excluded, automatic }: Heading) => ({
          automatic,
          key,
          original,
          excerpt,
          excluded,
        }),
      );
      const anchors = sectionIndexAnchors(main)
        .filter((node: HTMLElement) => !node.hasAttribute('data-section-index'))
        .map((node: HTMLElement) => node.dataset.layerId!);
      const next = { entries, anchors };
      setSnapshot((old) =>
        JSON.stringify(old) === JSON.stringify(next) ? old : next,
      );
    };
    const schedule = () => {
      if (!animation) animation = requestAnimationFrame(read);
    };
    const observer = new MutationObserver((records) => {
      if (
        records.some(
          (r) =>
            !(r.target as Element).closest?.(
              'svg, canvas, [data-page-index-host], .notebook-section-nav, .notebook-section-tip',
            ),
        )
      )
        schedule();
    });
    const start = () => {
      observer.disconnect();
      if (frame?.contentDocument?.body)
        observer.observe(frame.contentDocument.body, {
          subtree: true,
          childList: true,
          characterData: true,
          attributeFilter: [
            'data-page-index-settings',
            'data-sidebar',
            'data-section-index',
            'data-index-hidden',
          ],
        });
      schedule();
    };
    start();
    frame?.addEventListener('load', start);
    frame?.contentWindow?.addEventListener('resize', schedule);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(animation);
      frame?.removeEventListener('load', start);
      frame?.contentWindow?.removeEventListener('resize', schedule);
    };
  }, []);
  return snapshot;
}

function SidebarStyle({
  value,
  onChange,
  end,
  disabled,
}: {
  value?: SidebarAppearance;
  onChange: (appearance?: SidebarAppearance, group?: string) => void;
  end: () => void;
  disabled: boolean;
}) {
  const patch = (change: Partial<SidebarAppearance>, group?: string) => {
    if (value) onChange({ ...value, ...change }, group);
  };
  const number = (
    label: string,
    field: 'fontSize' | 'radius' | 'spacing',
    initial: number,
    min: number,
    max: number,
  ) => (
    <label className="index-range">
      {label}
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        value={value?.[field] ?? initial}
        onChange={(e) =>
          patch({ [field]: e.target.valueAsNumber }, 'sidebar-' + field)
        }
        onPointerUp={end}
        onBlur={end}
      />
      <span>{value?.[field] ?? initial} px</span>
    </label>
  );
  const color = (
    label: string,
    field: 'color' | 'accent' | 'background',
    fallback: string,
  ) => (
    <div className="index-paint">
      <span>{label}</span>
      <HexColorPicker
        label={'Sidebar ' + label.toLowerCase()}
        value={value?.[field] || fallback}
        disabled={disabled}
        onChange={(next) => patch({ [field]: next }, 'sidebar-' + field)}
        onEnd={end}
      />
    </div>
  );
  return (
    <div className="index-appearance">
      <div className="index-caption">
        <strong>Style</strong>
        {value && (
          <button onClick={() => onChange({ preset: value.preset })}>
            <RotateCcw size={13} />
            Reset style
          </button>
        )}
      </div>
      <fieldset className="index-presets" aria-label="Sidebar style">
        {(['template', 'card', 'minimal'] as const).map((preset, i) => (
          <button
            key={preset}
            aria-pressed={(value?.preset || 'template') === preset}
            onClick={() =>
              onChange(preset === 'template' ? undefined : { ...value, preset })
            }
          >
            <svg
              width="56"
              height="32"
              viewBox="0 0 56 32"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              aria-hidden="true"
            >
              {i === 0 ? (
                <>
                  <rect x="6" y="3" width="44" height="26" rx="3" />
                  <path d="M6 10H50M19 10V29M11 15H14M11 20H14M11 25H14" />
                </>
              ) : (
                <>
                  {i === 1 && (
                    <rect
                      x="6"
                      y="2"
                      width="44"
                      height="28"
                      rx="5"
                      opacity=".55"
                    />
                  )}
                  <path d="M13 9H17M22 9H42M13 16H17M22 16H35M13 23H17M22 23H39" />
                  {i === 2 && <path d="M8 6V12" strokeWidth="2.5" />}
                </>
              )}
            </svg>
            {['Template', 'Card', 'Minimal'][i]}
          </button>
        ))}
      </fieldset>
      {value && (
        <>
          <div className="index-split">
            <label htmlFor="index-start">
              Start with
              <ToolPicker
                id="index-start"
                name="Start with"
                disabled={disabled}
                value={value.start || 'expanded'}
                onChange={(next) =>
                  patch({ start: next as SidebarAppearance['start'] })
                }
                options={[
                  { value: 'expanded', label: 'Expanded' },
                  { value: 'compact', label: 'Compact' },
                ]}
              />
            </label>
            <label htmlFor="index-side">
              Position
              <ToolPicker
                id="index-side"
                name="Position"
                disabled={disabled}
                value={value.side || 'left'}
                onChange={(next) =>
                  patch({ side: next as SidebarAppearance['side'] })
                }
                options={[
                  { value: 'left', label: 'Left' },
                  { value: 'right', label: 'Right' },
                ]}
              />
            </label>
          </div>
          <details className="index-options">
            <summary>
              Customize style
              <ChevronDown size={15} />
            </summary>
            <label htmlFor="index-placement">
              Layout
              <ToolPicker
                id="index-placement"
                name="Sidebar layout"
                disabled={disabled}
                value={value.placement || 'column'}
                onChange={(placement) =>
                  patch({
                    placement: placement as SidebarAppearance['placement'],
                  })
                }
                options={[
                  { value: 'column', label: 'Side column' },
                  { value: 'overlay', label: 'Floating' },
                ]}
              />
            </label>
            <label>
              Panel heading
              <input
                type="text"
                maxLength={64}
                placeholder="On this page"
                value={value.title ?? ''}
                onChange={(e) =>
                  patch({ title: e.target.value }, 'sidebar-heading')
                }
                onBlur={end}
              />
            </label>
            <label htmlFor="index-numbers">
              Show numbers
              <SettingSwitch
                id="index-numbers"
                label="Show numbers"
                checked={value.numbers !== false}
                onChange={(numbers) => patch({ numbers })}
              />
            </label>
            {color('Active link', 'accent', '#1c1922')}
            {color('Text', 'color', '#696671')}
            {color(
              value.preset === 'card' ? 'Background' : 'Preview fill',
              'background',
              '#ffffff',
            )}
            {number('Text size', 'fontSize', 14, 11, 20)}
            {number('Row spacing', 'spacing', 7, 3, 16)}
            {number('Corners', 'radius', 16, 0, 28)}
            <label htmlFor="index-markers">
              Markers
              <ToolPicker
                id="index-markers"
                name="Markers"
                disabled={disabled}
                value={value.markers || 'lines'}
                onChange={(next) =>
                  patch({ markers: next as SidebarAppearance['markers'] })
                }
                options={[
                  { value: 'lines', label: 'Lines' },
                  { value: 'dots', label: 'Dots' },
                  { value: 'hexagons', label: 'Hexagons' },
                ]}
              />
            </label>
            <label htmlFor="index-preview">
              Compact preview
              <ToolPicker
                id="index-preview"
                name="Compact preview"
                disabled={disabled}
                value={value.preview || 'full'}
                onChange={(next) =>
                  patch({ preview: next as SidebarAppearance['preview'] })
                }
                options={[
                  { value: 'full', label: 'Title and text' },
                  { value: 'title', label: 'Title only' },
                  { value: 'off', label: 'Off' },
                ]}
              />
            </label>
          </details>
        </>
      )}
    </div>
  );
}

export function Sidebar({
  controller,
  tools,
  request,
}: {
  controller: StudioController;
  tools: DesignTools;
  request: { key: string };
}) {
  const { current, disabled, dispatch, page } = controller.document;
  const { entries, anchors } = useHeadings();
  const targets = useMemo(() => {
    const nodes = new Map(current.nodes.map((n) => [n.id, n]));
    const listed = new Set(entries.map((entry) => entry.key));
    return anchors
      .filter((id) => !listed.has('section:' + id))
      .map((id) => nodes.get(id))
      .filter((n) => !!n)
      .sort(
        (a, b) => Number(b.kind === 'section') - Number(a.kind === 'section'),
      );
  }, [anchors, entries, current.nodes]);
  const settings = current.pageIndex || {};
  const {
    appearance,
    source,
    siteAppearance,
    enabled: shown,
    plan,
  } = useMemo(() => {
    const resolved = resolveSidebar(current, tools.sidebarTheme);
    return {
      ...resolved,
      plan: sidebarPlan(current, resolved.enabled, resolved.appearance, page),
    };
  }, [current, tools.sidebarTheme, page]);
  const originalMenu = !shown && !settings.navigationId && plan.suggested;
  const local = source === 'page';
  const canCopy =
    local && JSON.stringify(appearance) !== JSON.stringify(siteAppearance);
  const locked = !shown || disabled || tools.busy;
  const styleLocked = locked || tools.sidebarLocked;
  const [selection, setSelection] = useState({ request, key: request.key });
  const expanded = request === selection.request ? selection.key : request.key;
  const expand = (key: string) => setSelection({ request, key });
  // Keep the selected link highlighted as the preview rebuilds during typing.
  useEffect(() => {
    const doc =
      document.querySelector<HTMLIFrameElement>(
        '.nb-frame iframe',
      )?.contentDocument;
    if (!doc?.body || !expanded) return;
    let active: Element | null = null;
    const mark = () => {
      const link = doc.querySelector(
        '[data-index-key="' + CSS.escape(expanded) + '"]',
      );
      if (link === active) return;
      active?.removeAttribute('data-pin-active');
      active = link;
      active?.setAttribute('data-pin-active', '');
    };
    const observer = new MutationObserver(mark);
    observer.observe(doc.body, { subtree: true, childList: true });
    mark();
    return () => {
      observer.disconnect();
      active?.removeAttribute('data-pin-active');
    };
  }, [expanded]);
  const currentRow = useRef<HTMLLIElement>(null);
  useEffect(() => {
    currentRow.current?.scrollIntoView({ block: 'nearest' });
  }, [expanded, entries.length, request]);
  const save = (patch: PageIndex, group?: string) => {
    const pageIndex = { ...settings, ...patch };
    for (const key of Object.keys(pageIndex) as (keyof PageIndex)[])
      if (pageIndex[key] === undefined) delete pageIndex[key];
    controller.actions.edit(
      { ...current, sidebar: patch.visible ?? current.sidebar, pageIndex },
      group,
    );
  };
  const bindMenu = (id: string, visible = true) => {
    const defaults = sidebarPlan(current, true, undefined, page).appearance;
    save({
      navigationId: id,
      visible,
      source: undefined,
      ...(!settings.appearance && !siteAppearance && defaults
        ? { appearance: defaults }
        : {}),
    });
  };
  const update = (
    key: string,
    patch?: Partial<SidebarItem>,
    field?: string,
  ) => {
    const items = (settings.items || []).filter((item) => item.key !== key);
    if (patch)
      items.push({
        ...settings.items?.find((item) => item.key === key),
        key,
        ...patch,
      });
    save({ items }, field && 'sidebar-' + key + '-' + field);
  };
  const move = (i: number, delta: number) => {
    const order = entries.map((entry) => entry.key);
    [order[i], order[i + delta]] = [order[i + delta], order[i]];
    save({ order });
  };
  const end = () => dispatch({ type: 'end' });
  return (
    <section className="index-editor" aria-label="Sidebar editor">
      <fieldset disabled={disabled || tools.busy}>
        {originalMenu ? (
          <div className="index-found">
            <span>Canvas menu · {originalMenu.links.length} links</span>
            <strong>{originalMenu.name}</strong>
            <p>
              Keep these links and customize their style, labels and order. You
              can restore the original menu anytime.
            </p>
            <div>
              <button type="button" onClick={() => bindMenu(originalMenu.id)}>
                Customize sidebar
              </button>
              <button
                type="button"
                onClick={() => bindMenu(originalMenu.id, false)}
              >
                Hide menu
              </button>
            </div>
          </div>
        ) : (
          <>
            <label htmlFor="index-visible" className="index-visibility">
              Show sidebar on this page
              <SettingSwitch
                id="index-visible"
                label="Show sidebar on this page"
                checked={shown}
                onChange={(visible) =>
                  save({
                    visible,
                    navigationId: plan.menu?.id || settings.navigationId,
                  })
                }
              />
            </label>
            <fieldset
              className="index-settings"
              disabled={locked}
              inert={locked}
              aria-disabled={locked}
            >
              <div className="index-links">
                <strong>Links from</strong>
                <ToolPicker
                  name="Sidebar links"
                  value={
                    plan.source === 'menu'
                      ? 'menu:' + plan.menu?.id
                      : plan.source
                  }
                  disabled={locked}
                  options={[
                    ...plan.menus.map((menu) => ({
                      value: 'menu:' + menu.id,
                      label: menu.name + ' · ' + menu.links.length,
                    })),
                    { value: 'headings', label: 'Page headings' },
                    { value: 'sections', label: 'Page sections' },
                    { value: 'manual', label: 'Only links I add' },
                  ]}
                  onChange={(next) => {
                    if (next.startsWith('menu:')) bindMenu(next.slice(5));
                    else
                      save({
                        source: next as PageIndex['source'],
                        navigationId: plan.menu?.id || settings.navigationId,
                      });
                  }}
                />
                {plan.menu && (
                  <button
                    type="button"
                    onClick={() =>
                      save({
                        visible: false,
                        navigationId: undefined,
                        source: undefined,
                      })
                    }
                  >
                    <RotateCcw size={13} />
                    Restore original menu
                  </button>
                )}
              </div>
              <fieldset disabled={styleLocked} inert={styleLocked}>
                <fieldset className="index-scope" aria-label="Style for">
                  <button
                    type="button"
                    aria-pressed={!local}
                    title="Follow the site style and remove this page's override"
                    onClick={() => {
                      if (local) save({ appearance: undefined });
                    }}
                  >
                    Site default
                  </button>
                  <button
                    type="button"
                    aria-pressed={local}
                    title="Customize the sidebar on this page only"
                    onClick={() => {
                      if (!local)
                        save({
                          appearance: siteAppearance ??
                            plan.appearance ?? { preset: 'template' },
                        });
                    }}
                  >
                    This page
                  </button>
                </fieldset>
                <p className="index-scope-note">
                  {local
                    ? 'Choose Site default to clear this override.'
                    : 'Style changes apply to every page without an override.'}
                </p>
                <SidebarStyle
                  value={appearance}
                  onChange={(next, group) =>
                    local
                      ? save(
                          { appearance: next ?? { preset: 'template' } },
                          group,
                        )
                      : tools.setSiteSidebar(next)
                  }
                  end={end}
                  disabled={styleLocked}
                />
                {canCopy && (
                  <button
                    type="button"
                    className="index-copy"
                    onClick={() => tools.setSiteSidebar(appearance)}
                  >
                    Copy style to site default
                  </button>
                )}
              </fieldset>
              <div className="index-caption">
                <strong>Sections ({entries.length})</strong>
                {!!settings.order?.length && (
                  <button onClick={() => save({ order: undefined })}>
                    Use page order
                  </button>
                )}
              </div>
              {!!targets.length && (
                <ToolPicker
                  className="index-add"
                  value=""
                  name="Add section link"
                  disabled={locked}
                  placeholder="+ Add section link"
                  options={targets.map((node, i) => ({
                    value: 'section:' + node.id,
                    label:
                      i + 1 + '. ' + (node.name || node.title || node.kind),
                  }))}
                  onChange={(key) => {
                    if (!key) return;
                    const node = targets.find((n) => 'section:' + n.id === key);
                    update(key, {
                      label: (node?.name || node?.title || 'Section').slice(
                        0,
                        160,
                      ),
                      hidden: false,
                    });
                    expand(key);
                  }}
                />
              )}
              {!entries.length && (
                <p>
                  The sidebar appears when you add a section link or a heading.
                </p>
              )}
              <ol>
                {entries.map(
                  ({ key, original, excerpt, excluded, automatic }, i) => {
                    const item = settings.items?.find(
                      (value) => value.key === key,
                    );
                    const label = item?.label?.trim() || original;
                    const open = expanded === key;
                    const hidden = item?.hidden ?? excluded;
                    return (
                      <li
                        key={key}
                        ref={open ? currentRow : null}
                        data-open={open}
                        data-hidden={hidden}
                      >
                        <div className="index-row">
                          <button
                            aria-expanded={open}
                            title={label}
                            onClick={() => expand(open ? '' : key)}
                          >
                            <span>{String(i + 1).padStart(2, '0')}</span>
                            <strong>{label}</strong>
                            <ChevronDown size={14} />
                          </button>
                          <button
                            title={
                              hidden ? 'Show in sidebar' : 'Hide from sidebar'
                            }
                            aria-label={(hidden ? 'Show ' : 'Hide ') + label}
                            onClick={() => update(key, { hidden: !hidden })}
                          >
                            {hidden ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                        {open && (
                          <div className="index-form">
                            <label>
                              Sidebar title
                              <input
                                aria-label="Sidebar title"
                                maxLength={160}
                                value={item?.label ?? original}
                                onFocus={(e) => e.target.select()}
                                onChange={(e) =>
                                  update(
                                    key,
                                    { label: e.target.value },
                                    'title',
                                  )
                                }
                                onBlur={end}
                                placeholder={original}
                              />
                            </label>
                            <label>
                              Hover preview
                              <textarea
                                aria-label="Hover preview"
                                rows={4}
                                maxLength={500}
                                value={item?.description ?? excerpt}
                                placeholder="No preview text"
                                onChange={(e) =>
                                  update(
                                    key,
                                    { description: e.target.value },
                                    'preview',
                                  )
                                }
                                onBlur={end}
                              />
                            </label>
                            <p>
                              Links to <strong>{original}</strong>
                            </p>
                            <div className="index-actions">
                              <button
                                title="Move up"
                                aria-label="Move entry up"
                                disabled={!i}
                                onClick={() => move(i, -1)}
                              >
                                <ArrowUp size={16} />
                              </button>
                              <button
                                title="Move down"
                                aria-label="Move entry down"
                                disabled={i === entries.length - 1}
                                onClick={() => move(i, 1)}
                              >
                                <ArrowDown size={16} />
                              </button>
                              <button
                                disabled={!item}
                                onClick={() => update(key)}
                              >
                                <RotateCcw size={14} />
                                {key.startsWith('section:') && !automatic
                                  ? 'Remove link'
                                  : automatic
                                    ? 'Reset label'
                                    : 'Use page text'}
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  },
                )}
              </ol>
            </fieldset>
          </>
        )}
      </fieldset>
    </section>
  );
}
