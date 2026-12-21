'use client';
import { StudioPageTabs } from '../studio-pages';
import { Fragment } from 'react';
import {
  Crop,
  MousePointer2,
  Monitor,
  Tablet,
  Smartphone,
  Scan,
  Pencil,
  Link,
  Plus,
  ListTree,
  Layers,
  SlidersHorizontal,
  Eye,
  LockKeyhole,
  Copy,
  Trash2,
} from 'lucide-react';
import { StudioNumber } from '../studio-number';
import { nodeLocked, CUSTOM_CONTENT } from '../canvas-schema';
import { PeerSelections } from './peer-selections';
import { templateFor } from '../templates';
import { SiteHeader } from '../site-header';
import { HEADER_FIELD } from '../header-design';
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubTrigger,
  ContextMenuSubContent,
} from '@/components/ui/context-menu';
import { pickDesignTarget } from '../studio-target';
import { PageRenderer } from '../renderer/page-renderer';
import { patchNodes } from '../studio-engine';
import { isChromeId } from '../chrome-sync';
import { type StudioController } from './use-studio-controller';

import {LivePointers} from './brief/live-pointers';
import { StageTransforms } from './brief/stage-transforms';
import type { QuickTools } from './brief/canvas-selection';

export function StudioStage({
  transforms,
  controller,
  active = true,
  onCrop,
  design,
}: {
  transforms?: QuickTools;
  onCrop?: (image: HTMLImageElement) => void;
  design?: import('../document/template-design').Design;
  controller: StudioController;
  active?: boolean;
}) {
  const { page, ctx, builtins, current, disabled } = controller.document;
  const {
    edit,
    patch,
    addSection,
    duplicate,
    removeSelection,
    removeLayers,
    arrange,
    shareChrome,
    editSelectedLink,
  } = controller.actions;
  const { setPanel, setSidebarTab } = controller.workspace;
  const {
    studioPages,
    pageDeletable,
    navigatePage,
    openPages,
    setOpenPages,
    setDeletePageOpen,
  } = controller.navigation;
  const {
    selected,
    setSelected,
    select,
    node,
    target,
    setTarget,
    setMultiTargets,
    toggleElement,
    accordionSelection,
    setAccordionSelection,
    setAccordionFocus,
    startMarquee,
    interactingHtmlId,
    setHtmlInteraction,
    setContextMenuOpen,
  } = controller.selection;
  const { breadcrumbs } = controller.layers;
  const {
    viewport,
    setViewport,
    zoom,
    changeZoom,
    fitSelected,
    autoFit,
    setAutoFit,
    artboard,
    stageRef,
    height,
    spanKey,
    effectiveSpan,
    drag,
    freeGesture,
    resize,
    objectDragging,
  } = controller.stage;
  const { preview } = controller.preview;
  const { pagePeers } = controller.collaboration;
  const { headerDesign, openHeader, editElementText } = controller.inspector;
  return (
    <section className="studio-stage-area" aria-label="Page canvas">
      {active && !preview && ctx.liveCanvas && <LivePointers ctx={ctx} page={page} board={artboard}/>} 
      {!controller.workspace.embedded && (
        <StudioPageTabs
          pages={studioPages}
          page={page}
          ids={openPages}
          onNavigate={navigatePage}
          onClose={(id) => setOpenPages((ids) => ids.filter((p) => p !== id))}
          onBrowse={() => {
            if (window.innerWidth < 930)
              controller.workspace.inspectorPanel.current?.collapse();
            controller.workspace.layersPanel.current?.expand();
            setSidebarTab('pages');
          }}
        />
      )}
      {breadcrumbs.length > 0 &&
        (!controller.workspace.embedded || breadcrumbs.length > 1) && (
          <nav className="studio-breadcrumb" aria-label="Selected element path">
            {breadcrumbs.map((item, index) => (
              <Fragment key={item.id}>
                {index > 0 && <span aria-hidden="true">›</span>}
                <button
                  title={item.name || item.title || item.kind}
                  onClick={() => select(item.id)}
                >
                  {item.name || item.title || item.kind}
                </button>
              </Fragment>
            ))}
            {target?.textProperty && (
              <span>
                ›{' '}
                {target.textProperty === 'body'
                  ? 'Paragraph'
                  : target.textProperty === 'title'
                    ? 'Heading'
                    : 'Link text'}
              </span>
            )}
            {!controller.workspace.embedded &&
              controller.document.ctx.projectId &&
              controller.document.ctx.data['site:template']?.value && (
                <button
                  className="studio-structure-link"
                  disabled={
                    controller.document.dirty || controller.document.disabled
                  }
                  onClick={() =>
                    controller.workspace.setDesignTarget(
                      target?.layerId || selected[0] || '',
                    )
                  }
                >
                  Edit in template
                </button>
              )}
          </nav>
        )}
      <div className="studio-canvas-toolbar">
        {(controller.workspace.embedded ||
          controller.workspace.layersHidden) && (
          <InsertElement controller={controller} expand />
        )}
        {!controller.workspace.embedded && (
          <>
            {' '}
            <span>
              <MousePointer2 size={14} />
              {preview ? 'Preview' : 'Design'}
            </span>
            <div className="studio-devices">
              {(
                [
                  [1440, Monitor, 'Desktop'],
                  [768, Tablet, 'Tablet'],
                  [390, Smartphone, 'Mobile'],
                ] as const
              ).map(([w, Icon, label]) => (
                <button
                  title={label}
                  aria-label={label}
                  aria-pressed={viewport === w}
                  key={w}
                  onClick={() => setViewport(w)}
                >
                  <Icon size={16} />
                </button>
              ))}
            </div>
          </>
        )}
        <label htmlFor="studio-viewport-size" className="studio-viewport-width">
          W{' '}
          <StudioNumber
            id="studio-viewport-size"
            label="Canvas width in pixels"
            min={280}
            max={2560}
            value={viewport}
            onCommit={(value) => setViewport(value ?? 1440)}
          />{' '}
          px
        </label>
        {transforms &&
          !disabled &&
          !preview &&
          !controller.selection.styleLocked &&
          !controller.selection.contextMenuOpen &&
          !controller.inspector.elementText &&
          !drag.visual &&
          !objectDragging &&
          !controller.stage.objectResizing && (
            <StageTransforms tools={transforms} controller={controller} />
          )}
        {onCrop &&
          node &&
          ((node.kind === 'image' && node.src) ||
            target?.selector.includes('img:nth-of-type')) &&
          selected.length === 1 && (
            <button
              type="button"
              aria-label="Crop image"
              title="Crop image"
              disabled={disabled || nodeLocked(current, node.id)}
              onClick={() => {
                const img =
                  controller.stage.artboard.current?.querySelector<HTMLImageElement>(
                    target?.selector.includes('img:nth-of-type')
                      ? target.selector
                      : '[data-layer-id="' + CSS.escape(node.id) + '"] img',
                  );
                if (img) onCrop(img);
              }}
            >
              <Crop size={16} /> Crop
            </button>
          )}
        {node?.kind === 'html' && !node.vector && (
          <button
            className="studio-html-mode"
            aria-pressed={interactingHtmlId === node.id}
            disabled={disabled || nodeLocked(current, node.id)}
            title="Use the embedded block’s controls. Finish to move or resize it again."
            onClick={() =>
              setHtmlInteraction(
                interactingHtmlId === node.id
                  ? null
                  : { id: node.id, selection: selected },
              )
            }
          >
            {interactingHtmlId === node.id
              ? 'Done interacting'
              : 'Interact with HTML'}
          </button>
        )}
        <button
          className="studio-fit"
          onClick={() => setAutoFit(true)}
          aria-pressed={autoFit}
        >
          Fit
        </button>
        <button
          disabled={!selected.length}
          title="Fit selection"
          aria-label="Fit selection"
          onClick={fitSelected}
        >
          <Scan size={16} />
        </button>
        <label htmlFor="studio-zoom-size" className="studio-zoom">
          Zoom{' '}
          <StudioNumber
            id="studio-zoom-size"
            label="Canvas zoom percent"
            min={10}
            max={200}
            step={5}
            value={Math.round(zoom * 100)}
            onFocus={() => setAutoFit(false)}
            onCommit={(value) => {
              setAutoFit(false);
              changeZoom((value ?? 100) / 100);
            }}
          />
          %
        </label>
      </div>
      <div
        className="studio-stage"
        onDoubleClickCapture={(e) => {
          if (
            onCrop &&
            e.target instanceof HTMLImageElement &&
            e.target.closest('[data-layer-id]')
          ) {
            e.preventDefault();
            e.stopPropagation();
            onCrop(e.target);
          }
        }}
        ref={stageRef}
        onPointerDown={(e) => {
          const bounds = e.currentTarget.getBoundingClientRect();
          if (
            e.button !== 0 ||
            e.clientX >= bounds.left + e.currentTarget.clientWidth ||
            e.clientY >= bounds.top + e.currentTarget.clientHeight
          )
            return;
          if (
            e.currentTarget.contains(e.target as Node) &&
            !(e.target as Element).closest('[data-layer-id]')
          )
            startMarquee(e);
        }}
      >
        <div className="studio-artboard-label">
          {page}{' '}
          <span>
            {viewport} × {Math.round(height)}
          </span>
        </div>
        <div
          className="studio-zoom-space"
          style={{ width: viewport * zoom, height: height * zoom }}
        >
          {!preview && (
            <PeerSelections
              peers={pagePeers}
              artboard={artboard}
              revision={current}
              zoom={zoom}
              viewport={viewport}
            />
          )}
          <div
            ref={artboard}
            tabIndex={-1}
            onClickCapture={(e) => {
              const link = (e.target as Element).closest('a');
              const href = link?.getAttribute('href');
              const linkedPage = studioPages.find(
                (p) => (p.slug === 'home' ? '/' : '/' + p.slug) === href,
              );
              if (preview && linkedPage) {
                e.preventDefault();
                e.stopPropagation();
                navigatePage(linkedPage.slug);
                return;
              }
              if (preview && (e.target as HTMLElement).closest('.editable')) {
                e.preventDefault();
                e.stopPropagation();
              }
            }}
            className={
              'studio-artboard' +
              (objectDragging ? ' studio-object-dragging' : '')
            }
            style={{ width: viewport, transform: `scale(${zoom})` }}
          >
            {!templateFor(ctx.data) && (
              <div
                className="studio-site-header"
                onClickCapture={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openHeader();
                  const part = (e.target as Element)
                    .closest('[data-header-part]')
                    ?.getAttribute('data-header-part');
                  requestAnimationFrame(() => {
                    const section = document.getElementById(
                      part === 'navigation'
                        ? 'header-navigation-controls'
                        : 'header-brand-controls',
                    ) as HTMLDetailsElement | null;
                    if (section) {
                      section.open = true;
                      section.scrollIntoView({ block: 'nearest' });
                    }
                  });
                }}
                title="Edit the project header"
              >
                <SiteHeader
                  data={{
                    ...ctx.data,
                    [HEADER_FIELD]: {
                      value: JSON.stringify(headerDesign),
                      version: 0,
                      author: '',
                    },
                  }}
                  publication
                />
              </div>
            )}
            <ContextMenu
              disabled={preview || ctx.locked}
              onOpenChange={(open, details) => {
                setContextMenuOpen(open);
                if (!open || !(details.event.target instanceof Element)) return;
                const picked = pickDesignTarget(details.event.target);
                setTarget(picked);
                setSelected(picked ? [picked.layerId] : []);
              }}
            >
              <ContextMenuTrigger
                onContextMenuCapture={(event) => {
                  if (!(event.target instanceof Element)) return;
                  const picked = pickDesignTarget(event.target);
                  setTarget(picked);
                  setSelected(picked ? [picked.layerId] : []);
                }}
              >
                {/* Keep the measurement container mounted, but run artwork only
                    on the active artboard, never in a hidden copy of the page. */}
                {active && (
                  <PageRenderer
                    data={
                      design
                        ? {
                            ...ctx.data,
                            'site:design': {
                              value: JSON.stringify(design),
                              author: '',
                              version: ctx.data['site:design']?.version || 0,
                            },
                          }
                        : ctx.data
                    }
                    layout={current}
                    page={page}
                    editorViewport
                    interactingHtmlId={interactingHtmlId}
                    viewport={viewport}
                    builtins={builtins}
                    editing
                    selected={selected}
                    selectedItem={accordionSelection}
                    onSelect={(id, multiple) => {
                      // Modifier clicks are handled per element below.
                      if (!multiple) select(id);
                    }}
                    onTextEdit={(element) =>
                      editElementText(pickDesignTarget(element))
                    }
                    onElementSelect={(element, multiple) => {
                      if (ctx.locked) return;
                      if (multiple) toggleElement(element);
                      else {
                        setMultiTargets([]);
                        const picked = pickDesignTarget(element);
                        setTarget(picked);
                        const itemId = element
                          .closest('[data-item-id]')
                          ?.getAttribute('data-item-id');
                        setAccordionSelection(
                          picked &&
                            itemId &&
                            current.nodes.find((n) => n.id === picked.layerId)
                              ?.kind === 'accordion'
                            ? { layerId: picked.layerId, itemId }
                            : null,
                        );
                        setAccordionFocus(undefined);
                      }
                    }}
                    onLayerPointerDown={drag.start}
                    onFreeMove={(event, id) => freeGesture(event, id, false)}
                    onResize={resize}
                    onResizeKey={(id, delta) =>
                      edit(
                        patchNodes(current, [id], {
                          [spanKey]: Math.max(
                            1,
                            Math.min(
                              12,
                              effectiveSpan(
                                current.nodes.find((n) => n.id === id)!,
                              ) + delta,
                            ),
                          ),
                        }),
                      )
                    }
                  />
                )}
              </ContextMenuTrigger>
              <ContextMenuContent className="studio-context-menu">
                <div className="studio-context-label">
                  {target?.label.replace(/^[^·]+·\s*/, '') || 'Page'}
                </div>
                {(target?.fieldId || target?.textProperty) && (
                  <ContextMenuItem
                    disabled={
                      disabled || Boolean(node && nodeLocked(current, node.id))
                    }
                    onClick={() => editElementText(target)}
                  >
                    <Pencil size={15} /> Text…
                  </ContextMenuItem>
                )}
                {node && (
                  <ContextMenuItem
                    disabled={
                      disabled || Boolean(node && nodeLocked(current, node.id))
                    }
                    onClick={editSelectedLink}
                  >
                    <Link size={15} /> Link…
                  </ContextMenuItem>
                )}
                <ContextMenuSeparator />
                <ContextMenuItem
                  disabled={disabled}
                  onClick={() => addSection(false, node?.id)}
                >
                  <Plus size={15} /> Add section below
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={
                    disabled ||
                    Boolean(node && nodeLocked(current, node.id)) ||
                    (node?.kind === 'accordion' &&
                      (node.items?.length || 0) >= 30)
                  }
                  onClick={() => addSection(true, node?.id)}
                >
                  <ListTree size={15} />{' '}
                  {node && ['section', 'accordion'].includes(node.kind)
                    ? 'Add subsection inside'
                    : 'Add subsection below'}
                </ContextMenuItem>
                {node && (
                  <>
                    <ContextMenuSeparator />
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
                  </>
                )}
                <ContextMenuSub>
                  <ContextMenuSubTrigger>
                    <SlidersHorizontal size={15} /> More
                  </ContextMenuSubTrigger>
                  <ContextMenuSubContent className="studio-context-menu">
                    <ContextMenuItem onClick={() => setPanel('design')}>
                      <SlidersHorizontal size={15} /> Properties
                    </ContextMenuItem>
                    {node && (
                      <>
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
                              node.parentId &&
                              nodeLocked(current, node.parentId),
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
                        {node.kind !== 'template' && (
                          <ContextMenuItem
                            disabled={disabled || nodeLocked(current, node.id)}
                            onClick={duplicate}
                          >
                            <Copy size={15} /> Duplicate layer
                          </ContextMenuItem>
                        )}
                        {isChromeId(node.id) && (
                          <ContextMenuItem
                            disabled={disabled}
                            onClick={() => void shareChrome()}
                          >
                            <Layers size={15} /> Use this header &amp; footer on
                            every page
                          </ContextMenuItem>
                        )}
                      </>
                    )}
                  </ContextMenuSubContent>
                </ContextMenuSub>
                {!node && pageDeletable && (
                  <>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      variant="destructive"
                      onClick={() => setDeletePageOpen(true)}
                    >
                      <Trash2 size={15} /> Delete this page…
                    </ContextMenuItem>
                  </>
                )}
                {node && (
                  <>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      variant="destructive"
                      disabled={disabled || nodeLocked(current, node.id)}
                      onClick={removeSelection}
                    >
                      <Trash2 size={15} /> Delete selected element
                      <span className="studio-context-shortcut">Del</span>
                    </ContextMenuItem>
                    {selected.length === 1 &&
                      (node.kind === 'template' ||
                        node.kind === 'section' ||
                        node.parentId) && (
                        <ContextMenuItem
                          variant="destructive"
                          disabled={disabled}
                          onClick={() => {
                            let section = node;
                            while (
                              section.parentId &&
                              section.parentId !== CUSTOM_CONTENT
                            ) {
                              const parent = current.nodes.find(
                                (n) => n.id === section.parentId,
                              );
                              if (!parent) break;
                              section = parent;
                            }
                            removeLayers([section.id]);
                          }}
                        >
                          <Trash2 size={15} /> Delete entire section
                        </ContextMenuItem>
                      )}
                  </>
                )}
              </ContextMenuContent>
            </ContextMenu>
          </div>
        </div>
      </div>
      <div className="studio-status">
        <span>
          {selected.length
            ? `${selected.length} selected`
            : 'Select a section to begin'}{' '}
          · 12-column responsive layout
        </span>
        <span>
          Shift/Ctrl-click to select several · Drag on empty space to box-select
          · Double-click text to edit
        </span>
      </div>
    </section>
  );
}

import { InsertElement } from '../studio-insert-menu';
