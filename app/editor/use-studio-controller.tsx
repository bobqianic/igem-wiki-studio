'use client';
import { focusLinkSettings } from './object-link';
import { useSourceResume, useSourceCapture } from './source-state';
import { type CanvasContextValue } from '../page-canvas';
import {
  type CanvasLayout,
  nodeLocked,
  type CanvasNode,
  hierarchyOrder,
  descendants,
  type BlockKind,
  newNode,
} from '../canvas-schema';
import type { InsertDestination } from '../document/operations';
import { type Builtin } from '../canvas-surface';
import { pageCatalog, parseRemovedPages, REMOVED_PAGES } from '../custom-pages';
import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { draftScope, useDraftBackup } from './draft-backup';
import { useDraftSlot } from './draft-sync';
import { useDocumentSession } from './use-document-session';
import { pageDiffFiles } from '../page-diff';
import { usePanelRef, useDefaultLayout } from 'react-resizable-panels';
import { parseHeader, HEADER_FIELD, type HeaderDesign } from '../header-design';
import { startWebsiteAccessibility } from '../site-accessibility';
import { type DesignTarget, pickDesignTarget } from '../studio-target';
import {
  patchNodes,
  duplicateNodes,
  removeNodes,
  same,
  moveBefore,
  insertNode,
  stackNode,
} from '../studio-engine';
import { studioStorage } from '../studio-storage';
import { filterLayerIds, layerBreadcrumb } from '../studio-view';
import { layerTreeRows } from '../studio-layer-tree';
import {
  normalizePdfPlacementCss,
  applySelectionStyle,
} from '../selection-style';
import { useCanvasObjectMove } from '../selection-move';
import { canvasGestures } from './canvas-gestures';
import { useLayerDrag } from '../use-layer-drag';
import { preparePageSwitch } from '../studio-navigation';
import { newReference } from '../references-editor';
import { htmlExample } from '../html-document';
import { newAccordionItem } from '../accordion-editor';
import { type SiteMenu, validMenu, SITE_MENU } from '../site-menu';
import { templateFor } from '../templates';
import { projectFetch } from '../project-api';
import { sectionIndexTargets, sectionIndexLabel } from '../section-navigator';
import { useLayoutPersistence } from './use-layout-persistence';
import { type LivePeer } from '../live-sync';
import { uploadMedia } from '../upload-media';
import { StudioNumber } from '../studio-number';
import { HexColorPicker } from '../hex-color-picker';
import { kinds, PEER_FOCUS } from './controls';

export function useStudioController({
  page,
  ctx,
  layout,
  version,
  builtins,
  dock,
}: {
  page: string;
  ctx: CanvasContextValue;
  layout: CanvasLayout;
  version: number;
  builtins: Builtin[];
  dock?: {
    spatial: boolean;
    preview: boolean;
    tools: { dirty: boolean; reviewing: boolean };
  };
}) {
  const embedded = Boolean(dock);
  const studioPages = [
    { slug: 'home', title: 'Home', group: 'Overview' },
    ...pageCatalog(ctx.data),
  ];
  const [pendingPage, setPendingPage] = useState<string | null>(null);
  const [resolving, setResolving] = useState(false);
  const [newPageOpen, setNewPageOpen] = useState(false);
  const [duplicateSource, setDuplicateSource] = useState<string | undefined>();
  const [newTitle, setNewTitle] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [pageError, setPageError] = useState('');
  const [designTarget, setDesignTarget] = useState<string | null>(() =>
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('design') === '1' &&
    !dock
      ? ''
      : null,
  );
  const recoveryScope = dock ? draftScope(ctx) : undefined;
  const fields = useDraftSlot(recoveryScope, 'fields');
  const recovered = fields.initial?.page === page ? fields.initial : undefined;
  const session = useDocumentSession(
    layout,
    version,
    builtins,
    page,
    recoveryScope,
  );
  const {
    base,
    setBase,
    history,
    dispatch,
    current,
    currentRef,
    changed,
    conflict,
    setConflict,
    trackSave,
  } = session;
  const [diffBaseline] = useState(() =>
    pageDiffFiles(page, base.layout, ctx.data),
  );
  const [layerQuery, setLayerQuery] = useState('');
  const [layerKind, setLayerKind] = useState('all');
  const layersPanel = usePanelRef(),
    inspectorPanel = usePanelRef();
  const [layersHidden, setLayersHidden] = useState(false),
    [inspectorHidden, setInspectorHidden] = useState(false);
  const [previewAnchor, setPreviewAnchor] = useState<{
    id: string;
    visit: number;
  } | null>(null);
  const [inlineText, setInlineText] = useState(false);
  const [htmlInteraction, setHtmlInteraction] = useState<{
    id: string;
    selection: string[];
  } | null>(null);
  const [collapsed, setCollapsed] = useState<string[]>(() => {
    // Long image groups can fill the entire sidebar. Expand a selected path on demand.
    const children = new Map<string, number>();
    for (const n of current.nodes) {
      if (n.parentId && !n.deleted)
        children.set(n.parentId, (children.get(n.parentId) || 0) + 1);
    }
    return [...children].filter(([, count]) => count > 5).map(([id]) => id);
  });
  const layerListRef = useRef<HTMLDivElement>(null);
  const [accordionSelection, setAccordionSelection] = useState<{
    layerId: string;
    itemId: string;
  } | null>(null);
  const [accordionFocus, setAccordionFocus] = useState<{ id: string }>();
  const [insertInside, setInsertInside] = useState(true);
  const revealInserted = useRef<string | null>(null);
  const dropStageTop = useRef<number | undefined>(undefined);
  const restoredSourceState = useSourceResume();
  const [selected, setSelected] = useState<string[]>(
      restoredSourceState?.selected || [],
    ),
    [panel, updatePanel] = useState<'design' | 'header' | 'loading'>(
      recovered?.header ? (recovered.loading ? 'loading' : 'header') : 'design',
    );
  const [viewport, setViewport] = useState(
      restoredSourceState?.viewport ||
        (typeof window !== 'undefined' && window.innerWidth < 900
          ? window.innerWidth < 550
            ? 390
            : 820
          : 1440),
    ),
    [zoom, setZoom] = useState(restoredSourceState?.zoom || 0.6),
    [preview, setPreview] = useState(Boolean(restoredSourceState?.preview)),
    [previewOpened, setPreviewOpened] = useState(
      Boolean(restoredSourceState?.preview),
    ),
    [height, setHeight] = useState(1000);
  const [notice, setNotice] = useState(''),
    [error, setError] = useState(''),
    [uploading, setUploading] = useState(false),
    [progress, setProgress] = useState(0);
  const [textEdit, setTextEdit] = useState<{
    id: string;
    value: string;
    original: string;
    version: number;
  } | null>(() =>
    recovered?.header ? { ...recovered.header, id: HEADER_FIELD } : null,
  );
  const headerDesign = parseHeader(
    textEdit?.id === HEADER_FIELD
      ? textEdit.value
      : ctx.data[HEADER_FIELD]?.value,
  );
  function changeHeader(design: HeaderDesign) {
    const row = ctx.data[HEADER_FIELD] || { value: '{}', version: 0 };
    setTextEdit((previous) => ({
      id: HEADER_FIELD,
      value: JSON.stringify(design),
      original: previous?.id === HEADER_FIELD ? previous.original : row.value,
      version: previous?.id === HEADER_FIELD ? previous.version : row.version,
    }));
  }
  function openHeader(nextPanel: 'header' | 'loading' = 'header') {
    if (textDirty && textEdit?.id !== HEADER_FIELD) {
      setError(
        'Save or cancel the current text edit before editing the header.',
      );
      return;
    }
    setSelected([]);
    setTarget(null);
    setPanel(nextPanel);
  }
  const artboard = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!preview && artboard.current)
      return startWebsiteAccessibility(
        'preview:' + (ctx.projectId || 'default'),
        artboard.current,
      );
  }, [preview, ctx.projectId]);
  const [target, setTarget] = useState<DesignTarget | null>(null);
  // Elements picked with Shift/Ctrl/Cmd-click; styled together by the dock.
  const [multiTargets, setMultiTargets] = useState<DesignTarget[]>([]);
  const selectionAnchor = useRef<string | null>(null);
  const [marquee, setMarquee] = useState<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  } | null>(null);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const [aiLinkOpen, setAiLinkOpen] = useState(false);
  const [deletePageOpen, setDeletePageOpen] = useState(false);
  const [deletingPage, setDeletingPage] = useState(false);
  const [elementText, setElementText] = useState<{
    id: string;
    property: 'title' | 'body' | 'linkLabel';
    value: string;
  } | null>(() =>
    recovered?.text && current.nodes.some((n) => n.id === recovered.text?.id)
      ? recovered.text
      : null,
  );
  function editElementText(picked: DesignTarget | null, inline = false) {
    setInlineText(inline);
    if (
      !picked ||
      ctx.locked ||
      ctx.busy ||
      nodeLocked(currentRef.current, picked.layerId)
    )
      return;
    if (picked.fieldId) ctx.beginText?.(picked.fieldId);
    else if (picked.textProperty) {
      const item = currentRef.current.nodes.find(
        (n) => n.id === picked.layerId,
      );
      if (item)
        setElementText({
          id: item.id,
          property: picked.textProperty,
          value:
            item[picked.textProperty] ||
            (picked.textProperty === 'linkLabel' ? item.title || 'Button' : ''),
        });
    }
  }

  function saveElementText() {
    if (
      !elementText ||
      disabled ||
      nodeLocked(currentRef.current, elementText.id)
    )
      return;
    edit(
      patchNodes(currentRef.current, [elementText.id], {
        [elementText.property]: elementText.value,
      }),
    );
    setElementText(null);
  }
  function editSelectedLink() {
    setPanel('design');
    focusLinkSettings();
  }
  const [rail, showRail] = useState<'properties' | 'layers' | 'pages'>(
    'properties',
  );
  function setPanel(next: 'design' | 'header' | 'loading') {
    if (dock) showRail('properties');
    if (next !== 'design' && inspectorPanel.current?.isCollapsed()) {
      if (window.innerWidth < 930) layersPanel.current?.collapse();
      inspectorPanel.current?.expand();
    }
    updatePanel(next);
  }
  const [pageQuery, setPageQuery] = useState('');
  const [sidebarTab, setSidebarTab] = useState<'layers' | 'pages'>('layers');
  useLayoutEffect(() => {
    const id = target?.layerId || selected.at(-1);
    if (!id || preview) return;
    const layout = currentRef.current;
    const ancestors = new Set<string>();
    let parent = layout.nodes.find((item) => item.id === id)?.parentId;
    while (parent && !ancestors.has(parent)) {
      ancestors.add(parent);
      parent = layout.nodes.find((item) => item.id === parent)?.parentId;
    }
    if (accordionSelection?.layerId === id) ancestors.add(id);
    let scrollFrame = 0;
    const frame = requestAnimationFrame(() => {
      if (!embedded) setSidebarTab('layers');
      setCollapsed((previous) =>
        previous.some((item) => ancestors.has(item))
          ? previous.filter((item) => !ancestors.has(item))
          : previous,
      );
      // Let the expanded rows mount before measuring the scroll region.
      scrollFrame = requestAnimationFrame(() => {
        const list = layerListRef.current;
        const row =
          (accordionSelection?.layerId === id
            ? list?.querySelector<HTMLElement>(
                `[data-studio-parent="${CSS.escape(id)}"][data-studio-item="${CSS.escape(accordionSelection.itemId)}"]`,
              )
            : null) ||
          list?.querySelector<HTMLElement>(
            `[data-studio-layer="${CSS.escape(id)}"]`,
          );
        if (!list || !row) return;
        // Scroll only Layers. scrollIntoView would also move the page canvas.
        const bounds = list.getBoundingClientRect(),
          item = row.getBoundingClientRect();
        if (item.top < bounds.top) list.scrollTop += item.top - bounds.top - 8;
        else if (item.bottom > bounds.bottom)
          list.scrollTop += item.bottom - bounds.bottom + 8;
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(scrollFrame);
    };
  }, [
    currentRef,
    selected,
    target,
    accordionSelection,
    preview,
    embedded,
    rail,
  ]);

  const [openPages, setOpenPages] = useState<string[]>(() => {
    try {
      const ids = JSON.parse(studioStorage.getItem('prion-open-pages') || '[]');
      return Array.isArray(ids)
        ? [
            ...new Set([
              ...ids.filter((id: unknown) =>
                studioPages.some((entry) => entry.slug === id),
              ),
              page,
            ]),
          ].slice(0, 80)
        : [page];
    } catch {
      return [page];
    }
  });
  useEffect(() => {
    studioStorage.setItem('prion-open-pages', JSON.stringify(openPages));
  }, [openPages]);
  const [autoFit, setAutoFit] = useState(true);
  const stageRef = useRef<HTMLDivElement>(null);
  const panelLayout = useDefaultLayout({
    id: dock ? 'studio-unified-rail-v1' : 'prion-studio-panels-v2',
    storage: studioStorage,
    panelIds: dock
      ? ['canvas', 'inspector']
      : ['layers', 'canvas', 'inspector'],
  });
  const disabled = ctx.busy || ctx.locked || uploading || Boolean(conflict);
  const textDirty = Boolean(textEdit && textEdit.value !== textEdit.original),
    unfinished =
      designTarget !== null ||
      textDirty ||
      uploading ||
      Boolean(
        elementText &&
        elementText.value !==
          (current.nodes.find((n) => n.id === elementText.id)?.[
            elementText.property
          ] || ''),
      );
  const dirty = changed || unfinished;
  const fieldRecord = useMemo(() => {
    const header =
      textDirty && textEdit?.id === HEADER_FIELD
        ? {
            value: textEdit.value,
            original: textEdit.original,
            version: textEdit.version,
          }
        : undefined;
    const text =
      elementText &&
      elementText.value !==
        (current.nodes.find((n) => n.id === elementText.id)?.[
          elementText.property
        ] || '')
        ? elementText
        : undefined;
    return header || text
      ? { page, header, loading: panel === 'loading', text }
      : undefined;
  }, [page, panel, textDirty, textEdit, elementText, current]);
  const fieldBackup = useDraftBackup(
    fields,
    !!recoveryScope && (!!recovered || !!fieldRecord || !fields.initial),
    fieldRecord,
  );
  const unprotected =
    unfinished &&
    (fieldBackup !== 'saved' || uploading || designTarget !== null);
  const node =
    selected.length === 1
      ? current.nodes.find((n) => n.id === selected[0])
      : undefined;
  const interactingHtmlId =
    !preview && htmlInteraction?.selection === selected
      ? htmlInteraction.id
      : undefined;
  const dockTarget = node
    ? target?.layerId === node.id
      ? target
      : {
          layerId: node.id,
          selector: `[data-layer-id="${node.id}"]`,
          label: node.name || node.title || node.kind,
        }
    : null;
  const layerTargets: DesignTarget[] =
    selected.length > 1 && !multiTargets.length
      ? selected.map((id) => {
          const n = current.nodes.find((item) => item.id === id);
          return {
            layerId: id,
            selector: `[data-layer-id="${id}"]`,
            label: n?.name || n?.title || n?.kind || id,
          };
        })
      : [];
  const styleTargets: DesignTarget[] =
    multiTargets.length > 1
      ? multiTargets
      : layerTargets.length
        ? layerTargets
        : dockTarget
          ? [dockTarget]
          : [];
  const dockAnchor =
    styleTargets.length > 1
      ? (target && styleTargets.find((t) => t.selector === target.selector)) ||
        styleTargets.at(-1)!
      : dockTarget;
  const styleLocked = styleTargets.some((t) => nodeLocked(current, t.layerId));
  const filteredLayers = useMemo(
    () => filterLayerIds(current, layerQuery, layerKind),
    [current, layerQuery, layerKind],
  );
  const layerNodes = useMemo(
    () => new Map(current.nodes.map((n) => [n.id, n])),
    [current.nodes],
  );
  const visibleLayerRows = useMemo(
    () =>
      layerTreeRows(current, filteredLayers ? [] : collapsed).filter(
        (row) => !filteredLayers || filteredLayers.has(row.id),
      ),
    [current, filteredLayers, collapsed],
  );
  const breadcrumbs = layerBreadcrumb(current, selected.at(-1));
  const zoomRef = useRef(zoom);
  useLayoutEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  const zoomAnchor = useRef<{
    selector?: string;
    x: number;
    y: number;
    screenX: number;
    screenY: number;
  } | null>(null);
  const selectionElement = useCallback(() => {
    return artboard.current?.querySelector<HTMLElement>(
      target?.selector || `[data-layer-id="${selected.at(-1)}"]`,
    );
  }, [target, selected]);
  const changeZoom = useCallback(
    (next: number, fitSelection = false) => {
      const area = stageRef.current,
        board = artboard.current;
      if (area && board && next !== zoomRef.current) {
        const bounds = area.getBoundingClientRect(),
          element = selectionElement();
        const r = (element || board).getBoundingClientRect();
        const centerX = bounds.left + area.clientWidth / 2,
          centerY = bounds.top + area.clientHeight / 2;
        const x = fitSelection
          ? r.left + r.width / 2
          : Math.max(r.left, Math.min(r.right, centerX));
        const y = fitSelection
          ? r.top + Math.min(r.height, area.clientHeight) / 2
          : Math.max(r.top, Math.min(r.bottom, centerY));
        zoomAnchor.current = {
          selector: element
            ? target?.selector || `[data-layer-id="${selected.at(-1)}"]`
            : undefined,
          x: (x - r.left) / zoomRef.current,
          y: (y - r.top) / zoomRef.current,
          screenX: fitSelection
            ? centerX
            : Math.max(bounds.left + 24, Math.min(bounds.right - 24, x)),
          screenY: fitSelection
            ? centerY
            : Math.max(bounds.top + 24, Math.min(bounds.bottom - 24, y)),
        };
      }
      setZoom(next);
    },
    [selectionElement, target, selected],
  );
  useLayoutEffect(() => {
    const anchor = zoomAnchor.current,
      area = stageRef.current,
      board = artboard.current;
    if (!anchor || !area || !board) return;
    zoomAnchor.current = null;
    const element = anchor.selector
      ? board.querySelector(anchor.selector)
      : board;
    if (!element) return;
    const r = element.getBoundingClientRect();
    area.scrollLeft += r.left + anchor.x * zoom - anchor.screenX;
    area.scrollTop += r.top + anchor.y * zoom - anchor.screenY;
  }, [zoom]);
  function fitSelected() {
    const element = selectionElement(),
      area = stageRef.current;
    if (!element || !area) return;
    const r = element.getBoundingClientRect();
    const next = Math.max(
      0.1,
      Math.min(
        1.5,
        (area.clientWidth - 56) / (r.width / zoom),
        (area.clientHeight - 80) / Math.min(r.height / zoom, 500),
      ),
    );
    setAutoFit(false);
    changeZoom(next, true);
    if (next === zoom)
      element.scrollIntoView({ block: 'center', inline: 'center' });
  }
  function openPreview() {
    if (preview) {
      setPreview(false);
      return;
    }
    const area = stageRef.current?.getBoundingClientRect();
    const visible =
      area &&
      Array.from(
        artboard.current?.querySelectorAll<HTMLElement>('[data-layer-id]') ||
          [],
      )
        .map((element) => ({ element, rect: element.getBoundingClientRect() }))
        .filter(
          ({ rect }) =>
            rect.bottom > area.top + 30 &&
            rect.top < area.bottom &&
            rect.height > 0,
        )
        .sort(
          (a, b) =>
            Math.abs(a.rect.top - area.top) - Math.abs(b.rect.top - area.top),
        )[0]?.element;
    const id = selected.at(-1) || visible?.dataset.layerId;
    setPreviewAnchor(id ? { id, visit: Date.now() } : null);
    setPreviewOpened(true);
    setPreview(true);
  }

  const moveObject = (picked: DesignTarget, x: number, y: number) => {
    if (disabled || nodeLocked(currentRef.current, picked.layerId)) return;
    try {
      const scope =
        viewport <= 760 ? 'mobile' : viewport <= 1000 ? 'tablet' : 'all';
      const element = artboard.current?.querySelector(picked.selector);
      let customCss = normalizePdfPlacementCss(
        currentRef.current.customCss || '',
        currentRef.current.nodes
          .filter((node) => node.kind === 'pdf')
          .map((node) => node.id),
      );
      if (element && getComputedStyle(element).display === 'inline')
        customCss = applySelectionStyle(
          customCss,
          picked.selector,
          'display',
          'inline-block',
          scope,
        );
      customCss = applySelectionStyle(
        customCss,
        picked.selector,
        'translate',
        `${x}px ${y}px`,
        scope,
      );
      edit({ ...currentRef.current, customCss });
      dispatch({ type: 'end' });
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not move this element.',
      );
    }
  };
  const [objectResizing, setObjectResizing] = useState(false);
  const objectDragging = useCanvasObjectMove({
    artboard,
    target: dockTarget,
    zoom,
    disabled: disabled || preview || Boolean(elementText),
    canMove: (id) => !nodeLocked(currentRef.current, id),
    onSelect: (picked) => {
      setSelected([picked.layerId]);
      setTarget(picked);
    },
    onMove: moveObject,
  });
  const { freeGesture, resize, spanKey, effectiveSpan } = canvasGestures({
    disabled,
    currentRef,
    viewport,
    zoom,
    dispatch,
    selectLayer(id) {
      setSelected([id]);
      setTarget(null);
      setPanel('design');
    },
  });
  const container =
    node &&
    (['section', 'template', 'accordion', 'text'].includes(node.kind)
      ? node
      : current.nodes.find((n) => n.id === node.parentId));
  const insertItem =
    container?.kind === 'accordion'
      ? container.items?.find(
          (item) =>
            item.id ===
            (accordionSelection?.layerId === container.id
              ? accordionSelection.itemId
              : node?.parentItemId),
        )
      : undefined;
  const insertContainer =
    container?.kind === 'accordion' && !insertItem ? undefined : container;
  const sponsorNode =
    node?.kind === 'image' &&
    Boolean(builtins.find((b) => b.id === node.parentId)?.sponsorGrid);
  const editable = selected.some((id) => !nodeLocked(current, id));

  const allowUnload = useRef(false);
  const reportDirty = ctx.dirty;
  useSourceCapture(dirty, selected, viewport, zoom, preview);
  useEffect(() => {
    reportDirty(dirty);
    window.dispatchEvent(new CustomEvent('studio-dirty', { detail: dirty }));
    return () => reportDirty(false);
  }, [dirty, reportDirty]);
  useEffect(() => {
    document.body.classList.add('studio-open');
    return () => document.body.classList.remove('studio-open');
  }, []);
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => {
      if (allowUnload.current) return;
      e.preventDefault();
    };
    if (unprotected || (changed && session.backup !== 'saved'))
      window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [unprotected, changed, session.backup]);
  useEffect(() => {
    if (!artboard.current) return;
    const observer = new ResizeObserver((entries) =>
      setHeight(entries[0].contentRect.height),
    );
    observer.observe(artboard.current);
    return () => observer.disconnect();
  }, []);
  const previewData = useMemo(
    () =>
      !preview
        ? ctx.data
        : {
            ...ctx.data,
            ...(textEdit
              ? {
                  [textEdit.id]: {
                    value: textEdit.value,
                    version: textEdit.version,
                    author: '',
                  },
                }
              : {}),
            ['layout:' + page]: {
              value: JSON.stringify(current),
              version: 0,
              author: '',
            },
          },
    [preview, ctx.data, textEdit, page, current],
  );
  function edit(value: CanvasLayout, group?: string) {
    if (disabled) return;
    dispatch({ type: 'edit', value, group });
    setError('');
    setNotice('');
  }
  const drag = useLayerDrag(current, selected, disabled, edit);
  useEffect(() => {
    if (!stageRef.current || !autoFit) return;
    const stage = stageRef.current;
    const fit = () =>
      changeZoom(
        Math.max(0.1, Math.min(1.5, (stage.clientWidth - 70) / viewport)),
      );
    const observer = new ResizeObserver(fit);
    observer.observe(stage);
    fit();
    return () => observer.disconnect();
  }, [viewport, autoFit, changeZoom]);
  function patch(changes: Partial<CanvasNode>, group?: string) {
    edit(patchNodes(currentRef.current, selected, changes), group);
  }
  // multiple: true/'toggle' adds or removes a layer; 'range' selects every
  // layer between the last clicked one and this one (Layers panel order).
  function select(
    id: string,
    multiple: boolean | 'toggle' | 'range' = false,
    keepLayers = false,
  ) {
    if (ctx.locked) return;
    // Browsing the tree should preserve its scroll position, filter and selection.
    if (!(embedded && keepLayers)) setPanel('design');
    const image =
      !multiple &&
      currentRef.current.nodes.find((n) => n.id === id)?.kind === 'image'
        ? artboard.current?.querySelector(
            `[data-layer-id="${CSS.escape(id)}"] .media-image-frame > img`,
          )
        : null;
    setTarget(image ? pickDesignTarget(image) : null);
    setAccordionSelection(null);
    setAccordionFocus(undefined);
    setMultiTargets([]);
    if (multiple === 'range' && selectionAnchor.current) {
      const order = hierarchyOrder(currentRef.current);
      const from = order.indexOf(selectionAnchor.current),
        to = order.indexOf(id);
      if (from >= 0 && to >= 0) {
        setSelected(order.slice(Math.min(from, to), Math.max(from, to) + 1));
        return;
      }
    }
    selectionAnchor.current = id;
    setSelected((ids) =>
      multiple
        ? ids.includes(id)
          ? ids.filter((x) => x !== id)
          : [...ids, id]
        : [id],
    );
  }
  // Shift/Ctrl/Cmd-click on the canvas collects exact elements, even across
  // sections; the layers they belong to become the layer selection.
  function toggleElement(element: Element) {
    const picked = pickDesignTarget(element);
    if (!picked || ctx.locked) return;
    const base = multiTargets.length ? multiTargets : target ? [target] : [];
    const exists = base.some((t) => t.selector === picked.selector);
    const next = exists
      ? base.filter((t) => t.selector !== picked.selector)
      : [...base, picked];
    setPanel('design');
    setMultiTargets(next.length > 1 ? next : []);
    setTarget(next.at(-1) || null);
    setSelected([...new Set(next.map((t) => t.layerId))]);
  }
  // Drag on empty canvas space: select the sections fully inside the box
  // (outermost ones). A plain click there clears the selection.
  function startMarquee(e: PointerEvent<HTMLDivElement>) {
    const x0 = e.clientX,
      y0 = e.clientY,
      adding = e.shiftKey || e.ctrlKey || e.metaKey;
    let moved = false;
    const move = (event: globalThis.PointerEvent) => {
      if (!moved && Math.hypot(event.clientX - x0, event.clientY - y0) < 5)
        return;
      moved = true;
      setMarquee({ x0, y0, x1: event.clientX, y1: event.clientY });
    };
    const up = (event: globalThis.PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setMarquee(null);
      if (!moved) {
        if (!adding) {
          setSelected([]);
          setTarget(null);
          setMultiTargets([]);
        }
        return;
      }
      const box = {
        left: Math.min(x0, event.clientX),
        right: Math.max(x0, event.clientX),
        top: Math.min(y0, event.clientY),
        bottom: Math.max(y0, event.clientY),
      };
      const layout = currentRef.current;
      const inside = Array.from(
        artboard.current?.querySelectorAll<HTMLElement>('[data-layer-id]') ||
          [],
      )
        .filter((element) => {
          const r = element.getBoundingClientRect();
          return (
            r.width > 0 &&
            r.left >= box.left &&
            r.right <= box.right &&
            r.top >= box.top &&
            r.bottom <= box.bottom
          );
        })
        .map((element) => element.dataset.layerId!);
      const outermost = inside.filter((id) => {
        let parent = layout.nodes.find((n) => n.id === id)?.parentId;
        while (parent) {
          if (inside.includes(parent)) return false;
          parent = layout.nodes.find((n) => n.id === parent)?.parentId;
        }
        return !nodeLocked(layout, id);
      });
      setTarget(null);
      setMultiTargets([]);
      setPanel('design');
      setSelected((previous) =>
        adding ? [...new Set([...previous, ...outermost])] : outermost,
      );
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }
  function selectAll() {
    const layout = currentRef.current;
    setTarget(null);
    setMultiTargets([]);
    setSelected(
      layout.order.filter((id) => {
        const n = layout.nodes.find((item) => item.id === id);
        return n && !n.deleted && !n.parentId && !nodeLocked(layout, id);
      }),
    );
  }
  function switchProject(id: string) {
    // Reload after the save/discard guard to reset draft and polling state together.
    allowUnload.current = true;
    if (ctx.switchProject) ctx.switchProject(id);
    else window.location.assign('/?studio=1&project=' + encodeURIComponent(id));
  }
  function navigatePage(slug: string) {
    if (slug === page) return;
    if (dirty || disabled) {
      setPendingPage(slug);
      setPageError('');
      return;
    }
    if (slug === '__new__') setNewPageOpen(true);
    else if (slug === '__workspace__') {
      allowUnload.current = true;
      ctx.openWorkspace?.();
    } else if (slug.startsWith('__project__')) switchProject(slug.slice(11));
    else ctx.navigate?.(slug);
  }
  async function resolveNavigation(keep: boolean) {
    if (!pendingPage || resolving || ctx.busy || uploading) return;
    setResolving(true);
    setPageError('');
    try {
      await preparePageSwitch(keep, {
        inlineText: (keep) => ctx.resolveText?.(keep) || Promise.resolve(true),
        textDraft: async () => {
          if (!textDirty || !textEdit) return true;
          if (!(await ctx.save(textEdit.id, textEdit.value, textEdit.version)))
            return false;
          setTextEdit(null);
          return true;
        },
        layout: () => save(true),
      });
      setTextEdit(null);
      ctx.dirty(false);
      const next = pendingPage;
      setPendingPage(null);
      if (next === '__new__') {
        if (!keep) {
          dispatch({ type: 'reset', value: conflict?.remote || base.layout });
          if (conflict)
            setBase({ layout: conflict.remote, version: conflict.version });
          setConflict(null);
          setError('');
        }
        setNewPageOpen(true);
      } else if (next === '__workspace__') {
        allowUnload.current = true;
        ctx.openWorkspace?.();
      } else if (next.startsWith('__project__')) switchProject(next.slice(11));
      else ctx.navigate?.(next, true);
    } catch (error) {
      setPageError(
        error instanceof Error ? error.message : 'Could not switch pages.',
      );
    } finally {
      setResolving(false);
    }
  }
  useLayoutEffect(() => {
    const picked = multiTargets.length ? multiTargets : target ? [target] : [];
    if (!picked.length || preview) return;
    const elements = picked.flatMap((t) => {
      const element = artboard.current?.querySelector(t.selector);
      return element ? [element] : [];
    });
    elements.forEach((e) => e.classList.add('studio-target-element'));
    return () =>
      elements.forEach((e) => e.classList.remove('studio-target-element'));
  }, [target, multiTargets, current, preview]);
  function duplicate() {
    try {
      const next = duplicateNodes(currentRef.current, selected, () =>
        crypto.randomUUID(),
      );
      edit(next.layout);
      setSelected(next.ids);
      setTarget(null);
      setPanel('design');
    } catch (e) {
      setError(String(e));
    }
  }
  function removeLayers(ids: string[]) {
    if (disabled || preview) return;
    const layout = currentRef.current;
    const locked = descendants(layout, ids)
      .map((id) => layout.nodes.find((n) => n.id === id))
      .find((n) => n && nodeLocked(layout, n.id));
    if (locked) {
      setError(
        `Cannot delete this section while “${locked.name || locked.title || locked.kind}” is locked. Unlock it in Layers, then delete the section again.`,
      );
      return;
    }
    const next = removeNodes(layout, ids);
    if (same(next, layout)) {
      setError(
        'Nothing was deleted. Select the section in Layers and try again.',
      );
      return;
    }
    edit(next);
    setSelected([]);
    setTarget(null);
    setMultiTargets([]);
    setNotice('Section deleted. Undo restores it.');
  }
  function remove() {
    removeLayers(selected);
  }
  function removeSelection() {
    if (disabled || preview || !selected.length) return;
    const layout = currentRef.current;
    if (selected.some((id) => nodeLocked(layout, id))) return;
    const layerSelector = target ? `[data-layer-id="${target.layerId}"]` : '';
    if (multiTargets.length > 1) {
      // Elements are hidden with page CSS; whole layers are deleted/hidden.
      try {
        let next = layout;
        let css = layout.customCss || '';
        const layers: string[] = [];
        for (const t of multiTargets) {
          if (t.selector === `[data-layer-id="${t.layerId}"]`)
            layers.push(t.layerId);
          else css = applySelectionStyle(css, t.selector, 'display', 'none');
        }
        next = removeNodes({ ...next, customCss: css }, layers);
        edit(next);
        setSelected([]);
        setTarget(null);
        setMultiTargets([]);
      } catch (error) {
        setError(
          error instanceof Error
            ? error.message
            : 'Could not delete these elements.',
        );
      }
      return;
    }
    if (
      selected.length === 1 &&
      target &&
      target.layerId === selected[0] &&
      target.selector !== layerSelector
    ) {
      try {
        const customCss = applySelectionStyle(
          layout.customCss || '',
          target.selector,
          'display',
          'none',
        );
        edit({ ...layout, customCss });
        setSelected([]);
        setTarget(null);
      } catch (error) {
        setError(
          error instanceof Error
            ? error.message
            : 'Could not delete this element.',
        );
      }
    } else remove();
  }
  function reorder(direction: number) {
    const order = currentRef.current.order;
    const index =
      direction < 0
        ? Math.min(...selected.map((id) => order.indexOf(id)))
        : Math.max(...selected.map((id) => order.indexOf(id)));
    if (
      index < 0 ||
      (direction < 0 && index === 0) ||
      (direction > 0 && index === order.length - 1)
    )
      return;
    edit(
      moveBefore(
        currentRef.current,
        selected,
        direction < 0 ? order[index - 1] : order[index + 2] || null,
      ),
    );
  }
  // Keep the footer last in Layers when inserting into an unselected page.
  function insertionAnchor() {
    if (selected.length) return selected.at(-1);
    const footer =
      builtins.find((item) => item.region === 'footer')?.id ||
      current.nodes.find(
        (n) =>
          !n.deleted &&
          !n.parentId &&
          n.kind === 'section' &&
          (n.id.startsWith('luca-footer-') ||
            /^footer$/i.test(n.name?.trim() || '')),
      )?.id;
    if (!footer) return;
    const index = current.order.indexOf(footer);
    if (index > 0) return current.order[index - 1];
  }
  function add(
    insertKind: BlockKind,
    inside: boolean,
    destination?: InsertDestination,
    asset?: {url:string;name:string;alt:string},
  ) {
    const n = {
      ...newNode(
        crypto.randomUUID(),
        insertKind as BlockKind,
        insertKind === 'button' ? 'Button' : '',
      ),
      name:
        inside &&
        insertKind === 'image' &&
        builtins.find((b) => b.id === container?.id)?.sponsorGrid
          ? 'Sponsor logo'
          : kinds.find((k) => k[0] === insertKind)![1],
      padding: insertKind === 'section' ? 24 : 8,
      ...(insertKind === 'references'
        ? { title: 'References', references: [newReference()] }
        : {}),
      ...(insertKind === 'html' ? { ...htmlExample, minHeight: 360 } : {}),
      ...(insertKind === 'equation' ? { body: '' } : {}),
      ...(insertKind === 'text' ? { body: 'Your text here' } : {}),
      ...(insertKind === 'accordion'
        ? {
            title: 'Questions',
            items: [
              newAccordionItem('First section', 'Add text here.'),
              newAccordionItem('Second section', 'Add text here.'),
            ],
          }
        : {}),
      ...(insertKind === 'button'
        ? { linkTo: '/', linkLabel: 'Learn more' }
        : {}),
      ...(insertKind === 'section'
        ? { layoutMode: 'free' as const, minHeight: 360 }
        : {}),
      ...(asset ? {src:asset.url,alt:asset.alt,name:asset.name.slice(0,100)} : {}),
      ...(destination?.box
        ? { ...destination.box, positioned: true, minHeight: undefined }
        : {}),
    };
    let next: CanvasLayout;
    try {
      next = insertNode(current, n, {
        inside: destination
          ? destination.layerId
          : inside
            ? insertContainer?.id
            : undefined,
        insideItem: destination
          ? destination.itemId
          : inside
            ? insertItem?.id
            : undefined,
        after:
          destination?.box && destination.layerId
            ? undefined
            : insertionAnchor(),
        renderedHeights: insertionHeights(),
      });
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not add element.',
      );
      return;
    }
    const inserted = next.nodes.find((item) => item.id === n.id)!;
    finishInsertion(next, inserted);
  }
  function finishInsertion(next: CanvasLayout, inserted: CanvasNode) {
    revealInserted.current = inserted.positioned ? null : inserted.id;
    if (inserted.positioned && artboard.current?.querySelector('.page-canvas'))
      dropStageTop.current = stageRef.current?.getBoundingClientRect().top;
    setAccordionSelection(null);
    setAccordionFocus(undefined);
    edit(next);
    if (inserted.parentId)
      setCollapsed((previous) =>
        previous.filter((id) => id !== inserted.parentId),
      );
    setSelected([inserted.id]);
    setTarget(null);
    setPanel('design');
    setPreview(false);
  }
  function insertionHeights(): Record<string, number> {
    // offsetHeight is in layout pixels, unaffected by the editor's zoom.
    return Object.fromEntries(
      Array.from(
        artboard.current?.querySelectorAll<HTMLElement>('[data-layer-id]') ||
          [],
      ).map((element) => [element.dataset.layerId!, element.offsetHeight]),
    );
  }
  function editAccordionItem(layerId: string, itemId: string) {
    select(layerId);
    setAccordionSelection({ layerId, itemId });
    setAccordionFocus({ id: itemId });
    setInsertInside(true);
    setPreview(false);
  }
  function addAccordionItem(layerId: string) {
    const layout = currentRef.current;
    const accordion = layout.nodes.find((item) => item.id === layerId);
    if (disabled || !accordion || nodeLocked(layout, layerId)) return;
    if ((accordion.items?.length || 0) >= 30) {
      setError(
        'This collapsible element already has 30 subsections. Add another collapsible element for more.',
      );
      return;
    }
    const item = newAccordionItem('New subsection', 'Add text here.');
    edit(
      patchNodes(layout, [layerId], {
        items: [...(accordion.items || []), item],
      }),
    );
    editAccordionItem(layerId, item.id);
  }
  // A subsection is an H3 text block: inside a frame when the anchor is one,
  // otherwise directly after the anchor's top-level section.
  function addSection(subsection = false, anchorId?: string) {
    const anchor = current.nodes.find(
      (n) => n.id === (anchorId ?? selected.at(-1)),
    );
    if (subsection && anchor?.kind === 'accordion') {
      addAccordionItem(anchor.id);
      return;
    }
    const frame =
      subsection &&
      anchor?.kind === 'section' &&
      !nodeLocked(current, anchor.id)
        ? anchor
        : undefined;
    const n: CanvasNode = {
      ...newNode(
        crypto.randomUUID(),
        'text',
        subsection ? 'New subsection' : 'New section',
      ),
      name: subsection ? 'Subsection' : 'Section',
      padding: subsection ? 8 : 24,
      body: subsection
        ? 'Write this subsection’s content here.'
        : 'Write this section’s content here.',
      ...(subsection ? { headingLevel: 3 as const } : {}),
    };
    let next: CanvasLayout;
    try {
      next = insertNode(current, n, {
        inside: frame?.id,
        after: anchorId ?? insertionAnchor(),
        renderedHeights: insertionHeights(),
      });
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not add section.',
      );
      return;
    }
    revealInserted.current = n.id;
    edit(next);
    if (frame)
      setCollapsed((previous) => previous.filter((id) => id !== frame.id));
    setSelected([n.id]);
    setTarget(null);
    setPanel('design');
    setPreview(false);
    setNotice(
      (subsection ? 'Subsection' : 'Section') +
        ' added. Rename its heading; it appears in the page index.',
    );
  }
  const pageDeletable = Boolean(ctx.deletePage) && page !== 'home';
  // The header menu saves immediately (like a teammate's live edit).
  async function saveMenu(next: SiteMenu) {
    if (!validMenu(next)) {
      setError('That menu change is not valid.');
      return;
    }
    const row = ctx.data[SITE_MENU];
    const ok = await ctx.save(
      SITE_MENU,
      JSON.stringify(next),
      row?.version || 0,
      {
        quiet: true,
      },
    );
    if (!ok)
      setError(
        'The menu changed elsewhere and your change was not saved. Try again.',
      );
    else setError('');
  }
  const pageIsCustom =
    studioPages.find((p) => p.slug === page)?.group === 'Custom pages';
  const removedTemplatePages = (() => {
    const template = templateFor(ctx.data);
    if (!template) return [];
    const removed = parseRemovedPages(ctx.data[REMOVED_PAGES]?.value);
    return template.pages
      .filter((p) => removed.includes(p.slug))
      .map((p) => ({ slug: p.slug, title: p.title }));
  })();
  async function deleteCurrentPage() {
    setDeletingPage(true);
    try {
      await ctx.deletePage!(page);
      setDeletePageOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete page.');
      setDeletePageOpen(false);
    } finally {
      setDeletingPage(false);
    }
  }
  // Header/footer changes spread to every page when saved; this also brings
  // pages that drifted apart before that back in line.
  async function shareChrome() {
    if (changed && !(await save())) return;
    try {
      const response = await projectFetch('/api/pages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sync-chrome', page }),
      });
      const result = (await response.json()) as {
        pages?: number;
        error?: string;
      };
      if (!response.ok) throw Error(result.error);
      setNotice(
        result.pages
          ? `Header and footer copied to ${result.pages} other pages.`
          : 'Every page already uses this header and footer.',
      );
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? e.message
          : 'Could not copy the header.',
      );
    }
  }
  const [pageIndex, setPageIndex] = useState<
    { key: string; label: string; layerId?: string; sub?: boolean }[]
  >([]);
  useEffect(() => {
    // Mirrors the published right-side index, which is not drawn inside the editor.
    const frame = requestAnimationFrame(() => {
      const board = artboard.current;
      const main = board?.querySelector('main') || board;
      if (!main) return;
      setPageIndex(
        sectionIndexTargets(main).map((element: HTMLElement, i: number) => ({
          key: i + ':' + sectionIndexLabel(element),
          label: sectionIndexLabel(element),
          sub: element.tagName === 'H3',
          layerId:
            element.closest<HTMLElement>('[data-layer-id]')?.dataset.layerId,
        })),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [current, page, preview, viewport, ctx.data]);
  useLayoutEffect(() => {
    // Both the breadcrumb and selection tools can change the toolbar height.
    // The tools can arrive in a later render and wrap onto a second line.
    const stage = stageRef.current;
    if (dropStageTop.current !== undefined && stage) {
      let previous = dropStageTop.current;
      dropStageTop.current = undefined;
      const keepDropPosition = () => {
        const top = stage.getBoundingClientRect().top;
        if (top !== previous) stage.scrollTop += top - previous;
        previous = top;
      };
      keepDropPosition();
      const observer = new ResizeObserver(keepDropPosition);
      observer.observe(stage);
      // Only compensate for placement, never subsequent editor resizes.
      const timer = window.setTimeout(() => observer.disconnect(), 400);
      return () => {
        clearTimeout(timer);
        observer.disconnect();
      };
    }
    dropStageTop.current = undefined;
    const id = revealInserted.current;
    if (!id) return;
    const frame = requestAnimationFrame(() => {
      artboard.current
        ?.querySelector(`[data-layer-id="${id}"]`)
        ?.scrollIntoView({ block: 'center', inline: 'nearest' });
      revealInserted.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [current]);
  const { save, syncState } = useLayoutPersistence({
    session,
    ctx,
    page,
    uploading,
    setNotice,
    setError,
    pauseAutoSave: Boolean(drag.visual || objectDragging),
  });
  const setLiveSelection = !dock || dock.spatial ? ctx.setSelection : undefined;
  const liveSelector = preview ? '' : dockTarget?.selector || '';
  const liveLabel = dockTarget?.label || '';
  const liveLayer = dockTarget?.layerId || '';
  useEffect(() => {
    setLiveSelection?.(
      page,
      liveSelector
        ? {
            layerId: liveLayer,
            selector: liveSelector,
            label: liveLabel.slice(0, 120),
          }
        : null,
    );
  }, [setLiveSelection, page, liveSelector, liveLabel, liveLayer]);
  useEffect(
    () => () => setLiveSelection?.(page, null),
    [setLiveSelection, page],
  );
  const pagePeers = (ctx.peers || []).filter((peer) => peer.page === page);
  // Everyone editing this project, people on this page first.
  const projectPeers = [...(ctx.peers || [])]
    .filter((peer) => peer.page)
    .sort((a, b) => Number(b.page === page) - Number(a.page === page));
  const pageName = (slug: string) =>
    studioPages.find((p) => p.slug === slug)?.title || slug;
  const peerLabel = (peer: LivePeer) =>
    peer.name +
    (peer.page === page ? ' — on this page' : ' — on ' + pageName(peer.page)) +
    (peer.selection?.label ? ', selected ' + peer.selection.label : '');
  function revealLayer(layerId: string) {
    const element = artboard.current?.querySelector(
      `[data-layer-id="${CSS.escape(layerId)}"]`,
    );
    element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return Boolean(element);
  }
  function goToPeer(peer: LivePeer) {
    if (peer.page === page) {
      if (peer.selection) revealLayer(peer.selection.layerId);
      return;
    }
    try {
      sessionStorage.setItem(
        PEER_FOCUS,
        JSON.stringify({ page: peer.page, layerId: peer.selection?.layerId }),
      );
    } catch {
      /* Without storage the jump still opens their page. */
    }
    navigatePage(peer.page);
  }
  // After jumping to a teammate's page, scroll to what they have selected.
  useEffect(() => {
    let focus: { page?: string; layerId?: string } | null = null;
    try {
      focus = JSON.parse(sessionStorage.getItem(PEER_FOCUS) || 'null');
      if (focus?.page === page) sessionStorage.removeItem(PEER_FOCUS);
    } catch {
      /* Storage unavailable: nothing to reveal. */
    }
    if (!focus || focus.page !== page) return;
    if (!focus.layerId) return;
    let tries = 0;
    const timer = setInterval(() => {
      const element = artboard.current?.querySelector(
        `[data-layer-id="${CSS.escape(focus.layerId!)}"]`,
      );
      element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (element || ++tries > 20) clearInterval(timer);
    }, 150);
    return () => clearInterval(timer);
  }, [page]);
  async function upload(file: File) {
    if (!node || disabled) return;
    const id = node.id,
      kind = node.kind;
    setUploading(true);
    setProgress(0);
    setError('');
    try {
      const result = await uploadMedia(file, setProgress);
      const nextKind =
        kind === 'template'
          ? 'template'
          : result.type.startsWith('image/')
            ? 'image'
            : result.type.startsWith('video/')
              ? 'video'
              : result.type.startsWith('audio/')
                ? 'audio'
                : result.type === 'application/pdf'
                  ? 'pdf'
                  : 'model';
      if (!currentRef.current.nodes.some((n) => n.id === id)) {
        setError(
          'The section was removed while uploading. Add a new section to use this file.',
        );
        return;
      }
      dispatch({
        type: 'edit',
        value: patchNodes(currentRef.current, [id], {
          src: result.url,
          kind: nextKind,
        }),
      });
      setNotice('File uploaded. Save the layout to share its placement.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  function addImages(files: File[]) {
    return addMedia(files.map((file) => ({ file, kind: 'image' })));
  }
  async function addMedia(
    entries: { file: File; kind: BlockKind; destination?: InsertDestination }[],
    stillHere: () => boolean = () => true,
  ) {
    if (disabled || !entries.length) return;
    const isDrop = !!entries[0].destination;
    let anchor = isDrop ? insertionAnchor() : selected.at(-1);
    const fallback = { layerId: insertContainer?.id, itemId: insertItem?.id };
    setUploading(true);
    setError('');
    setProgress(0);
    setNotice('');
    const ready: { node: CanvasNode; destination?: InsertDestination }[] = [];
    const failures: string[] = [];
    try {
      for (const [i, { file, kind, destination }] of entries.entries()) {
        if (!stillHere()) return;
        try {
          if (!isDrop && !file.type.startsWith('image/'))
            throw Error('Choose an image file.');
          const result = await uploadMedia(file, (percent) =>
            setProgress(Math.round((i * 100 + percent) / entries.length)),
          );
          ready.push({
            destination,
            node: {
              ...newNode(crypto.randomUUID(), kind),
              name: file.name.slice(0, 100),
              src: result.url,
              alt: '',
              padding: 8,
              span: !isDrop && entries.length > 1 ? 6 : 12,
              ...(destination?.box
                ? { positioned: true, ...destination.box }
                : {}),
            },
          });
        } catch (error) {
          failures.push(
            file.name +
              ' — ' +
              (error instanceof Error ? error.message : 'Upload failed.'),
          );
        }
      }
      if (!stillHere()) return;
      if (ready.length) {
        // Commit the batch in one history entry, using the latest document.
        let next = currentRef.current;
        const heights = insertionHeights();
        for (const { node, destination } of ready) {
          const parent = destination || fallback;
          if (
            parent.layerId &&
            next.nodes.find(
              (n) => n.id === parent.layerId && (n.deleted || n.hidden),
            )
          )
            throw Error('The destination is no longer available.');
          next = insertNode(next, node, {
            inside: parent.layerId,
            insideItem: parent.itemId,
            after: anchor,
            renderedHeights: heights,
          });
          anchor = node.id;
        }
        const last = ready[ready.length - 1].node;
        if (isDrop)
          finishInsertion(
            next,
            next.nodes.find((n) => n.id === last.id)!,
          );
        else {
          edit(next);
          setSelected([last.id]);
          setTarget(null);
          if (fallback.layerId)
            setCollapsed((prev) =>
              prev.filter((id) => id !== fallback.layerId),
            );
          setNotice(
            ready.length === 1
              ? 'Image added.'
              : ready.length + ' images added.',
          );
        }
      }
      if (failures.length) setError(failures.join(' '));
      return !!ready.length;
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not add media.');
      return false;
    } finally {
      setUploading(false);
    }
  }
  function arrange(direction: 'front' | 'back') {
    if (!node || disabled) return;
    try {
      edit(stackNode(currentRef.current, node.id, direction));
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not arrange layer.',
      );
    }
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        designTarget !== null ||
        dock?.preview ||
        dock?.tools.dirty ||
        dock?.tools.reviewing
      )
        return;
      // A click on a word must never let Delete remove its whole section.
      if (
        dock &&
        !dock.spatial &&
        rail !== 'layers' &&
        !(e.ctrlKey || e.metaKey)
      )
        return;
      const typing = (e.target as HTMLElement).closest(
        'input,textarea,select,math-field,[contenteditable=true],[role=combobox],.studio-picker,[role=listbox]',
      );
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!typing) void save();
        return;
      }
      if (typing || disabled || preview) return;
      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === 'z') {
          e.preventDefault();
          dispatch({ type: e.shiftKey ? 'redo' : 'undo' });
        } else if (e.key.toLowerCase() === 'y') {
          e.preventDefault();
          dispatch({ type: 'redo' });
        } else if (e.key.toLowerCase() === 'd') {
          e.preventDefault();
          duplicate();
        } else if (e.key.toLowerCase() === 'a') {
          e.preventDefault();
          selectAll();
        }
      } else if (e.key === 'Delete' && selected.length) {
        e.preventDefault();
        removeSelection();
      } else if (e.key === 'Escape') {
        setSelected([]);
        setTarget(null);
        setMultiTargets([]);
      } else if (
        e.altKey &&
        ['ArrowUp', 'ArrowDown'].includes(e.key) &&
        selected.length
      ) {
        e.preventDefault();
        reorder(e.key === 'ArrowUp' ? -1 : 1);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  function number(
    label: string,
    key: keyof CanvasNode,
    min: number,
    max: number,
    fallback: number,
    step = 1,
  ) {
    return (
      <label htmlFor={'studio-property-' + key} className="studio-field">
        <span>{label}</span>
        <StudioNumber
          id={'studio-property-' + key}
          label={label}
          min={min}
          max={max}
          step={step}
          value={node?.[key] as number | undefined}
          placeholder={String(fallback)}
          onCommit={(value) =>
            patch(
              { [key]: value ?? (key === 'span' ? 12 : undefined) },
              'property-' + key,
            )
          }
          onEnd={() => dispatch({ type: 'end' })}
        />
      </label>
    );
  }
  function group(id: string, title: ReactNode, open: boolean, body: ReactNode) {
    return (
      <details
        className="studio-group studio-design-group"
        data-design-group={id}
        open={open}
      >
        <summary>{title}</summary>
        <div className="studio-design-group-body">{body}</div>
      </details>
    );
  }
  function color(
    label: string,
    key: 'background' | 'textColor' | 'borderColor',
    fallback: string,
  ) {
    return (
      <label className="studio-field">
        <span>{label}</span>
        <div className="studio-color">
          <HexColorPicker
            label={label}
            value={node?.[key] || fallback}
            disabled={disabled || Boolean(node && nodeLocked(current, node.id))}
            onChange={(value) => patch({ [key]: value }, 'color-' + key)}
            onEnd={() => dispatch({ type: 'end' })}
          />
          <button
            title={'Reset ' + label}
            onClick={() =>
              patch({ [key]: key === 'background' ? '' : undefined })
            }
          >
            ↺
          </button>
        </div>
      </label>
    );
  }

  // Keep the view contract organized by responsibility. Only this hook owns
  // the session and subscriptions, even when panels are collapsed or hidden.
  return {
    document: {
      page,
      ctx,
      builtins,
      base,
      current,
      currentRef,
      history,
      dispatch,
      setBase,
      trackSave,
      changed,
      dirty,
      unfinished,
      fieldBackup,
      backup: session.backup,
      save,
      syncState,
      conflict,
      setConflict,
      disabled,
      error,
      setError,
      notice,
      setNotice,
    },
    actions: {
      edit,
      patch,
      add,
      addSection,
      addAccordionItem,
      editAccordionItem,
      moveObject,
      duplicate,
      remove,
      removeSelection,
      removeLayers,
      arrange,
      reorder,
      shareChrome,
      editSelectedLink,
    },
    workspace: {
      designTarget,
      setDesignTarget,
      panel,
      setPanel,
      sidebarTab,
      setSidebarTab,
      panelLayout,
      layersPanel,
      inspectorPanel,
      rail,
      showRail,
      embedded,
      editingCanvas: !!dock && !dock.preview && !dock.spatial && !dock.tools.reviewing,
      layersHidden: dock ? rail !== 'layers' : layersHidden,
      setLayersHidden,
      inspectorHidden,
      setInspectorHidden,
    },
    navigation: {
      studioPages,
      pageIsCustom,
      pageDeletable,
      pageIndex,
      pageName,
      pageQuery,
      setPageQuery,
      navigatePage,
      openPages,
      setOpenPages,
      removedTemplatePages,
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
      setDuplicateSource,
      newTitle,
      setNewTitle,
      newSlug,
      setNewSlug,
      deletePageOpen,
      setDeletePageOpen,
      deletingPage,
      deleteCurrentPage,
      saveMenu,
    },
    selection: {
      selected,
      setSelected,
      select,
      node,
      target,
      setTarget,
      setMultiTargets,
      toggleElement,
      dockAnchor,
      styleTargets,
      styleLocked,
      accordionSelection,
      setAccordionSelection,
      accordionFocus,
      setAccordionFocus,
      marquee,
      startMarquee,
      interactingHtmlId,
      setHtmlInteraction,
      contextMenuOpen,
      setContextMenuOpen,
    },
    layers: {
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
      insertInside,
      setInsertInside,
      insertContainer,
      insertItem,
      breadcrumbs,
    },
    stage: {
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
      objectResizing,
      setObjectResizing,
    },
    preview: {
      preview,
      setPreview,
      previewOpened,
      previewData,
      previewAnchor,
      openPreview,
    },
    collaboration: { pagePeers, projectPeers, goToPeer, peerLabel },
    inspector: {
      editable,
      sponsorNode,
      group,
      color,
      number,
      headerDesign,
      changeHeader,
      openHeader,
      textEdit,
      setTextEdit,
      textDirty,
      elementText,
      setElementText,
      inlineText,
      setInlineText,
      editElementText,
      saveElementText,
    },
    media: {
      upload,
      addImages,
      addMedia,
      uploading,
      setUploading,
      progress,
      setProgress,
    },
    connections: { aiLinkOpen, setAiLinkOpen },
    diffBaseline,
  } as const;
}

export type StudioController = ReturnType<typeof useStudioController>;
