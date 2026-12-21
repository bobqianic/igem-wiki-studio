'use client';
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from '@/components/ui/resizable';
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useLayoutEffect,
  useImperativeHandle,
  useState,
} from 'react';
const Designer = lazy(() =>
  import('./editor/designer/designer').then((m) => ({ default: m.Designer })),
);
import { useStudioController } from './editor/use-studio-controller';
import { useCanvasFiles } from './editor/canvas-files';
import { nodeLocked } from './canvas-schema';
import { patchNodes } from './studio-engine';
import {
  EquationPopup,
  anchorFor,
  inlineAt,
  type Anchor,
  type Formula,
} from './editor/canvas-equation';
import { InsertElement } from './studio-insert-menu';

import type { DesignTools } from './editor/designer/designer';
import { Sidebar } from './editor/brief/sidebar';
import { ToolTabs } from './editor/brief/tool-tabs';
import { StudioHeader } from './editor/header';
import { StudioLayers } from './editor/layers';
import { StudioStage } from './editor/stage';
import { StudioInspector, PageChanges } from './editor/inspector';
import { StudioOverlays } from './editor/overlays';

export type LayoutStatus = {
  blocked: boolean;
  savingLayout?: boolean;
  backup?: import('./editor/draft-backup').BackupStatus;
  fieldBackup?: import('./editor/draft-backup').BackupStatus;
  sidebar?: boolean;
  inline?: boolean;
  page?: string;
  layout?: string;
};
export type CanvasRequest = {
  kind: 'element' | 'sidebar' | 'return';
  key: string;
};
export type LayoutDock = {
  equationAction?: import('react').RefObject<
    ((id: string, anchor: Anchor) => void) | null
  >;
  cropAction?: import('react').RefObject<
    ((image: HTMLImageElement) => void) | null
  >;
  tools: DesignTools;
  request?: CanvasRequest;
  spatial: boolean;
  preview: boolean;
  showCanvas: () => void;
  width: number;
  panel: boolean;
  status: (status: LayoutStatus) => void;
  inspect: (target: string) => void;
  hide: () => void;
};
export function StudioEditor(
  props: Parameters<typeof useStudioController>[0] & { dock?: LayoutDock },
) {
  const { dock } = props;
  const controller = useStudioController(props);
  const { rail, showRail, setSidebarTab, setPanel } = controller.workspace;
  const {
    panelLayout,
    layersPanel,
    inspectorPanel,
    setLayersHidden,
    setInspectorHidden,
  } = controller.workspace;
  const { designTarget, setDesignTarget } = controller.workspace;
  const embedded = !!dock;
  useEffect(() => {
    if (embedded) return;
    const resize = () => {
      if (window.innerWidth < 930) {
        inspectorPanel.current?.collapse();
        if (window.innerWidth < 850) layersPanel.current?.collapse();
      }
    };
    resize();
    const m = window.matchMedia('(max-width:929px)');
    m.addEventListener('change', resize);
    return () => m.removeEventListener('change', resize);
  }, [layersPanel, inspectorPanel, embedded]);
  const [sidebar, openSidebar] = useState<{ key: string }>();
  const { tools, request, spatial } = dock || {};
  const { overlay: filePreview, cropImage } = useCanvasFiles(
    controller,
    !dock?.preview &&
      !tools?.reviewing &&
      !tools?.busy &&
      !controller.preview.preview &&
      designTarget === null,
    !dock || !!spatial,
    () => openSidebar(undefined),
    tools?.quick,
  );
  useImperativeHandle(dock?.cropAction, () => cropImage, [cropImage]);
  const [math, setMath] = useState<{
    id: string;
    field: 'body' | 'title' | 'caption' | 'linkLabel';
    text: string;
    formula: Formula;
  }>();
  const openEquation = (id: string, anchor: Anchor) => {
    const { currentRef, disabled } = controller.document;
    const n = currentRef.current.nodes.find((item) => item.id === id);
    if (
      disabled ||
      !n ||
      n.kind !== 'equation' ||
      nodeLocked(currentRef.current, id)
    )
      return;
    setMath({
      id,
      field: 'body',
      text: n.body,
      formula: {
        anchor,
        start: 0,
        end: n.body.length,
        source: n.body,
        open: '',
        close: '',
        existing: true,
      },
    });
  };
  useImperativeHandle(dock?.equationAction, () => openEquation);
  const previous = useRef<
    { key: string; layer: string; request?: CanvasRequest } | undefined
  >(undefined);
  const layer = controller.selection.selected[0] || '';
  const fieldBackup = controller.document.fieldBackup;
  const savingLayout =
    ((controller.document.changed && !controller.document.unfinished) ||
      fieldBackup === 'saved') &&
    !controller.document.disabled &&
    !controller.inspector.elementText;
  const backup = controller.document.backup;
  const blocked =
    controller.document.dirty ||
    controller.document.disabled ||
    !!controller.inspector.elementText;
  const { setViewport } = controller.stage;
  const width = dock?.width;
  useLayoutEffect(() => {
    if (width !== undefined) setViewport(width || 1440);
  }, [setViewport, width]);
  // The template picker can address descendants of a layout layer. Keep
  // that exact key when the containing layer is selected in the same render.
  useLayoutEffect(() => {
    if (!tools || tools.reviewing) return;
    const before = previous.current;
    const key = tools.selected;
    const section = key.split(':')[0];
    const requested = request && request !== before?.request;
    previous.current = { key, layer, request };
    if (requested) {
      openSidebar(request.kind === 'sidebar' ? request : undefined);
      setPanel('design');
      if (request.kind !== 'element') return;
    }
    if (!before || requested || before.key !== key) {
      const id =
        section ||
        (requested && request.kind === 'element'
          ? request.key.split(':')[0]
          : '');
      if (id && controller.document.current.nodes.some((n) => n.id === id)) {
        if (
          layer !== id ||
          controller.selection.selected.length > 1 ||
          requested
        )
          controller.selection.select(id);
      } else if (layer) {
        previous.current.layer = '';
        controller.selection.setSelected([]);
        controller.selection.setTarget(null);
        controller.selection.setMultiTargets([]);
      }
    } else if (layer !== before.layer && layer !== section) {
      tools.selectLayer(layer);
    }
  });
  useEffect(() => {
    if (!spatial || !layer) return;
    const frame = requestAnimationFrame(() =>
      controller.stage.artboard.current
        ?.querySelector('[data-layer-id="' + CSS.escape(layer) + '"]')
        ?.scrollIntoView({ block: 'nearest' }),
    );
    return () => cancelAnimationFrame(frame);
  }, [spatial]);
  const status = dock?.status;
  const { current, changed, page } = controller.document;
  const inline = !!controller.inspector.elementText;
  useLayoutEffect(() => {
    status?.({
      blocked,
      savingLayout,
      fieldBackup,
      backup,
      sidebar: !!sidebar,
      inline,
      page,
      layout: changed ? JSON.stringify(current) : undefined,
    });
  }, [
    status,
    blocked,
    savingLayout,
    fieldBackup,
    backup,
    sidebar,
    inline,
    page,
    changed,
    current,
  ]);
  const inspect = dock?.inspect;
  const showingProperties =
    !sidebar &&
    rail === 'properties' &&
    controller.workspace.panel === 'design' &&
    controller.selection.selected.length <= 1 &&
    (!layer || !!tools?.selected);

  useEffect(() => {
    if (inspect && designTarget !== null) {
      setDesignTarget(null);
      inspect(designTarget);
    }
  }, [inspect, designTarget, setDesignTarget]);
  const { drag } = controller.stage;
  const { preview } = controller.preview;
  const { elementText, inlineText } = controller.inspector;
  return (
    <div
      className={dock ? 'studio unified-layout' : 'studio'}
      data-rail={dock?.panel}
      data-spatial={spatial}
      data-preview={dock?.preview}
      aria-label="Responsive page editor"
      onDoubleClickCapture={(event) => {
        if (
          preview ||
          dock?.preview ||
          controller.document.disabled ||
          !(event.target instanceof Element)
        )
          return;
        const el = event.target;
        const id = el.closest<HTMLElement>('.studio-artboard [data-layer-id]')
          ?.dataset.layerId;
        if (!id || nodeLocked(current, id)) return;
        const eq = el.closest(
          '.media-equation .equation-render,.media-equation .equation-error,.media-equation .equation-placeholder',
        );
        if (eq) {
          event.preventDefault();
          event.stopPropagation();
          openEquation(id, anchorFor(eq));
          return;
        }
        const field = el.closest<HTMLElement>('[data-node-text]');
        const property = field?.dataset.nodeText;
        if (
          !field ||
          (property !== 'title' &&
            property !== 'body' &&
            property !== 'linkLabel')
        )
          return;
        const text = current.nodes.find((n) => n.id === id)?.[property];
        const formula = text && inlineAt(text, field, el);
        if (!text || !formula) return;
        event.preventDefault();
        event.stopPropagation();
        setMath({ id, field: property, text, formula });
      }}
      onClickCapture={(e) => {
        const hit = e.target instanceof Element ? e.target : null;
        const instance = hit?.closest('[data-design-instance]');
        if (
          instance &&
          designTarget === null &&
          instance.closest('.studio-artboard') &&
          !preview
        ) {
          e.preventDefault();
          e.stopPropagation();
          if (!controller.document.dirty && !controller.document.disabled) {
            const block =
              hit
                ?.closest('[data-design-block]')
                ?.getAttribute('data-design-block') || '';
            setDesignTarget(
              '@' + instance.getAttribute('data-design-instance') + '/' + block,
            );
          } else
            controller.document.setNotice(
              'Finish the current edit to open this component.',
            );
          return;
        }
        if (drag.suppressClick()) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      {!dock && <StudioHeader controller={controller} />}
      <ResizablePanelGroup
        inert={preview || Boolean(elementText && inlineText)}
        orientation="horizontal"
        defaultLayout={panelLayout.defaultLayout}
        onLayoutChanged={panelLayout.onLayoutChanged}
        className={
          'studio-workspace' + (preview ? ' studio-workspace-hidden' : '')
        }
      >
        {!dock && (
          <>
            <ResizablePanel
              id="layers"
              panelRef={layersPanel}
              collapsible
              collapsedSize={0}
              onResize={(size) => setLayersHidden(size.inPixels < 1)}
              defaultSize="208px"
              minSize="160px"
              maxSize="420px"
              className="studio-panel"
            >
              <StudioLayers controller={controller} />
            </ResizablePanel>
            <ResizableHandle
              withHandle
              className="studio-panel-divider"
              aria-label="Resize layers panel"
            />
          </>
        )}
        <ResizablePanel id="canvas" minSize="220px" className="studio-panel">
          <StudioStage
            controller={controller}
            active={!dock || dock.spatial}
            transforms={spatial ? tools?.quick : undefined}
            onCrop={cropImage}
            design={tools?.canvas.design}
          />
        </ResizablePanel>
        {(!dock || dock.panel) && (
          <>
            <ResizableHandle
              withHandle
              className="studio-panel-divider"
              aria-label="Resize properties panel"
            />
            <ResizablePanel
              id="inspector"
              panelRef={inspectorPanel}
              collapsible={!dock}
              collapsedSize={0}
              onResize={(size) => setInspectorHidden(size.inPixels < 1)}
              defaultSize={dock ? '344px' : '284px'}
              minSize="240px"
              maxSize="680px"
              className="studio-panel"
            >
              {dock ? (
                <div className="unified-rail nb-properties">
                  <ToolTabs
                    current={sidebar ? 'sidebar' : rail}
                    hide={dock.hide}
                    locked={dock.tools.reviewing || dock.tools.busy}
                    choose={(v) => {
                      openSidebar(v === 'sidebar' ? { key: '' } : undefined);
                      if (v === 'sidebar') dock.showCanvas();
                      if (v === 'pages' || v === 'layers') {
                        showRail(v);
                        setSidebarTab(v);
                      } else setPanel('design');
                    }}
                  />
                  {!spatial &&
                    !sidebar &&
                    !dock.tools.reviewing &&
                    (rail === 'layers' || rail === 'properties') && (
                      <InsertElement
                        controller={controller}
                        disabled={dock.tools.busy}
                      />
                    )}
                  {dock.tools.reviewing ? (
                    dock.tools.properties()
                  ) : sidebar ? (
                    <>
                      <Sidebar
                        controller={controller}
                        request={sidebar}
                        tools={dock.tools}
                      />
                      {dock.tools.designBar}
                    </>
                  ) : rail !== 'properties' ? (
                    <StudioLayers
                      controller={controller}
                      shortcuts={{
                        header: tools?.headerKey,
                        customNav: tools?.customNav,
                        footer: tools?.footerKey,
                        open: (key) => {
                          showRail('properties');
                          dock.inspect(key);
                        },
                      }}
                    />
                  ) : !showingProperties ? (
                    <StudioInspector controller={controller} />
                  ) : (
                    dock.tools.properties(
                      layer ? (
                        <details className="section-settings" key={layer}>
                          <summary>
                            Section layout{' '}
                            <span>
                              {controller.selection.node?.name ||
                                controller.selection.node?.title}
                            </span>
                          </summary>
                          <StudioInspector controller={controller} />
                        </details>
                      ) : (
                        <div className="section-settings">
                          <StudioInspector controller={controller} />
                        </div>
                      ),
                      <PageChanges controller={controller} />,
                      layer &&
                        layer === tools?.selected &&
                        controller.selection.node &&
                        controller.selection.node.kind !== 'template' &&
                        !controller.document.builtins.some(
                          (b) => b.id === layer,
                        )
                        ? (extra) => (
                            <div
                              className="section-settings page-element"
                              key={layer}
                            >
                              <StudioInspector
                                controller={controller}
                                advanced={extra}
                              />
                            </div>
                          )
                        : undefined,
                    )
                  )}
                  {dock.tools.dirty &&
                    !dock.tools.reviewing &&
                    !showingProperties &&
                    !sidebar &&
                    dock.tools.designBar}
                  <StudioHeader
                    controller={controller}
                    embedded
                    draft={dock.tools.dirty}
                    redoDesign={dock.tools.redoDesign}
                    undoDesign={dock.tools.undoDesign}
                    saveDesign={dock.tools.saveDesign}
                    savingDesign={dock.tools.saving}
                  />
                </div>
              ) : (
                <StudioInspector controller={controller} />
              )}
            </ResizablePanel>
          </>
        )}
      </ResizablePanelGroup>
      {math && (
        <EquationPopup
          formula={math.formula}
          text={math.text}
          maxLength={
            math.field === 'body'
              ? 12000
              : math.field === 'title'
                ? 300
                : math.field === 'caption'
                  ? 2000
                  : 150
          }
          onCancel={() => setMath(undefined)}
          onSave={(value) => {
            const { currentRef, disabled, setError } = controller.document;
            const layout = currentRef.current;
            const node = layout.nodes.find((n) => n.id === math.id);
            if (
              disabled ||
              !node ||
              nodeLocked(layout, math.id) ||
              node[math.field] !== math.text
            ) {
              setError(
                'This element changed. Reopen it to edit the latest equation.',
              );
            } else if (value !== math.text) {
              controller.actions.edit(
                patchNodes(layout, [math.id], { [math.field]: value }),
              );
            }
            setMath(undefined);
          }}
        />
      )}
      {filePreview}
      <StudioOverlays
        controller={controller}
        design={spatial ? tools?.canvas.design : undefined}
      />
      {!dock && designTarget !== null && (
        <Suspense fallback={<output>Opening template…</output>}>
          <Designer
            controller={controller}
            initialTarget={designTarget}
            close={() => {
              setDesignTarget(null);
              const url = new URL(location.href);
              if (url.searchParams.has('design')) {
                url.searchParams.delete('design');
                url.searchParams.set('manual', '1');
                window.history.replaceState(null, '', url);
              }
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
