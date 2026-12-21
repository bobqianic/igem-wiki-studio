'use client';
import { useEffect, useState } from 'react';
import { Film } from 'lucide-react';
import { CanvasTimeline, type TimelineStart } from './canvas-timeline';
import { screenAt, type Screen } from '../document/scenes';
import { SectionBrowser } from './section-browser';
import { editorImageURL } from '../editor-image';
import { Link2, Captions, PanelsTopLeft } from 'lucide-react';
import { LibraryButton } from '../media-library';
import {
  SlidersHorizontal,
  ChevronDown,
  Sparkles,
  ListTree,
  Plus,
  Upload,
  Layers,
  ArrowUp,
  ArrowDown,
  Copy,
  Trash2,
} from 'lucide-react';
import { readDesign, DESIGN } from '../document/template-design';
import { PageDiff, pageDiffFiles, selectionDiffFiles } from '../page-diff';
import {
  nodeLocked,
  resolveSidebar,
  type CanvasLayout,
  type CanvasNode,
  descendants,
} from '../canvas-schema';
import { LoadingControls } from '../loading-controls';
import { uploadMedia } from '../upload-media';
import { HeaderControls } from '../header-design';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { templateFor } from '../templates';
import { Textarea } from '@/components/ui/textarea';
import { ReferencesEditor } from '../references-editor';
import { CustomHtmlEditor } from '../custom-html-editor';
import { EquationEditor } from './equation-editor';
import { AccordionEditor } from '../accordion-editor';
import { ObjectLinkEditor } from './object-link';
import { sectionLinkTargets } from '../section-link-targets';
import { patchNodes } from '../studio-engine';
import { HtmlPositionControls } from '../html-position-controls';
import { chooseMedia, mediaAccept } from './media-picker';
import { ShapeControls } from './shape-controls';
import { SceneControls, VectorControls } from './scene-controls';
import { Choice, kindHints, mediaKinds } from './controls';
import { type StudioController } from './use-studio-controller';

export function PageChanges({ controller }: { controller: StudioController }) {
  const { page, ctx, current } = controller.document;
  const { target, node } = controller.selection;
  const selected =
    target ||
    (node
      ? {
          layerId: node.id,
          selector: '[data-layer-id="' + node.id + '"]',
          label: node.name || node.title || node.kind,
        }
      : null);
  const before = controller.diffBaseline;
  const after = pageDiffFiles(page, current, ctx.data);
  return (
    <PageDiff
      before={selected ? selectionDiffFiles(before, selected) : before}
      after={selected ? selectionDiffFiles(after, selected) : after}
    />
  );
}

export function StudioInspector({
  controller,
  advanced,
}: {
  controller: StudioController;
  advanced?: React.ReactNode;
}) {
  const {
    page,
    ctx,
    current,
    currentRef,
    dispatch,
    disabled,
    setError,
    setNotice,
  } = controller.document;
  const {
    edit,
    patch,
    add,
    addSection,
    addAccordionItem,
    moveObject,
    duplicate,
    remove,
    arrange,
    reorder,
  } = controller.actions;
  const { panel, setPanel, inspectorHidden } = controller.workspace;
  const { studioPages, pageIndex } = controller.navigation;
  const { selected, select, node, target, accordionFocus } =
    controller.selection;
  const { insertContainer, insertItem } = controller.layers;
  const { viewport, artboard, spanKey, effectiveSpan } = controller.stage;
  const [timeline, openTimeline] = useState<TimelineStart>();
  const motionTarget =
    node ||
    current.nodes.find(
      (n) =>
        selected.includes(n.id) && !nodeLocked(current, n.id) && !n.deleted,
    );
  const canAnimate = controller.workspace.editingCanvas && !!motionTarget;
  useEffect(() => {
    if (!canAnimate || timeline?.id !== motionTarget?.id)
      openTimeline(undefined);
  }, [canAnimate, motionTarget?.id, timeline?.id]);
  const animate = (at?: number, device?: Screen) => {
    const frame = document.querySelector<HTMLIFrameElement>(
      '.nb-frame iframe[title="Website canvas"]',
    );
    if (!frame?.contentWindow || !motionTarget) {
      setError('Open the website canvas to edit motion.');
      return;
    }
    openTimeline({
      frame,
      id: motionTarget.id,
      at: at ?? (motionTarget.track ? 0 : 100),
      screen: device ?? screenAt(frame.clientWidth),
    });
    frame
      .closest('.unified-layout')
      ?.querySelector('.ds-scroll')
      ?.scrollTo(0, 0);
  };
  const {
    editable,
    sponsorNode,
    group,
    color,
    number,
    headerDesign,
    changeHeader,
    textEdit,
    setTextEdit,
    textDirty,
  } = controller.inspector;
  const { upload, addImages, uploading, setUploading, progress, setProgress } =
    controller.media;

  const primaryLink =
    node?.kind === 'button' || !!target?.linkKey || sponsorNode;
  const link =
    node &&
    group(
      'link',
      target?.linkKey
        ? 'Selected link'
        : node.kind === 'button'
          ? 'Button link'
          : node.linkTo
            ? 'Link button'
            : sponsorNode
              ? 'Sponsor website'
              : 'Add a link button',
      node.kind === 'button' || Boolean(target?.linkKey),
      <>
        {!sponsorNode &&
          !target?.linkKey &&
          (node?.linkTo || node?.kind === 'button') && (
            <label className="studio-field" htmlFor="studio-page-button-label">
              <span>Button label</span>
              <Input
                id="studio-page-button-label"
                aria-label="Page link button label"
                maxLength={150}
                value={node?.linkLabel || ''}
                placeholder="Open page"
                onChange={(e) =>
                  patch({ linkLabel: e.target.value }, 'link-label')
                }
                onBlur={() => dispatch({ type: 'end' })}
              />
            </label>
          )}
        <ObjectLinkEditor
          key={target?.linkKey || node?.id}
          page={page}
          data={ctx.data}
          layout={current}
          artboard={controller.stage.artboard.current?.ownerDocument}
          disabled={disabled}
          optional={!target?.linkKey}
          value={
            target?.linkKey
              ? node?.links?.[target.linkKey] || target.href || ''
              : ((sponsorNode || node.kind === 'button') && node.objectLink) ||
                node.linkTo ||
                ''
          }
          onChange={(href) => {
            if (target?.linkKey && node)
              edit(
                patchNodes(currentRef.current, [node.id], {
                  links: {
                    ...node.links,
                    [target.linkKey]: href,
                  },
                }),
              );
            else
              patch({
                linkTo: sponsorNode ? href : href || undefined,
                ...(sponsorNode || node.kind === 'button'
                  ? { objectLink: undefined }
                  : {}),
                ...(href &&
                ['find-links', 'toggle-motion'].includes(node.behavior || '')
                  ? { behavior: undefined }
                  : {}),
              });
          }}
        />
      </>,
    );
  const fit = node && (
    <Choice
      label="Image fit"
      value={node.objectFit || 'contain'}
      options={[
        ['contain', 'Fit entire image'],
        ['cover', 'Fill frame'],
      ]}
      onChange={(v) =>
        patch({
          objectFit: v as CanvasNode['objectFit'],
        })
      }
    />
  );
  const textStyle =
    !node || ['text', 'button', 'accordion', 'references'].includes(node.kind);
  const typography = group(
    'typography',
    'Typography',
    false,
    <>
      <Choice
        label="Font family"
        value={node?.fontFamily || 'sans'}
        options={[
          ['sans', 'Sans serif'],
          ['serif', 'Serif'],
          ['mono', 'Monospace'],
        ]}
        onChange={(v) => patch({ fontFamily: v as CanvasNode['fontFamily'] })}
      />
      <div className="studio-grid">
        {number('Body size', 'fontSize', 10, 72, 17)}
        {number('Heading size', 'headingSize', 14, 120, 34)}
        {number('Weight', 'fontWeight', 100, 900, 400, 100)}
        {number('Line height', 'lineHeight', 1, 2.5, 1.6, 0.1)}
        {number('Letter spacing', 'letterSpacing', -3, 12, 0, 0.1)}
      </div>
    </>,
  );
  return (
    <aside inert={inspectorHidden} className="studio-inspector">
      {!controller.workspace.embedded && panel !== 'design' && (
        <div className="studio-sidebar-tabs" aria-label="Inspector tools">
          <button onClick={() => setPanel('design')}>
            <SlidersHorizontal size={14} /> Back to design
          </button>
        </div>
      )}
      <div className="studio-panel-title">
        <strong>
          {panel === 'loading'
            ? 'Loading animation'
            : panel === 'header'
              ? 'Header & logo'
              : node?.name ||
                (selected.length
                  ? `${selected.length} layers`
                  : 'Page settings')}
        </strong>
      </div>
      <div className="studio-properties">
        {!controller.workspace.embedded &&
          panel === 'design' &&
          ctx.projectId &&
          ctx.data['site:template']?.value && (
            <button
              className="studio-design-shortcut"
              disabled={controller.document.dirty || disabled}
              onClick={() =>
                controller.workspace.setDesignTarget(node?.id || '')
              }
            >
              {node ? 'Edit in template' : 'Theme & shared layout'}{' '}
              <span aria-hidden="true">↗</span>
            </button>
          )}
        {panel === 'header' || panel === 'loading' ? (
          <>
            <div className="studio-actions studio-header-savebar">
              <button
                className="studio-primary"
                disabled={disabled || !textDirty}
                onClick={async () => {
                  if (
                    textEdit &&
                    (await ctx.save(
                      textEdit.id,
                      textEdit.value,
                      textEdit.version,
                    ))
                  ) {
                    setTextEdit(null);
                    setNotice(
                      panel === 'loading'
                        ? 'Loading animation saved across this project’s pages.'
                        : 'Header saved across this project’s pages.',
                    );
                  }
                }}
              >
                {panel === 'loading' ? 'Save animation' : 'Save header'}
              </button>
              <button disabled={uploading} onClick={() => setTextEdit(null)}>
                Cancel
              </button>
            </div>
            {panel === 'loading' ? (
              <LoadingControls
                design={headerDesign}
                onChange={changeHeader}
                disabled={disabled}
                uploading={uploading}
                onUpload={async (file) => {
                  setUploading(true);
                  setError('');
                  try {
                    const result = await uploadMedia(file, setProgress);
                    changeHeader({
                      ...headerDesign,
                      loading: { ...headerDesign.loading, image: result.url },
                    });
                  } catch (error) {
                    setError(
                      error instanceof Error
                        ? error.message
                        : 'Animation image upload failed.',
                    );
                  } finally {
                    setUploading(false);
                  }
                }}
              />
            ) : (
              <HeaderControls
                pages={studioPages}
                currentPage={page}
                sections={(href) => {
                  const slug = href.slice(1) || 'home';
                  return sectionLinkTargets(
                    ctx.data,
                    slug,
                    slug === page ? current : undefined,
                  );
                }}
                uploading={uploading}
                progress={progress}
                design={headerDesign}
                disabled={disabled}
                onChange={changeHeader}
                onUpload={async (file) => {
                  setUploading(true);
                  setError('');
                  try {
                    const result = await uploadMedia(file, setProgress);
                    changeHeader({ ...headerDesign, logo: result.url });
                  } catch (error) {
                    setError(
                      error instanceof Error
                        ? error.message
                        : 'Logo upload failed.',
                    );
                  } finally {
                    setUploading(false);
                  }
                }}
              />
            )}
          </>
        ) : !selected.length ? (
          <>
            {!controller.workspace.embedded && (
              <div className="studio-start-card">
                <strong>Choose an element</strong>
                <p>Click to change its design. Double-click text to edit it.</p>
                {ctx.projectId && ctx.data['site:template']?.value && (
                  <button
                    className="studio-design-shortcut"
                    disabled={disabled || controller.document.dirty}
                    onClick={() => controller.workspace.setDesignTarget('!ai')}
                  >
                    <Sparkles size={14} /> Connect AI to template
                  </button>
                )}
              </div>
            )}
            {controller.workspace.embedded && (
              <SectionBrowser key={page} controller={controller} />
            )}
            <details className="studio-page-fold">
              <summary>
                <span className="studio-layout-summary">
                  <PanelsTopLeft size={16} />
                  Page layout
                </span>{' '}
                <ChevronDown size={14} aria-hidden="true" />
              </summary>
              <label htmlFor="studio-control-2" className="studio-field">
                <span>Section gap (px)</span>
                <Input
                  id="studio-control-2"
                  type="number"
                  min={0}
                  max={80}
                  value={current.gap}
                  disabled={disabled}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isInteger(n) && n >= 0 && n <= 80)
                      edit({ ...current, gap: n }, 'gap');
                  }}
                  onBlur={() => dispatch({ type: 'end' })}
                />
              </label>
              <Choice
                label="Content width"
                value={current.width}
                options={[
                  ['full', 'Full width'],
                  ['reading', 'Reading width'],
                ]}
                onChange={(v) =>
                  edit({ ...current, width: v as CanvasLayout['width'] })
                }
              />
              {!controller.workspace.embedded && (
                <label htmlFor="studio-control-3" className="studio-toggle">
                  Left contents sidebar
                  <Switch
                    id="studio-control-3"
                    checked={
                      resolveSidebar(
                        current,
                        readDesign(controller.document.ctx.data[DESIGN]?.value)
                          .theme,
                      ).enabled
                    }
                    disabled={disabled}
                    onCheckedChange={(v) =>
                      edit({
                        ...current,
                        sidebar: v,
                        pageIndex: { ...current.pageIndex, visible: v },
                      })
                    }
                  />
                </label>
              )}
            </details>
            {!controller.workspace.embedded && (
              <details className="studio-page-fold">
                <summary>
                  Page index · {pageIndex.length}{' '}
                  <ChevronDown size={14} aria-hidden="true" />
                </summary>
                <section
                  className="studio-page-index"
                  aria-labelledby="studio-page-index-title"
                >
                  <div className="studio-page-index-head">
                    <strong id="studio-page-index-title">
                      <ListTree size={14} /> Page index
                    </strong>
                    <span>{pageIndex.length}</span>
                  </div>
                  <p className="studio-help">
                    Headings used by the page navigation. Content pages show a
                    left index that folds into compact markers. Select a section
                    to rename, relabel or hide its entry.
                  </p>
                  {pageIndex.length ? (
                    <ol>
                      {pageIndex.map((entry) => (
                        <li
                          key={entry.key}
                          className={entry.sub ? 'is-subsection' : undefined}
                        >
                          <button
                            disabled={!entry.layerId}
                            onClick={() => {
                              if (!entry.layerId) return;
                              select(entry.layerId);
                              artboard.current
                                ?.querySelector(
                                  `[data-layer-id="${entry.layerId}"]`,
                                )
                                ?.scrollIntoView({ block: 'center' });
                            }}
                          >
                            {entry.label}
                          </button>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="studio-help">No indexed sections yet.</p>
                  )}
                  <button
                    className="studio-add-section"
                    disabled={disabled}
                    onClick={() => addSection()}
                  >
                    <Plus size={16} />
                    <span>Add section</span>
                  </button>
                  {templateFor(ctx.data)?.id !== 'regelerate' && (
                    <p className="studio-help">
                      Hide the left index to use compact section markers.
                    </p>
                  )}
                </section>
              </details>
            )}
          </>
        ) : motionTarget && canAnimate && timeline?.id === motionTarget.id ? (
          <div className="motion-instructions">
            <CanvasTimeline
              controller={controller}
              start={timeline}
              node={motionTarget}
              close={() => openTimeline(undefined)}
            />
          </div>
        ) : (
          <>
            <fieldset
              key={node?.kind || 'multiple'}
              disabled={disabled || !editable}
              className="studio-fieldset"
            >
              {canAnimate && (
                <button
                  className="motion-launch"
                  type="button"
                  onClick={() => animate()}
                >
                  <Film size={16} />
                  Animate on canvas
                </button>
              )}
              {selected.length > 1 && (
                <p className="studio-help">
                  Changes apply to all selected unlocked layers. Blank inputs
                  leave each layer’s current value intact.
                </p>
              )}
              {node?.kind === 'text' &&
                group(
                  'content',
                  'Content',
                  true,
                  <>
                    <label htmlFor="studio-control-6" className="studio-field">
                      <span>Body</span>
                      <Textarea
                        id="studio-control-6"
                        value={node.body}
                        maxLength={12000}
                        rows={3}
                        onChange={(e) =>
                          patch({ body: e.target.value }, 'body')
                        }
                        onBlur={() => dispatch({ type: 'end' })}
                      />
                    </label>
                    <label htmlFor="studio-control-5" className="studio-field">
                      <span>Heading</span>
                      <Input
                        id="studio-control-5"
                        value={node.title}
                        maxLength={300}
                        onChange={(e) =>
                          patch({ title: e.target.value }, 'title')
                        }
                        onBlur={() => dispatch({ type: 'end' })}
                      />
                    </label>
                  </>,
                )}
              {node?.kind === 'references' &&
                group(
                  'content',
                  'References',
                  true,
                  <ReferencesEditor
                    nodeId={node.id}
                    entries={node.references || []}
                    onChange={(references, key) => patch({ references }, key)}
                    onEnd={() => dispatch({ type: 'end' })}
                  />,
                )}
              {node &&
                selected.length === 1 &&
                ['html', 'shape'].includes(node.kind) &&
                group(
                  'vectors',
                  'SVG paths & groups',
                  !!node.vector,
                  <VectorControls key={node.id} node={node} patch={patch} />,
                )}
              {node?.kind === 'shape' && !node.vector && (
                <ShapeControls
                  key={node.id}
                  node={node}
                  patch={patch}
                  disabled={disabled || !editable}
                  onEnd={() => dispatch({ type: 'end' })}
                />
              )}
              {node?.kind === 'html' &&
                !node.vector &&
                group(
                  'content',
                  'Code',
                  true,
                  <CustomHtmlEditor
                    disabled={disabled}
                    key={node.id}
                    node={node}
                    onChange={(value, key) => patch(value, key)}
                    onEnd={() => dispatch({ type: 'end' })}
                  />,
                )}
              {node?.kind === 'equation' && (
                <EquationEditor
                  key={node.id}
                  body={node.body}
                  caption={node.caption}
                  patch={patch}
                  onEnd={() => dispatch({ type: 'end' })}
                  disabled={disabled || !editable}
                />
              )}
              {node?.kind === 'accordion' &&
                group(
                  'content',
                  'Sections',
                  true,
                  <>
                    <label
                      htmlFor="studio-accordion-heading"
                      className="studio-field"
                    >
                      <span>Heading</span>
                      <Input
                        id="studio-accordion-heading"
                        value={node.title}
                        maxLength={300}
                        onChange={(e) =>
                          patch({ title: e.target.value }, 'title')
                        }
                        onBlur={() => dispatch({ type: 'end' })}
                      />
                    </label>
                    <AccordionEditor
                      controller={controller}
                      items={node.items || []}
                      focusItem={accordionFocus}
                      onAdd={() => addAccordionItem(node.id)}
                      onInsert={(itemId, kind) =>
                        add(kind, true, { layerId: node.id, itemId })
                      }
                      canRemove={(itemId) =>
                        !descendants(
                          current,
                          current.nodes
                            .filter(
                              (child) =>
                                child.parentId === node.id &&
                                child.parentItemId === itemId,
                            )
                            .map((child) => child.id),
                        ).some((id) => nodeLocked(current, id))
                      }
                      onChange={(items, key) => patch({ items }, key)}
                      onEnd={() => dispatch({ type: 'end' })}
                    />
                  </>,
                )}
              {node &&
                ![
                  'text',
                  'section',
                  'button',
                  'accordion',
                  'equation',
                  'references',
                  'html',
                  'shape',
                ].includes(node.kind) &&
                group(
                  'media',
                  node.kind === 'template'
                    ? 'Section image'
                    : node.kind === 'image'
                      ? node.src
                        ? 'Replace or fit image'
                        : 'Choose image'
                      : 'Media',
                  node.kind !== 'template',
                  <>
                    {node.src && ['image', 'template'].includes(node.kind) && (
                      <div className="studio-picture-sample">
                        <img
                          src={editorImageURL(node.src, 640)}
                          alt={node.alt || node.name || 'Selected image'}
                        />
                      </div>
                    )}
                    <div className="studio-replace">
                      {node.kind !== 'embed' && (
                        <LibraryButton
                          disabled={disabled || uploading}
                          kind={node.kind === 'template' ? 'image' : node.kind}
                          action="Use this file"
                          onUse={(x) => {
                            patch(
                              { src: x.url, ...(x.alt ? { alt: x.alt } : {}) },
                              'src',
                            );
                            dispatch({ type: 'end' });
                          }}
                        />
                      )}
                      <label className="studio-upload">
                        <Upload size={16} />
                        {uploading
                          ? `Uploading ${progress}%`
                          : node.src
                            ? 'Upload new'
                            : 'Upload file'}
                        <input
                          type="file"
                          aria-label={
                            node.src ? 'Replace this file' : 'Choose file'
                          }
                          disabled={disabled || uploading}
                          accept={mediaAccept(node.kind)}
                          onClick={(e) =>
                            void chooseMedia(e, node.kind, upload)
                          }
                          onChange={(e) => {
                            if (e.target.files?.[0])
                              void upload(e.target.files[0]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                    {['image', 'template'].includes(node.kind) && fit}
                    <details
                      className="studio-subfold"
                      open={node.kind === 'embed'}
                    >
                      <summary>
                        <Link2 size={14} />{' '}
                        {node.kind === 'embed' ? 'Video link' : 'Use a URL'}
                      </summary>
                      <label
                        htmlFor="studio-control-7"
                        className="studio-field"
                      >
                        <span>Source URL</span>
                        <Input
                          id="studio-control-7"
                          value={node.src}
                          maxLength={2048}
                          placeholder="https://…"
                          onChange={(e) =>
                            patch({ src: e.target.value }, 'src')
                          }
                          onBlur={() => dispatch({ type: 'end' })}
                        />
                      </label>
                      <p className="studio-help">
                        {node.kind === 'embed'
                          ? 'Paste a YouTube, Vimeo or iGEM video link.'
                          : node.kind === 'model'
                            ? 'Use a self-contained GLB file or a hosted HTTPS URL.'
                            : node.kind === 'video'
                              ? 'Upload a video or use a hosted HTTPS URL.'
                              : 'Upload limit per file is 25 MiB.'}
                      </p>
                    </details>
                    {node.kind !== 'template' && (
                      <details
                        className="studio-subfold"
                        open={!!(node.caption || (!node.alt && node.src))}
                      >
                        <summary>
                          <Captions size={15} /> Caption &amp; alt text
                        </summary>
                        <label
                          htmlFor="studio-control-8"
                          className="studio-field"
                        >
                          <span>Alt text</span>
                          <Input
                            id="studio-control-8"
                            placeholder="Describe this for screen readers"
                            value={node.alt}
                            maxLength={1000}
                            onChange={(e) =>
                              patch({ alt: e.target.value }, 'alt')
                            }
                            onBlur={() => dispatch({ type: 'end' })}
                          />
                        </label>
                        <label
                          htmlFor="studio-control-9"
                          className="studio-field"
                        >
                          <span>Caption</span>
                          <Textarea
                            id="studio-control-9"
                            value={node.caption}
                            maxLength={2000}
                            onChange={(e) =>
                              patch({ caption: e.target.value }, 'caption')
                            }
                            onBlur={() => dispatch({ type: 'end' })}
                          />
                        </label>
                      </details>
                    )}
                  </>,
                )}
              {node &&
                mediaKinds.includes(node.kind) &&
                group(
                  'content',
                  'Heading & description',
                  false,
                  <>
                    <label htmlFor="studio-control-5" className="studio-field">
                      <span>Heading</span>
                      <Input
                        id="studio-control-5"
                        value={node.title}
                        maxLength={300}
                        onChange={(e) =>
                          patch({ title: e.target.value }, 'title')
                        }
                        onBlur={() => dispatch({ type: 'end' })}
                      />
                    </label>
                    <label htmlFor="studio-control-6" className="studio-field">
                      <span>
                        {node.kind === 'text'
                          ? 'Body'
                          : 'Transcript / description'}
                      </span>
                      <Textarea
                        id="studio-control-6"
                        value={node.body}
                        maxLength={12000}
                        rows={6}
                        onChange={(e) =>
                          patch({ body: e.target.value }, 'body')
                        }
                        onBlur={() => dispatch({ type: 'end' })}
                      />
                    </label>
                  </>,
                )}
              {primaryLink && link}
              {node &&
                !primaryLink &&
                group(
                  'object-link',
                  'Link',
                  !!node.objectLink,
                  <ObjectLinkEditor
                    key={node.id}
                    data={ctx.data}
                    page={page}
                    layout={current}
                    artboard={controller.stage.artboard.current?.ownerDocument}
                    disabled={disabled}
                    value={node.objectLink}
                    onChange={(href) =>
                      patch({ objectLink: href || undefined })
                    }
                  />,
                )}
              {textStyle && typography}
              {node?.kind === 'section' &&
                controller.workspace.embedded &&
                selected.length === 1 && (
                  <SectionBrowser
                    key={node.id}
                    controller={controller}
                    parent={node}
                  />
                )}
              {group(
                'layout',
                controller.workspace.embedded ? 'Size & position' : 'Layout',

                !node ||
                  node.kind === 'template' ||
                  (node.kind === 'section' && !controller.workspace.embedded),
                <>
                  {node?.kind === 'html' && (
                    <HtmlPositionControls
                      artboard={artboard}
                      id={node.id}
                      revision={current}
                      viewport={viewport}
                      disabled={disabled || nodeLocked(current, node.id)}
                      onMove={(x, y) =>
                        moveObject(
                          {
                            layerId: node.id,
                            selector: `[data-layer-id="${node.id}"]`,
                            label: node.name || 'Custom HTML',
                          },
                          x,
                          y,
                        )
                      }
                    />
                  )}
                  {(node?.positioned ||
                    (node?.parentId &&
                      current.nodes.find((n) => n.id === node.parentId)
                        ?.layoutMode === 'free')) && (
                    <div className="studio-grid">
                      {number('X (%)', 'x', 0, 100, 5, 0.01)}
                      {number(
                        'Y (px)',
                        'y',
                        0,
                        Math.max(node.y || 0, 100000),
                        20,
                      )}
                      {number('Width (%)', 'freeWidth', 5, 100, 40, 0.01)}
                      {number('Height (px)', 'freeHeight', 20, 2000, 80)}
                    </div>
                  )}
                  {!node?.positioned && node && viewport <= 1000 && (
                    <div className="studio-grid">
                      <small>
                        {node[spanKey] === undefined ? 'Inherited' : 'Custom'} ·{' '}
                        {effectiveSpan(node)} of 12
                      </small>
                      <button
                        disabled={disabled || node[spanKey] === undefined}
                        onClick={() => patch({ [spanKey]: undefined })}
                      >
                        Use inherited width
                      </button>
                    </div>
                  )}
                  {!node?.positioned && (
                    <div className="studio-grid">
                      {number(
                        viewport <= 760
                          ? 'Mobile columns'
                          : viewport <= 1000
                            ? 'Tablet columns'
                            : 'Columns',
                        spanKey,
                        1,
                        12,
                        node ? effectiveSpan(node) : 12,
                      )}
                      {number(
                        ['pdf', 'html', 'shape'].includes(node?.kind || '')
                          ? 'Height (px)'
                          : 'Min height',
                        'minHeight',
                        ['pdf', 'html', 'shape'].includes(node?.kind || '')
                          ? 80
                          : 0,
                        2000,
                        node?.kind === 'pdf'
                          ? 600
                          : node?.kind === 'html'
                            ? 360
                            : 0,
                      )}
                    </div>
                  )}
                  <Choice
                    label="Alignment"
                    value={node?.align || 'left'}
                    options={[
                      ['left', 'Left'],
                      ['center', 'Center'],
                      ['right', 'Right'],
                    ]}
                    onChange={(v) => patch({ align: v as CanvasNode['align'] })}
                  />
                </>,
              )}
              {node &&
                selected.length === 1 &&
                group(
                  'responsive',
                  'Screen sizes',
                  false,
                  <SceneControls
                    mode="layout"
                    key={node.id}
                    node={node}
                    patch={patch}
                    viewport={viewport}
                  />,
                )}
              {node?.kind !== 'shape' &&
                group(
                  'appearance',
                  'Appearance',
                  false,
                  <>
                    {color('Fill', 'background', '#ffffff')}
                    {color('Text', 'textColor', '#222b25')}
                    <div className="studio-grid">
                      {number('Corner radius', 'radius', 0, 200, 0)}
                      {number('Opacity %', 'opacity', 10, 100, 100)}
                      {number('Border width', 'borderWidth', 0, 20, 0)}
                    </div>
                    {color('Border', 'borderColor', '#d3d9d5')}
                    <Choice
                      label="Shadow"
                      value={node?.shadow || 'none'}
                      options={[
                        ['none', 'None'],
                        ['soft', 'Soft'],
                        ['raised', 'Raised'],
                      ]}
                      onChange={(v) =>
                        patch({ shadow: v as CanvasNode['shadow'] })
                      }
                    />
                  </>,
                )}

              {node &&
                selected.length === 1 &&
                group(
                  'scene',
                  <>
                    Animation timeline{' '}
                    {node.track || node.scene ? (
                      <span className="studio-motion-count">
                        {node.scene ? 'Section' : 'Animated'}
                      </span>
                    ) : null}
                  </>,
                  false,
                  <SceneControls
                    mode="motion"
                    onCanvas={canAnimate ? animate : undefined}
                    key={node.id}
                    node={node}
                    patch={patch}
                    viewport={viewport}
                    sceneName={(() => {
                      let parent = node.parentId;
                      while (parent) {
                        const item = current.nodes.find((n) => n.id === parent);
                        if (item?.scene) return item.name || 'Parent scene';
                        parent = item?.parentId;
                      }
                      return undefined;
                    })()}
                  />,
                )}
              {group(
                'spacing',
                'Spacing',
                false,
                <div className="studio-grid">
                  {number('Padding X', 'paddingX', 0, 160, node?.padding || 0)}
                  {number('Padding Y', 'paddingY', 0, 160, node?.padding || 0)}
                  {number('Margin top', 'marginTop', 0, 200, 0)}
                  {number('Margin bottom', 'marginBottom', 0, 200, 0)}
                </div>,
              )}

              {node &&
                group(
                  'advanced',
                  controller.workspace.embedded && !advanced
                    ? 'Layer options'
                    : 'Advanced settings',
                  false,
                  <>
                    {advanced}
                    <Choice
                      label="Interaction"
                      value={node.behavior ?? ''}
                      options={[
                        ['', 'None'],
                        ['float', 'Float'],
                        ['parallax', 'Move on scroll'],
                        ...(node.kind === 'section'
                          ? ([
                              ['navigation', 'Section navigation'],
                              ['marquee', 'Scrolling row'],
                            ] as [string, string][])
                          : []),
                        ...(node.kind === 'button' && !node.linkTo
                          ? ([
                              ['find-links', 'Find page links'],
                              ['toggle-motion', 'Pause or resume motion'],
                            ] as [string, string][])
                          : []),
                      ]}
                      onChange={(v) =>
                        patch({
                          behavior: (v || undefined) as CanvasNode['behavior'],
                        })
                      }
                    />
                    {node.kind === 'text' && (
                      <Choice
                        label="Heading level"
                        value={String(node.headingLevel || 2)}
                        options={[
                          ['1', 'Page heading (H1)'],
                          ['2', 'Section (H2)'],
                          ['3', 'Subsection (H3)'],
                        ]}
                        onChange={(level) =>
                          patch({
                            headingLevel:
                              level === '1' ? 1 : level === '3' ? 3 : undefined,
                          })
                        }
                      />
                    )}
                    {!primaryLink && link}
                    {mediaKinds.includes(node.kind) &&
                      node.kind !== 'image' &&
                      fit}
                    {node && (
                      <label
                        htmlFor="studio-control-4"
                        className="studio-field"
                      >
                        <span>Layer name</span>
                        <Input
                          id="studio-control-4"
                          value={node.name ?? node.title}
                          maxLength={100}
                          onChange={(e) =>
                            patch({ name: e.target.value }, 'name')
                          }
                          onBlur={() => dispatch({ type: 'end' })}
                        />
                      </label>
                    )}
                    {node &&
                      !['template', 'button', 'section'].includes(
                        node.kind,
                      ) && (
                        <Choice
                          label="Containing section"
                          value={
                            node.parentItemId
                              ? `${node.parentId}:${node.parentItemId}`
                              : node.parentId || ''
                          }
                          options={[
                            ['', 'Page (top level)'],
                            ...current.nodes
                              .filter(
                                (n) =>
                                  [
                                    'section',
                                    'template',
                                    'accordion',
                                    'text',
                                  ].includes(n.kind) &&
                                  !descendants(current, [node.id]).includes(
                                    n.id,
                                  ) &&
                                  !nodeLocked(current, n.id),
                              )
                              .flatMap((n) =>
                                n.kind === 'accordion'
                                  ? (n.items || []).map(
                                      (item) =>
                                        [
                                          `${n.id}:${item.id}`,
                                          `${n.name || n.title || 'Collapsible'} / ${item.title}`,
                                        ] as [string, string],
                                    )
                                  : [
                                      [n.id, n.name || n.title || n.kind] as [
                                        string,
                                        string,
                                      ],
                                    ],
                              ),
                          ]}
                          onChange={(destination) => {
                            const [parentId, parentItemId] =
                              destination.split(':');
                            patch({
                              parentId: parentId || undefined,
                              parentItemId,
                            });
                          }}
                        />
                      )}
                    {node && (
                      <>
                        <div className="studio-grid">
                          <button
                            type="button"
                            disabled={disabled || nodeLocked(current, node.id)}
                            onClick={() => arrange('front')}
                          >
                            <Layers size={14} /> Bring to front
                          </button>
                          <button
                            type="button"
                            disabled={disabled || nodeLocked(current, node.id)}
                            onClick={() => arrange('back')}
                          >
                            <Layers size={14} /> Send to back
                          </button>
                        </div>
                        {number('Layer order', 'zIndex', -1000000, 1000000, 0)}
                        <p className="studio-help">
                          Higher layers cover lower layers in the same
                          container. Move pictures to overlap them; their
                          reading order stays unchanged.
                        </p>
                      </>
                    )}
                    {node &&
                      ['section', 'template', 'text'].includes(node.kind) && (
                        <Choice
                          label="Children layout"
                          value={node.layoutMode || 'flow'}
                          options={[
                            ['flow', 'Responsive flow'],
                            ['free', 'Free placement'],
                          ]}
                          onChange={(mode) =>
                            patch({ layoutMode: mode as 'free' | 'flow' })
                          }
                        />
                      )}
                    {node &&
                      [
                        'text',
                        'section',
                        'template',
                        'image',
                        'accordion',
                      ].includes(node.kind) && (
                        <div className="studio-field">
                          <label className="studio-upload">
                            <Plus size={16} />{' '}
                            {uploading
                              ? `Uploading ${progress}%`
                              : 'Add images'}
                            <input
                              type="file"
                              multiple
                              accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                              disabled={
                                disabled ||
                                (node.kind === 'accordion' && !insertItem) ||
                                Boolean(
                                  insertContainer &&
                                  nodeLocked(current, insertContainer.id),
                                )
                              }
                              onChange={(e) => {
                                const files = Array.from(e.target.files || []);
                                e.target.value = '';
                                void addImages(files);
                              }}
                            />
                          </label>
                          <p className="studio-help">
                            Adds separate image layers inside the selected text
                            or section. Select several files to add them
                            together. Choose a subsection first for a
                            collapsible.
                          </p>
                        </div>
                      )}
                    {node &&
                      node.kind !== 'button' &&
                      (!controller.workspace.embedded ||
                        node.indexHidden ||
                        node.indexLabel !== undefined) &&
                      group(
                        'index',
                        <>
                          <span>Page index</span>
                          <em className="studio-group-status">
                            {node.indexHidden
                              ? 'Hidden'
                              : node.indexLabel !== undefined
                                ? 'Custom'
                                : 'Auto'}
                          </em>
                        </>,
                        node.kind === 'section',
                        <>
                          <Choice
                            label="Right-side index entry"
                            value={
                              node.indexHidden
                                ? 'hidden'
                                : node.indexLabel !== undefined
                                  ? 'custom'
                                  : 'auto'
                            }
                            options={[
                              [
                                'auto',
                                node.kind === 'section'
                                  ? 'Headings inside it'
                                  : 'Use its heading',
                              ],
                              ['custom', 'Custom label'],
                              ['hidden', 'Hide from index'],
                            ]}
                            onChange={(mode) =>
                              patch(
                                mode === 'custom'
                                  ? {
                                      indexLabel:
                                        node.indexLabel ??
                                        (
                                          node.title ||
                                          node.name ||
                                          'Section'
                                        ).slice(0, 120),
                                      indexHidden: undefined,
                                    }
                                  : mode === 'hidden'
                                    ? {
                                        indexLabel: undefined,
                                        indexHidden: true,
                                      }
                                    : {
                                        indexLabel: undefined,
                                        indexHidden: undefined,
                                      },
                              )
                            }
                          />
                          {node.indexLabel !== undefined &&
                            !node.indexHidden && (
                              <label
                                htmlFor="studio-index-label"
                                className="studio-field"
                              >
                                <span>Index label</span>
                                <Input
                                  id="studio-index-label"
                                  value={node.indexLabel}
                                  maxLength={120}
                                  placeholder="Shown when hovering the marker"
                                  onChange={(e) =>
                                    patch(
                                      { indexLabel: e.target.value },
                                      'index-label',
                                    )
                                  }
                                  onBlur={() => dispatch({ type: 'end' })}
                                />
                              </label>
                            )}
                          <p className="studio-help">
                            {(() => {
                              const listed = pageIndex
                                .filter((entry) => entry.layerId === node.id)
                                .map((entry) => entry.label);
                              return listed.length
                                ? 'Listed as: ' + listed.join(' · ')
                                : node.indexHidden
                                  ? 'Not listed in the page indexes.'
                                  : 'Not listed yet — add a heading or choose Custom label.';
                            })()}
                          </p>
                        </>,
                      )}
                    {!textStyle && typography}
                    {node &&
                      (!controller.workspace.embedded ||
                        node.kind !== 'template') && (
                        <p className="studio-kind-hint">
                          {sponsorNode
                            ? 'Sponsor logo — fits the responsive grid. Drag logos in Layers to reorder.'
                            : kindHints[node.kind]}
                        </p>
                      )}
                  </>,
                )}
            </fieldset>
            {node?.locked && (
              <p className="studio-help">
                This layer is locked. Unlock it in Layers to change it.
              </p>
            )}
            {node?.kind === 'template' && (
              <p className="studio-help">
                Double-click text on the canvas to edit it. Template sections
                can be hidden and restored. Add text or media sections for
                independently editable copies.
              </p>
            )}
            <div className="studio-actions">
              <button
                title="Move up (Alt ↑)"
                disabled={disabled || !editable}
                onClick={() => reorder(-1)}
              >
                <ArrowUp size={16} />
              </button>
              <button
                title="Move down (Alt ↓)"
                disabled={disabled || !editable}
                onClick={() => reorder(1)}
              >
                <ArrowDown size={16} />
              </button>
              <button
                title="Duplicate custom sections (Ctrl/⌘ D)"
                disabled={
                  disabled ||
                  !selected.some((id) => {
                    const n = current.nodes.find((n) => n.id === id);
                    return n && !n.locked && n.kind !== 'template';
                  })
                }
                onClick={duplicate}
              >
                <Copy size={16} />
              </button>
              <button
                title="Delete selected section"
                disabled={disabled || !editable}
                onClick={remove}
              >
                <Trash2 size={16} />
              </button>
            </div>
          </>
        )}
        {!controller.workspace.embedded && panel === 'design' && (
          <PageChanges controller={controller} />
        )}
      </div>
    </aside>
  );
}
