/* oxlint-disable next/no-img-element -- Studio renders thumbnails from signed local media URLs. */
'use client';
import {
  ArrowLeft,
  Search,
  Settings2,
  PanelsTopLeft,
  Square,
  Box,
  MousePointerClick,
  Type,
  Sigma,
  BookOpen,
  Code2,
  Image as ImageIcon,
  Video,
  Music,
  FileText,
  Cuboid,
  Globe,
  ListCollapse,
  type LucideIcon,
  Layers,
  ChevronDown,
  ChevronRight,
  Plus,
  GripVertical,
  EyeOff,
  Eye,
  LockKeyhole,
  UnlockKeyhole,
  ListTree,
  Copy,
  Trash2,
} from 'lucide-react';
import { StudioProjects } from '../studio-projects';
import { website } from '../website';
import { StudioPages } from '../studio-pages';
import { templateFor } from '../templates';
import { resolveMenu, parseMenu } from '../site-menu';
import { hierarchyOrder, nodeLocked } from '../canvas-schema';
import { InsertElement, StudioInsertMenu } from '../studio-insert-menu';
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from '@/components/ui/context-menu';
import { useMemo } from 'react';
import { layerBreadcrumb } from '../studio-view';
import { editorImageURL } from '../editor-image';
import { patchNodes } from '../studio-engine';
import { isChromeId } from '../chrome-sync';
import { kinds } from './controls';
import { ToolPicker } from './pickers';
import type { BlockKind } from '../canvas-schema';
import { type StudioController } from './use-studio-controller';
const glyphs: Record<BlockKind, LucideIcon> = {
  template: PanelsTopLeft,
  shape: Square,
  section: Box,
  button: MousePointerClick,
  text: Type,
  equation: Sigma,
  references: BookOpen,
  html: Code2,
  image: ImageIcon,
  video: Video,
  audio: Music,
  pdf: FileText,
  model: Cuboid,
  embed: Globe,
  accordion: ListCollapse,
};
const filters = [
  { value: 'all', label: 'All types', icon: Layers },
  { value: 'template', label: 'Template sections', icon: PanelsTopLeft },
  ...kinds.map(([value, label]) => ({
    value,
    label,
    icon: glyphs[value as BlockKind],
  })),
];

export function StudioLayers({
  controller,
  shortcuts,
}: {
  controller: StudioController;
  shortcuts?: {
    customNav?: boolean;
    header?: string;
    footer?: string;
    open: (key: string) => void;
  };
}) {
  const { page, ctx, builtins, current, disabled, setError, setNotice } =
    controller.document;
  const {
    edit,
    patch,
    add,
    addSection,
    addAccordionItem,
    editAccordionItem,
    duplicate,
    remove,
    arrange,
    shareChrome,
  } = controller.actions;
  const { panel, setPanel, sidebarTab, setSidebarTab, layersHidden } =
    controller.workspace;
  const {
    studioPages,
    pageDeletable,
    pageQuery,
    setPageQuery,
    navigatePage,
    removedTemplatePages,
    setDuplicateSource,
    setDeletePageOpen,
    saveMenu,
  } = controller.navigation;
  const {
    selected,
    setSelected,
    select,
    node,
    setTarget,
    accordionSelection,
    setAccordionSelection,
  } = controller.selection;
  const {
    collapsed,
    setCollapsed,
    layerKind,
    setLayerKind,
    layerQuery,
    setLayerQuery,
    layerNodes,
    filteredLayers,
    visibleLayerRows,
    layerListRef,
    setInsertInside,
  } = controller.layers;
  const { effectiveSpan, drag } = controller.stage;
  const { pagePeers } = controller.collaboration;
  const { openHeader } = controller.inspector;
  function setting(region: 'header' | 'footer') {
    const key =
      shortcuts?.[region] || builtins.find((b) => b.region === region)?.id;
    if (!key)
      return region === 'header' && !templateFor(ctx.data)
        ? () => openHeader()
        : undefined;
    return () => {
      if (shortcuts) shortcuts.open(key);
      else {
        setSidebarTab('layers');
        select(key);
      }
    };
  }
  const groups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of current.nodes) {
      if (n.deleted) continue;
      if (n.parentId) counts.set(n.parentId, (counts.get(n.parentId) || 0) + 1);
      if (n.kind === 'accordion' && !counts.has(n.id)) counts.set(n.id, 0);
    }
    return counts;
  }, [current.nodes]);
  return (
    <aside
      className="studio-layers"
      inert={!controller.workspace.embedded && layersHidden}
    >
      {!controller.workspace.embedded && (
        <>
          <button
            className="studio-all-projects"
            onClick={() => navigatePage('__workspace__')}
          >
            <ArrowLeft size={14} />
            All projects & templates
          </button>
          <div
            className="studio-sidebar-tabs"
            aria-label="Workspace navigation"
          >
            <button
              aria-pressed={sidebarTab === 'layers'}
              onClick={() => setSidebarTab('layers')}
            >
              <Layers size={14} /> Layers
            </button>
            <button
              aria-pressed={sidebarTab === 'pages'}
              onClick={() => setSidebarTab('pages')}
            >
              Pages <span>{studioPages.length}</span>
            </button>
          </div>
        </>
      )}
      {sidebarTab === 'pages' ? (
        <>
          {ctx.projectId && (
            <StudioProjects
              current={ctx.projectId}
              onSwitch={(id) =>
                navigatePage(
                  id === '__library__' ? '__workspace__' : '__project__' + id,
                )
              }
            />
          )}
          <StudioPages
            pageOptions={website(ctx.data['site:website']?.value).pages}
            onLoading={() => openHeader('loading')}
            onHeader={setting('header')}
            onFooter={setting('footer')}
            pages={studioPages}
            onCreate={() => {
              setDuplicateSource(undefined);
              navigatePage('__new__');
            }}
            onDuplicate={(slug) => {
              setDuplicateSource(slug);
              navigatePage('__new__');
            }}
            removed={removedTemplatePages}
            {...(!shortcuts?.customNav && templateFor(ctx.data)
              ? {
                  menu: resolveMenu(ctx.data),
                  menuSource: parseMenu(ctx.data).menu,
                  onMenu: saveMenu,
                }
              : {})}
            onRestore={
              ctx.restorePage
                ? async (slug) => {
                    try {
                      await ctx.restorePage!(slug);
                      setNotice('Page restored.');
                    } catch (error) {
                      setError(
                        error instanceof Error
                          ? error.message
                          : 'Could not restore page.',
                      );
                    }
                  }
                : undefined
            }
            onDelete={
              ctx.deletePage
                ? async (slug) => {
                    try {
                      await ctx.deletePage!(slug);
                      setNotice('Page moved to Trash.');
                    } catch (error) {
                      setError(
                        error instanceof Error
                          ? error.message
                          : 'Could not delete page.',
                      );
                    }
                  }
                : undefined
            }
            page={page}
            query={pageQuery}
            onQuery={setPageQuery}
            onNavigate={navigatePage}
          />
        </>
      ) : (
        <>
          <div className="studio-panel-title">
            <strong>Layers</strong>
            <span className="studio-layer-tree-tools">
              <span>{hierarchyOrder(current).length}</span>
              <button
                type="button"
                title="Expand all layers"
                aria-label="Expand all layers"
                disabled={!!filteredLayers}
                onClick={() => setCollapsed([])}
              >
                <ChevronDown size={15} />
              </button>
              <button
                type="button"
                title="Collapse all layers"
                aria-label="Collapse all layers"
                disabled={!!filteredLayers}
                onClick={() => setCollapsed([...groups.keys()])}
              >
                <ChevronRight size={15} />
              </button>
            </span>
          </div>
          <div className="studio-layer-search">
            <label>
              <Search size={15} />
              <input
                aria-label="Search layers"
                placeholder="Search layers…"
                value={layerQuery}
                onChange={(e) => setLayerQuery(e.target.value)}
              />
            </label>
            <ToolPicker
              name="Filter layer type"
              showLabel={false}
              className={
                'layer-filter' + (layerKind === 'all' ? '' : ' chosen')
              }
              value={layerKind}
              onChange={setLayerKind}
              options={filters}
            />

            {(layerQuery || layerKind !== 'all') && (
              <button
                onClick={() => {
                  setLayerQuery('');
                  setLayerKind('all');
                }}
              >
                {layerKind === 'all'
                  ? 'Clear search'
                  : filters.find((item) => item.value === layerKind)?.label +
                    ' · Clear filters'}
              </button>
            )}
          </div>
          <div className="layer-shortcuts">
            {!controller.workspace.embedded && (
              <InsertElement controller={controller} />
            )}
            <button
              className="studio-add-section"
              disabled={disabled}
              onClick={() => addSection()}
              title="Adds a titled section after the selected one; its heading appears in the page indexes"
            >
              <Plus size={16} />
              <span>Add section</span>
            </button>
            <button
              className={
                'studio-page-row' +
                (!selected.length && panel === 'design' ? ' active' : '')
              }
              onClick={() => {
                setSelected([]);
                setTarget(null);
                if (window.innerWidth < 930)
                  controller.workspace.layersPanel.current?.collapse();
                controller.workspace.inspectorPanel.current?.expand();
                setPanel('design');
              }}
            >
              <Settings2 size={15} /> Page settings
            </button>
          </div>
          <ContextMenu
            disabled={ctx.locked}
            onOpenChange={(open, details) => {
              if (!open || !(details.event.target instanceof Element)) return;
              const id = details.event.target.closest<HTMLElement>(
                '[data-studio-layer], [data-studio-parent]',
              );
              const layerId =
                id?.dataset.studioLayer || id?.dataset.studioParent;
              if (layerId) select(layerId, false, true);
              else {
                setTarget(null);
                setPanel('design');
                setSelected([]);
              }
              const itemId =
                details.event.target.closest<HTMLElement>('[data-studio-item]')
                  ?.dataset.studioItem;
              setAccordionSelection(
                layerId && itemId ? { layerId, itemId } : null,
              );
              if (itemId) setInsertInside(true);
            }}
          >
            <ContextMenuTrigger className="studio-layer-menu-area">
              <div className="studio-layer-list" ref={layerListRef}>
                {filteredLayers && !filteredLayers.size && (
                  <output className="studio-help">
                    No matching layers. Try another name or type.
                  </output>
                )}
                {visibleLayerRows.map((row) => {
                  const { id, depth } = row;
                  const n = layerNodes.get(id)!;
                  const Glyph = glyphs[n.kind] || Layers;
                  const closed = !filteredLayers && collapsed.includes(id);
                  const name = n.name || n.title || n.kind;
                  const type =
                    filters.find((item) => item.value === n.kind)?.label ||
                    n.kind;
                  if (row.type === 'item')
                    return (
                      <div
                        key={id + ':' + row.item.id}
                        className="studio-layer-item-row"
                        data-studio-parent={id}
                        data-studio-item={row.item.id}
                        style={{ marginLeft: depth * 14 }}
                      >
                        <button
                          type="button"
                          className="studio-layer-subsection"
                          aria-label={`Edit subsection ${row.index + 1}: ${row.item.title || 'Untitled subsection'}`}
                          aria-pressed={
                            selected.includes(id) &&
                            accordionSelection?.itemId === row.item.id
                          }
                          onClick={() => editAccordionItem(id, row.item.id)}
                        >
                          <span className="studio-subsection-number">
                            {row.index + 1}
                          </span>
                          <span>{row.item.title || 'Untitled subsection'}</span>
                        </button>
                        <StudioInsertMenu
                          controller={controller}
                          compact
                          container={row.item.title || 'Untitled subsection'}
                          locked={nodeLocked(current, id)}
                          disabled={disabled}
                          inside
                          onInside={() => {}}
                          onInsert={(kind) =>
                            add(kind, true, {
                              layerId: id,
                              itemId: row.item.id,
                            })
                          }
                        />
                      </div>
                    );
                  if (row.type === 'add-item')
                    return (
                      <button
                        key={id + ':add'}
                        type="button"
                        data-studio-parent={id}
                        className="studio-layer-add-subsection"
                        style={{
                          marginLeft: Math.min(depth, 5) * 12,
                          width: `calc(100% - ${Math.min(depth, 5) * 12}px)`,
                        }}
                        disabled={
                          disabled ||
                          nodeLocked(current, id) ||
                          (n.items?.length || 0) >= 30
                        }
                        onClick={() => addAccordionItem(id)}
                      >
                        <Plus size={13} /> Add subsection
                      </button>
                    );
                  return (
                    <div
                      key={id}
                      data-studio-layer={id}
                      style={{
                        marginLeft: Math.min(depth, 5) * 12,
                      }}
                      className={
                        'studio-layer' +
                        (selected.includes(id) ? ' active' : '') +
                        (n.hidden ? ' is-hidden' : '') +
                        (drag.visual?.ids.includes(id) ? ' is-dragging' : '')
                      }
                    >
                      {groups.has(id) ? (
                        <button
                          className="studio-layer-expand"
                          aria-label={
                            (closed ? 'Expand ' : 'Collapse ') +
                            (n.name || n.title || 'section')
                          }
                          aria-expanded={!closed}
                          disabled={!!filteredLayers}
                          onClick={() =>
                            setCollapsed((previous) =>
                              previous.includes(id)
                                ? previous.filter((item) => item !== id)
                                : [...previous, id],
                            )
                          }
                        >
                          {closed ? (
                            <ChevronRight size={12} />
                          ) : (
                            <ChevronDown size={12} />
                          )}
                        </button>
                      ) : (
                        <span />
                      )}
                      <button
                        className="studio-grip"
                        disabled={disabled || nodeLocked(current, n.id)}
                        title={'Drag ' + type + ' · Alt + Up/Down to reorder'}
                        aria-label={'Reorder ' + name}
                        onPointerDown={(e) => drag.start(e, id)}
                        onDragStart={(e) => e.preventDefault()}
                      >
                        <Glyph className="layer-glyph" size={16} />
                        <GripVertical className="layer-handle" size={16} />
                      </button>
                      <button
                        className="studio-layer-name"
                        aria-pressed={selected.includes(id)}
                        title={
                          layerBreadcrumb(current, n.id)
                            .map((n) => n.name || n.title || n.kind)
                            .join(' › ') +
                          ' · ' +
                          type +
                          ' · ' +
                          effectiveSpan(n) +
                          '/12'
                        }
                        onDoubleClick={() => setPanel('design')}
                        onPointerDown={(e) => drag.start(e, id)}
                        onDragStart={(e) => e.preventDefault()}
                        onClick={(e) =>
                          select(
                            id,
                            e.ctrlKey || e.metaKey
                              ? 'toggle'
                              : e.shiftKey
                                ? 'range'
                                : false,
                            true,
                          )
                        }
                      >
                        {n.kind === 'image' && n.src && (
                          <img
                            className="studio-layer-thumb"
                            src={n.src}
                            srcSet={
                              editorImageURL(n.src, 160) !== n.src
                                ? editorImageURL(n.src, 160) + ' 1x'
                                : undefined
                            }
                            alt=""
                            loading="lazy"
                            decoding="async"
                          />
                        )}
                        <span>
                          {name}
                          {closed && n.kind !== 'accordion' && (
                            <b className="layer-count">{groups.get(id)}</b>
                          )}
                        </span>
                        {n.kind === 'accordion' && (
                          <small>{n.items?.length || 0} subsections</small>
                        )}
                      </button>
                      {pagePeers
                        .filter((peer) => peer.selection?.layerId === id)
                        .slice(0, 3)
                        .map((peer) => (
                          <i
                            key={peer.id}
                            className="studio-layer-peer"
                            style={{ background: peer.color }}
                            title={peer.name + ' has this selected'}
                          >
                            {peer.name.slice(0, 1).toUpperCase()}
                          </i>
                        ))}
                      <button
                        title={n.hidden ? 'Show layer' : 'Hide layer'}
                        aria-label={
                          (n.hidden ? 'Show ' : 'Hide ') +
                          (n.name || n.title || n.kind)
                        }
                        aria-pressed={n.hidden}
                        disabled={disabled || nodeLocked(current, n.id)}
                        onClick={() =>
                          edit(
                            patchNodes(current, [id], {
                              hidden: !n.hidden,
                            }),
                          )
                        }
                      >
                        {n.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
                      </button>
                      <button
                        title={n.locked ? 'Unlock layer' : 'Lock layer'}
                        aria-label={
                          (n.locked ? 'Unlock ' : 'Lock ') +
                          (n.name || n.title || n.kind)
                        }
                        aria-pressed={Boolean(n.locked)}
                        disabled={disabled}
                        onClick={() =>
                          edit(
                            patchNodes(
                              current,
                              [id],
                              { locked: !n.locked },
                              true,
                            ),
                          )
                        }
                      >
                        {n.locked ? (
                          <LockKeyhole size={13} />
                        ) : (
                          <UnlockKeyhole size={13} />
                        )}
                      </button>
                    </div>
                  );
                })}
                <div className="studio-drop-space">
                  {drag.visual && 'Drop at end'}
                </div>
              </div>
            </ContextMenuTrigger>
            <ContextMenuContent className="studio-context-menu">
              {node ? (
                <>
                  <div className="studio-context-label">
                    {node.name || node.title || node.kind}
                  </div>
                  <ContextMenuItem
                    disabled={disabled}
                    onClick={() => addSection(false, node.id)}
                  >
                    <Plus size={15} /> Add section below
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={
                      disabled ||
                      nodeLocked(current, node.id) ||
                      (node.kind === 'accordion' &&
                        (node.items?.length || 0) >= 30)
                    }
                    onClick={() => addSection(true, node.id)}
                  >
                    <ListTree size={15} />{' '}
                    {['section', 'accordion'].includes(node.kind)
                      ? 'Add subsection inside'
                      : 'Add subsection below'}
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    disabled={disabled || nodeLocked(current, node.id)}
                    onClick={() => patch({ hidden: !node.hidden })}
                  >
                    <Eye size={15} />{' '}
                    {node.hidden ? 'Show layer' : 'Hide layer'}
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={
                      disabled ||
                      Boolean(
                        node.parentId && nodeLocked(current, node.parentId),
                      )
                    }
                    onClick={() =>
                      edit(
                        patchNodes(
                          current,
                          [node.id],
                          { locked: !node.locked },
                          true,
                        ),
                      )
                    }
                  >
                    <LockKeyhole size={15} />{' '}
                    {node.locked ? 'Unlock layer' : 'Lock layer'}
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={disabled || nodeLocked(current, node.id)}
                    onClick={() => arrange('front')}
                  >
                    <Layers size={15} /> Bring to front
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={disabled || nodeLocked(current, node.id)}
                    onClick={() => arrange('back')}
                  >
                    <Layers size={15} /> Send to back
                  </ContextMenuItem>
                  {node.kind !== 'template' && (
                    <ContextMenuItem
                      disabled={disabled || nodeLocked(current, node.id)}
                      onClick={duplicate}
                    >
                      <Copy size={15} /> Duplicate
                    </ContextMenuItem>
                  )}
                  {isChromeId(node.id) && (
                    <ContextMenuItem
                      disabled={disabled}
                      onClick={() => void shareChrome()}
                    >
                      <Layers size={15} /> Use this header &amp; footer on every
                      page
                    </ContextMenuItem>
                  )}
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    variant="destructive"
                    disabled={disabled || nodeLocked(current, node.id)}
                    onClick={remove}
                  >
                    <Trash2 size={15} /> Delete section
                  </ContextMenuItem>
                </>
              ) : (
                <>
                  <div className="studio-context-label">Page</div>
                  <ContextMenuItem
                    disabled={disabled}
                    onClick={() => addSection()}
                  >
                    <Plus size={15} /> Add section
                  </ContextMenuItem>
                  {pageDeletable && (
                    <ContextMenuItem
                      variant="destructive"
                      onClick={() => setDeletePageOpen(true)}
                    >
                      <Trash2 size={15} /> Delete this page…
                    </ContextMenuItem>
                  )}
                </>
              )}
            </ContextMenuContent>
          </ContextMenu>
        </>
      )}
    </aside>
  );
}
