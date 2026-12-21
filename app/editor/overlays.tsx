'use client';
import { useMemo, useState, useEffect } from 'react';
import { ToolPicker } from './pickers';
import { parseMenu } from '../site-menu';
import { SelectionOutline } from '../selection-outline';
import { SelectionResize } from '../selection-resize';
import { nodeLocked } from '../canvas-schema';
import { applySelectionStyle } from '../selection-style';
import { SelectionDock } from '../selection-dock';
import { pickDesignTarget } from '../studio-target';
import { InlineTextEditor } from '../inline-text-editor';
import { TextEditDialog } from '../text-edit-dialog';
import { sectionLinkPages, sectionLinkTargets } from '../section-link-targets';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { FilePenLine, ArrowRight, LoaderCircle, Save } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { type StudioController } from './use-studio-controller';

export function StudioOverlays({
  controller,
  design,
}: {
  design?: import('../document/template-design').Design;
  controller: StudioController;
}) {
  const {
    page,
    ctx,
    current,
    currentRef,
    dispatch,
    conflict,
    disabled,
    setError,
  } = controller.document;
  // CSS transforms change screen bounds without triggering ResizeObserver.
  const revision = useMemo(() => ({ current, design }), [current, design]);
  const { edit } = controller.actions;
  const {
    studioPages,
    pendingPage,
    setPendingPage,
    resolveNavigation,
    resolving,
    setResolving,
    pageError,
    setPageError,
    newPageOpen,
    setNewPageOpen,
    duplicateSource,
    newTitle,
    setNewTitle,
    newSlug,
    setNewSlug,
  } = controller.navigation;
  const [menuTarget, setMenuTarget] = useState<string>();
  const menuGroups = parseMenu(ctx.data).menu.groups;
  const defaultGroup = menuGroups[0]?.id ?? '__new__';
  useEffect(() => {
    if (!newPageOpen) setMenuTarget(undefined);
  }, [newPageOpen]);
  const {
    setSelected,
    select,
    node,
    target,
    setTarget,
    setMultiTargets,
    dockAnchor,
    styleTargets,
    styleLocked,
    marquee,
    contextMenuOpen,
  } = controller.selection;
  const {
    viewport,
    zoom,
    artboard,
    stageRef,
    drag,
    objectDragging,
    objectResizing,
    setObjectResizing,
  } = controller.stage;
  const { preview } = controller.preview;
  const {
    elementText,
    setElementText,
    inlineText,
    setInlineText,
    editElementText,
    saveElementText,
  } = controller.inspector;
  const { upload, uploading, progress } = controller.media;
  return (
    <>
      {!preview && !elementText && (
        <SelectionOutline
          artboard={artboard}
          stage={stageRef}
          targets={styleTargets}
          revision={revision}
          zoom={zoom}
        />
      )}
      {dockAnchor &&
        styleTargets.length === 1 &&
        dockAnchor.selector !== `[data-layer-id="${dockAnchor.layerId}"]` &&
        !disabled &&
        !styleLocked &&
        !preview &&
        !ctx.locked &&
        !drag.visual &&
        !objectDragging &&
        !elementText && (
          <SelectionResize
            target={dockAnchor}
            artboard={artboard}
            stage={stageRef}
            revision={revision}
            zoom={zoom}
            onActive={setObjectResizing}
            onResize={(picked, styles) => {
              if (disabled || nodeLocked(currentRef.current, picked.layerId))
                return;
              try {
                let customCss = currentRef.current.customCss || '';
                const scope =
                  viewport <= 760
                    ? 'mobile'
                    : viewport <= 1000
                      ? 'tablet'
                      : 'all';
                for (const [property, value] of Object.entries(styles))
                  customCss = applySelectionStyle(
                    customCss,
                    picked.selector,
                    property,
                    value,
                    scope,
                  );
                edit({ ...currentRef.current, customCss });
                dispatch({ type: 'end' });
              } catch (error) {
                setError(
                  error instanceof Error
                    ? error.message
                    : 'Could not resize this element.',
                );
              }
            }}
          />
        )}
      {dockAnchor &&
        node?.kind !== 'shape' &&
        !pendingPage &&
        !newPageOpen &&
        !preview &&
        !ctx.locked &&
        !drag.visual &&
        !contextMenuOpen &&
        !objectDragging &&
        !objectResizing &&
        !elementText && (
          <SelectionDock
            key={dockAnchor.selector}
            target={dockAnchor}
            count={styleTargets.length}
            onEditInline={
              dockAnchor.textProperty
                ? () => editElementText(dockAnchor, true)
                : undefined
            }
            onReplaceImage={
              styleTargets.length === 1 &&
              node &&
              ['image', 'template'].includes(node.kind)
                ? (file) => {
                    void upload(file);
                  }
                : undefined
            }
            uploadProgress={uploading ? progress : undefined}
            artboard={artboard}
            stage={stageRef}
            revision={revision}
            zoom={zoom}
            scope={
              viewport <= 760 ? 'mobile' : viewport <= 1000 ? 'tablet' : 'all'
            }
            disabled={disabled || styleLocked}
            onEnd={() => dispatch({ type: 'end' })}
            onStyle={(property, value, group) => {
              if (disabled || styleLocked) return;
              const scope =
                viewport <= 760
                  ? 'mobile'
                  : viewport <= 1000
                    ? 'tablet'
                    : 'all';
              try {
                let source = currentRef.current.customCss || '';
                // One change styles every selected element in one undo step.
                for (const t of styleTargets) {
                  const element = artboard.current?.querySelector(t.selector);
                  // Inline text can be styled independently; alignment belongs to its text block.
                  const block =
                    property === 'text-align' && element?.matches('span')
                      ? element.parentElement?.closest(
                          'h1,h2,h3,h4,h5,h6,p,li,blockquote,figcaption,div',
                        )
                      : null;
                  const styleTarget = block ? pickDesignTarget(block) : null;
                  // Inline spans need a transformable box; preserve existing transforms using CSS rotate.
                  if (
                    ['rotate', 'translate'].includes(property) &&
                    element &&
                    getComputedStyle(element).display === 'inline'
                  )
                    source = applySelectionStyle(
                      source,
                      t.selector,
                      'display',
                      'inline-block',
                      scope,
                    );
                  source = applySelectionStyle(
                    source,
                    styleTarget?.selector || t.selector,
                    property,
                    value,
                    scope,
                  );
                }
                edit({ ...currentRef.current, customCss: source }, group);
              } catch (error) {
                setError(
                  error instanceof Error
                    ? error.message
                    : 'Could not apply this style.',
                );
              }
            }}
            onLayer={() => {
              select(dockAnchor.layerId);
              setTarget(null);
            }}
            onEditText={
              styleTargets.length === 1 &&
              (dockAnchor.fieldId || dockAnchor.textProperty)
                ? () => editElementText(dockAnchor)
                : undefined
            }
          />
        )}
      {marquee && (
        <div
          className="studio-marquee"
          aria-hidden="true"
          style={{
            left: Math.min(marquee.x0, marquee.x1),
            top: Math.min(marquee.y0, marquee.y1),
            width: Math.abs(marquee.x1 - marquee.x0),
            height: Math.abs(marquee.y1 - marquee.y0),
          }}
        />
      )}
      {elementText && inlineText && target && (
        <InlineTextEditor
          target={target}
          artboard={artboard}
          stage={stageRef}
          value={elementText.value}
          maxLength={
            elementText.property === 'body'
              ? 12000
              : elementText.property === 'title'
                ? 300
                : 150
          }
          onChange={(value) =>
            setElementText((previous) =>
              previous ? { ...previous, value } : null,
            )
          }
          onSave={saveElementText}
          onCancel={() => setElementText(null)}
          onExpand={() => setInlineText(false)}
        />
      )}
      <TextEditDialog
        currentPage={page}
        pages={sectionLinkPages(ctx.data)}
        sections={(href) => {
          const slug = href.slice(1) || 'home';
          return sectionLinkTargets(
            ctx.data,
            slug,
            slug === page ? current : undefined,
          );
        }}
        open={Boolean(elementText) && !inlineText}
        value={elementText?.value || ''}
        maxLength={
          elementText?.property === 'body'
            ? 12000
            : elementText?.property === 'title'
              ? 300
              : 150
        }
        onChange={(value) =>
          setElementText((previous) =>
            previous ? { ...previous, value } : null,
          )
        }
        onCancel={() => setElementText(null)}
        onSave={saveElementText}
      />
      <Dialog
        open={pendingPage !== null}
        onOpenChange={(open) => {
          if (!open && !resolving) setPendingPage(null);
        }}
      >
        <DialogContent
          className="studio-dialog studio-unsaved-dialog"
          showCloseButton={!resolving}
        >
          <div className="studio-unsaved-icon">
            <FilePenLine size={25} aria-hidden="true" />
          </div>
          <div className="studio-unsaved-heading">
            <DialogTitle>Save your changes?</DialogTitle>
            <DialogDescription>
              You have unsaved edits on{' '}
              <strong>
                {studioPages.find((item) => item.slug === page)?.title || page}
              </strong>
              . Save them before{' '}
              {pendingPage === '__new__'
                ? 'creating a new page'
                : pendingPage === '__workspace__'
                  ? 'returning to your projects'
                  : pendingPage?.startsWith('__project__')
                    ? 'switching projects'
                    : 'opening another page'}
              .
            </DialogDescription>
          </div>
          <div className="studio-unsaved-destination">
            <span>Next</span>
            <strong>
              {pendingPage === '__new__'
                ? 'New page'
                : pendingPage === '__workspace__'
                  ? 'Projects & templates'
                  : pendingPage?.startsWith('__project__')
                    ? 'Another project'
                    : studioPages.find((item) => item.slug === pendingPage)
                        ?.title || pendingPage}
            </strong>
            <ArrowRight size={16} aria-hidden="true" />
          </div>
          {(pageError || ctx.error) && (
            <p role="alert" className="studio-css-error">
              {pageError || ctx.error}
            </p>
          )}
          <div className="studio-unsaved-actions">
            <button
              className="studio-unsaved-save"
              disabled={resolving || ctx.busy || uploading || Boolean(conflict)}
              onClick={() => void resolveNavigation(true)}
            >
              {resolving ? (
                <LoaderCircle size={16} className="studio-unsaved-spinner" />
              ) : (
                <Save size={16} />
              )}
              {resolving ? 'Please wait…' : 'Save changes'}
            </button>
            <button
              className="studio-unsaved-discard"
              disabled={resolving || ctx.busy || uploading}
              onClick={() => void resolveNavigation(false)}
            >
              Discard changes
            </button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={newPageOpen}
        onOpenChange={(open) => {
          if (!resolving) setNewPageOpen(open);
        }}
      >
        <DialogContent className="studio-dialog">
          <DialogTitle>
            {duplicateSource ? 'Duplicate page' : 'Create a page'}
          </DialogTitle>
          <DialogDescription>
            {duplicateSource
              ? 'Copy the saved layout, content, images and styles to a new page. The original stays unchanged.'
              : 'Choose a title and a short web address.'}
          </DialogDescription>
          <label htmlFor="studio-new-page-title">
            Page title
            <Input
              id="studio-new-page-title"
              value={newTitle}
              maxLength={100}
              onChange={(e) => {
                setNewTitle(e.target.value);
                setNewSlug(
                  e.target.value
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, '-')
                    .replace(/^-|-$/g, '')
                    .slice(0, 60),
                );
              }}
            />
          </label>
          <label htmlFor="studio-new-page-slug">
            Page address
            <Input
              id="studio-new-page-slug"
              value={newSlug}
              maxLength={60}
              aria-invalid={
                !!newSlug && !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(newSlug)
              }
              onChange={(e) => setNewSlug(e.target.value)}
            />
          </label>
          <div className="wp-field">
            Header menu
            <ToolPicker
              name="Header menu"
              value={menuTarget ?? defaultGroup}
              onChange={setMenuTarget}
              options={[
                ...(menuGroups.length
                  ? menuGroups.map((g) => ({ value: g.id, label: g.label }))
                  : [{ value: '__new__', label: 'Main menu' }]),
                { value: '__none__', label: 'Keep unlisted' },
              ]}
            />
          </div>
          <small>
            {newSlug && !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(newSlug)
              ? 'Start with a letter and use lowercase words separated by single hyphens.'
              : '/' + (newSlug || 'your-page')}
          </small>
          {pageError && (
            <p className="studio-css-error" role="alert">
              {pageError}
            </p>
          )}
          <div className="studio-dialog-actions">
            <button disabled={resolving} onClick={() => setNewPageOpen(false)}>
              Cancel
            </button>
            <button
              className="studio-primary"
              disabled={
                resolving ||
                !newTitle.trim() ||
                !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(newSlug) ||
                !ctx.createPage
              }
              onClick={async () => {
                setResolving(true);
                setPageError('');
                try {
                  await ctx.createPage?.(
                    newTitle,
                    newSlug,
                    duplicateSource,
                    menuTarget ?? defaultGroup,
                  );
                  setNewPageOpen(false);
                } catch (error) {
                  setPageError(
                    error instanceof Error
                      ? error.message
                      : 'Could not create page.',
                  );
                } finally {
                  setResolving(false);
                }
              }}
            >
              {resolving
                ? 'Creating…'
                : duplicateSource
                  ? 'Duplicate page'
                  : 'Create page'}
            </button>
          </div>
        </DialogContent>
      </Dialog>
      {drag.visual && (
        <>
          <div
            className="studio-drag-ghost"
            style={{
              left: drag.visual.point.x + 14,
              top: drag.visual.point.y + 14,
            }}
          >
            {drag.visual.ids.length === 1
              ? current.nodes.find((n) => n.id === drag.visual!.ids[0])?.name ||
                'Section'
              : drag.visual.ids.length + ' layers'}
          </div>
          {drag.visual.mark && (
            <div
              className="studio-drop-line"
              style={{
                left: drag.visual.mark.left,
                top: drag.visual.mark.top,
                width: drag.visual.mark.width,
              }}
            />
          )}
          <output className="sr-only">
            Dragging {drag.visual.ids.length} layer. Escape cancels.
          </output>
        </>
      )}
    </>
  );
}
