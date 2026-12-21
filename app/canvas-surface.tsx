import {watchImageCrops} from './image-display';
import { navigationAst, nativeNavigation } from './document/navigation';
('use client');

import { sectionAnchor } from './section-links';
import { sidebarPlan } from './document/sidebar-plan';
import { isSiteHeader, normalizeHeaderCss } from './site-header-layer';
import { ReferenceContext, referenceIndex } from './references';
/* eslint-disable next/no-img-element -- The standalone Node/static renderer has no Next image optimizer. */

import {
  Children,
  Fragment,
  useMemo,
  useRef,
  useLayoutEffect,
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
  type CSSProperties,
  type PointerEvent,
} from 'react';
import { mountCanvas } from './renderer/canvas-mounts';
import { watchFrames } from './renderer/fit-frames';
import { hasBox, readDesign, pageRules } from './document/template-design';
import { activeFooterLinks, orderFooterLinks } from './document/footer';
import { placed, effectiveLayerOrder } from './document/template-tree';
import { ArtFrame } from './renderer/art-frame';
import { motionAttrs } from './document/motion';
import { designCss } from './renderer/design-styles';
import { constraintRules, validScenes } from './document/scenes';
import { ast, TemplateStyles, TemplateMotion } from './template-renderer';
import { pageMainClass } from './templates';
import { compileCustomCss } from './custom-css';
import { normalizePdfPlacementCss } from './selection-style';
import { GripVertical } from 'lucide-react';
import { MathText } from './equation-block';
import { MediaBlock } from './media-block';
import { editorImageURL } from './editor-image';
import { materialize } from './studio-engine';
import {
  nodeLocked,
  resolveSidebar,
  type CanvasLayout,
  type CanvasNode,
} from './canvas-schema';
export type Builtin = {
  defaults?: Partial<CanvasNode>;
  linkPath?: string;
  sponsorGrid?: boolean;
  sponsorSlot?: 'grid' | 'fixed';
  id: string;
  label: string;
  region?: string;
  node: ReactElement;
};
function hasPageIndexHost(element: ReactNode): boolean {
  return Children.toArray(element).some((child) => {
    if (!isValidElement(child)) return false;
    const props = child.props as Record<string, unknown> & {
      children?: ReactNode;
    };
    return (
      props['data-page-index-host'] !== undefined ||
      hasPageIndexHost(props.children)
    );
  });
}
function replaceImage(
  element: ReactElement,
  src: string,
  alt?: string,
): ReactElement {
  if (element.type === 'img')
    return cloneElement(
      element as ReactElement<{ src: string; alt?: string }>,
      { src, ...(alt !== undefined ? { alt } : {}) },
    );
  const props = element.props as { children?: ReactNode };
  return props.children
    ? cloneElement(element as ReactElement<{ children: ReactNode }>, {
        children: Children.map(props.children, (c) =>
          isValidElement(c) ? replaceImage(c, src, alt) : c,
        ),
      })
    : element;
}
export function replaceTemplateLinks(
  element: ReactElement,
  links: Record<string, string> = {},
): ReactElement {
  const props = element.props as {
    children?: ReactNode;
    'data-template-link'?: string;
  };
  const key = props['data-template-link'];
  return cloneElement(element as ReactElement<Record<string, unknown>>, {
    ...(element.type === 'a' && key && Object.hasOwn(links, key)
      ? { href: links[key], rel: 'noopener noreferrer' }
      : {}),
    ...(props.children
      ? {
          children: Children.map(props.children, (c) =>
            isValidElement(c) ? replaceTemplateLinks(c, links) : c,
          ),
        }
      : {}),
  });
}
export function nodeStyle(n: CanvasNode): CSSProperties {
  return {
    gridColumn: 'span ' + n.span,
    textAlign: n.align,
    background: n.kind === 'shape' ? undefined : n.background || undefined,
    paddingInline: n.paddingX ?? (n.padding || undefined),
    paddingBlock: n.paddingY ?? (n.padding || undefined),
    marginTop: n.marginTop,
    marginBottom: n.marginBottom,
    minHeight: n.minHeight,
    height: ['pdf', 'html', 'shape'].includes(n.kind)
      ? n.minHeight || (n.kind === 'pdf' ? 600 : 360)
      : undefined,
    boxSizing: ['pdf', 'html', 'shape'].includes(n.kind)
      ? 'border-box'
      : undefined,
    borderRadius: n.radius,
    border:
      n.kind !== 'shape' && n.borderWidth !== undefined
        ? `${n.borderWidth}px solid ${n.borderColor || '#d3d9d5'}`
        : undefined,
    opacity: n.opacity !== undefined ? n.opacity / 100 : undefined,
    zIndex: n.zIndex,
    boxShadow:
      n.shadow === 'soft'
        ? '0 4px 18px #18292114'
        : n.shadow === 'raised'
          ? '0 12px 36px #18292126'
          : n.shadow === 'none'
            ? 'none'
            : undefined,
    fontFamily:
      n.fontFamily === 'serif'
        ? 'Georgia, serif'
        : n.fontFamily === 'mono'
          ? 'monospace'
          : n.fontFamily === 'sans'
            ? 'Arial, Helvetica, sans-serif'
            : undefined,
    '--node-desktop-span': n.span,
    '--node-tablet-span': n.tabletSpan ?? n.span,
    '--node-mobile-span': n.mobileSpan ?? 12,
    '--node-color': n.textColor,
    '--node-font-size': n.fontSize ? `${n.fontSize}px` : undefined,
    '--node-heading-size': n.headingSize ? `${n.headingSize}px` : undefined,
    '--node-weight': n.fontWeight,
    '--node-leading': n.lineHeight,
    '--node-tracking':
      n.letterSpacing !== undefined ? `${n.letterSpacing}px` : undefined,
    '--node-object-fit': n.objectFit,
    '--free-element-height': n.freeHeight ? `${n.freeHeight}px` : undefined,
  } as CSSProperties;
}
import { lucaNavigation } from './site-menu';
import { partAttributes } from './document/canvas-parts';
import { websiteRegions } from './website-regions';
export function CanvasSurface({
  websiteData,
  layout,
  templateId,
  sourcePage,
  appearanceId,
  designValue,
  builtins,
  publication = false,
  editing = false,
  selected = [],
  interactingHtmlId,
  selectedItem,
  onSelect,
  onLayerPointerDown,
  onElementSelect,
  onTextEdit,
  page = 'home',
  editorViewport = false,
  cssOverride,
  viewport = 1440,
  onResize,
  onResizeKey,
  onFreeMove,
}: {
  layout: CanvasLayout;
  websiteData?: import('./content').Blocks;
  sourcePage?: string;
  templateId?: string;
  appearanceId?: string;
  designValue?: string;
  builtins: Builtin[];
  publication?: boolean;
  editing?: boolean;
  selected?: string[];
  interactingHtmlId?: string;
  selectedItem?: { layerId: string; itemId: string } | null;
  onTextEdit?: (element: Element) => void;
  onSelect?: (id: string, multiple: boolean) => void;
  onElementSelect?: (element: Element, multiple: boolean) => void;
  onLayerPointerDown?: (event: PointerEvent<HTMLElement>, id: string) => void;
  page?: string;
  editorViewport?: boolean;
  cssOverride?: string;
  viewport?: number;
  onResize?: (event: PointerEvent<HTMLButtonElement>, id: string) => void;
  onFreeMove?: (event: PointerEvent<HTMLElement>, id: string) => void;
  onResizeKey?: (id: string, delta: number) => void;
}) {
  const surface = useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(surface.current)return watchImageCrops(surface.current);
  },[designValue,page,layout,builtins,editing]);
  useLayoutEffect(() => {
    if (surface.current && designValue && !editing)
      return watchFrames(surface.current);
  }, [designValue, page, layout, builtins, editing]);
  const design = useMemo(() => readDesign(designValue), [designValue]);
  const rules = useMemo(() => {
    const result=pageRules(design,page);
    if(!websiteData?.['site:menu']?.value || templateId!=='luca')return result;
    const header=layout.nodes.find(n=>isSiteHeader(n,layout.nodes));
    if(!header)return result;
    const custom=result.get(header.id);
    if(custom?.navigation)return result;
    const navigation=lucaNavigation(websiteData);
    result.set(header.id,{target:header.id,scope:page,...custom,navigation});
    return result;
  }, [design, page,templateId,websiteData,layout.nodes]);
  const mounts = design.mounts?.filter((m) => m.page === page) ?? [];
  const designStyles = useMemo(
    () => (designValue || rules.size ? designCss(design, page, rules) : ''),
    [design, designValue, page, rules],
  );
  const value = useMemo(() => {
    const v = materialize(layout, builtins);
    if (!designValue && !v.pageIndex && !v.nodes.some(n => n.kind === 'button' && n.objectLink)) return v;
    const sidebar = resolveSidebar(v, design.theme);
    return {
      ...v,
      sidebar: sidebar.enabled,
      pageIndex:
        v.pageIndex || sidebar.appearance
          ? { ...v.pageIndex, appearance: sidebar.appearance }
          : undefined,
      order: effectiveLayerOrder(v.order, rules),
      nodes: v.nodes.map((n) => {
        const r = rules.get(n.id);
        if (!r) return n.kind === 'button' && n.objectLink ? { ...n, linkTo: n.objectLink } : n;
        const objectLink = r.objectLink ?? n.objectLink;
        const buttonLink = (r.groupId && r.groupLink) || objectLink;
        return {
          ...n,
          ...(n.kind === 'image' && r.src
            ? { src: r.src, alt: r.alt ?? n.alt }
            : {}),
          ...(r.href !== undefined ? { linkTo: r.href } : {}),
          ...(r.objectLink !== undefined ? { objectLink: r.objectLink } : {}),
          ...(n.kind === 'button' && buttonLink
            ? { linkTo: buttonLink }
            : {}),
          ...(r.textHeading !== undefined && (n.kind === 'text' || n.kind === 'accordion')
            ? { title: r.textHeading }
            : {}),
          ...(r.footerHeading !== undefined && n.kind === 'text'
            ? { title: r.footerHeading }
            : {}),
          ...(r.text !== undefined && n.kind === 'text'
            ? { body: r.text }
            : {}),
          ...(r.text !== undefined && n.kind === 'button'
            ? { title: r.text, linkLabel: r.text }
            : {}),
        };
      }),
    };
  }, [layout, builtins, designValue, design, rules]);
  const indexPlan = useMemo(() => {
    const appearance = value.pageIndex?.appearance;
    return sidebarPlan(value, value.sidebar, appearance?.preset === 'template' ? undefined : appearance, page);
  }, [value, page]);
  const indexSettings = value.pageIndex || indexPlan.links
    ? JSON.stringify({ ...value.pageIndex, appearance: indexPlan.appearance, targets: indexPlan.links })
    : undefined;
  const references = useMemo(() => referenceIndex(value), [value]);
  const nodeMap = useMemo(
    () => new Map(value.nodes.map((node) => [node.id, node])),
    [value.nodes],
  );
  const builtinMap = useMemo(
    () => new Map(builtins.map((item) => [item.id, item])),
    [builtins],
  );
  // Appearance changes keep the original content template. Native content
  // therefore needs an index host even when it started as a Blank project.
  const builtinIndex = builtins.some((item) => {
    const n = nodeMap.get(item.id);
    return (
      !n?.deleted && (!n?.hidden || editing) && hasPageIndexHost(item.node)
    );
  });
  const contentNode = nodeMap.get('custom-content');
  const nativeIndex =
    value.sidebar &&
    !builtinIndex &&
    contentNode &&
    !contentNode.deleted &&
    (!contentNode.hidden || editing) &&
    !builtinMap.has('custom-content');
  const outerIndex =
    value.sidebar &&
    !builtinIndex &&
    !nativeIndex &&
    !builtins.some((item) => item.region === 'main');
  // A page with edge markers can opt into the same collapsible navigation
  // as an article. Keep its original heading list, including the page title.
  const sectionIndex =
    !!indexPlan.appearance &&
    value.sidebar &&
    !nativeIndex &&
    !builtinIndex &&
    !outerIndex;
  const indexHost = (
    <aside
      key="page-index"
      className="wiki-sidebar"
      data-page-index-sidebar=""
      aria-label="Page sections"
    >
      <div data-page-index-host="" />
    </aside>
  );
  const withPageIndex = (children: ReactNode) =>
    outerIndex ? (
      <div key="indexed-page" className="page-index-layout" data-page-index-grid="outer">
        {indexHost}
        {children}
      </div>
    ) : (
      children
    );
  const childrenMap = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const id of value.order) {
      const parent = nodeMap.get(id)?.parentId;
      if (parent) {
        let children = groups.get(parent);
        if (!children) groups.set(parent, (children = []));
        children.push(id);
      }
    }
    return groups;
  }, [value.order, nodeMap]);
  // A dropped child shares the layer's own origin. It must not convert
  // existing responsive siblings to free placement or add a grid row.
  const positionedHeight = (ids: string[], itemId?: string): number => {
    let height = 0;
    for (const id of ids) {
      const child = nodeMap.get(id);
      if (
        !child?.positioned ||
        child.deleted ||
        child.hidden ||
        child.parentItemId !== itemId ||
        rules.get(id)?.hidden
      )
        continue;
      const inner = positionedHeight(childrenMap.get(id) || []);
      height = Math.max(
        height,
        (child.y ?? 0) + Math.max(child.freeHeight ?? 80, inner),
      );
    }
    return height;
  };
  const pageHeight = positionedHeight(
    value.order.filter((id) => !nodeMap.get(id)?.parentId),
  );
  const pageStyle: CSSProperties = {
    gap: value.gap,
    ...(pageHeight ? { position: 'relative', minHeight: pageHeight } : {}),
  };
  const templateNodes = useMemo(
    () =>
      new Map(
        builtins.map((builtin) => {
          const node = nodeMap.get(builtin.id);
          const clean = cloneElement(
            builtin.node as ReactElement<Record<string, unknown>>,
            { 'data-builtin-info': undefined },
          );
          const parent = nodeMap.get(node?.parentId || '');
          const src = node?.src || (builtin.sponsorSlot ? parent?.src : '');
          const element = src
            ? replaceImage(
                clean,
                src,
                builtin.sponsorSlot ? node?.alt : undefined,
              )
            : clean;
          const links = {
            ...(builtin.sponsorSlot ? parent?.links : {}),
            ...node?.links,
          };
          return [
            builtin.id,
            Object.keys(links).length
              ? replaceTemplateLinks(element, links)
              : element,
          ];
        }),
      ),
    [builtins, nodeMap],
  );
  const scope = '[data-page-css="' + page.replace(/[^a-z0-9-]/gi, '') + '"]';
  const cssSource = cssOverride ?? layout.customCss ?? '';
  const headerIds = new Set(
    value.nodes
      .filter((n) => isSiteHeader(n, value.nodes, builtinMap.get(n.id)?.region))
      .map((n) => n.id),
  );
  const nativeHeader = value.nodes.some(
    (n) => n.kind === 'section' && headerIds.has(n.id),
  );
  const pdfIds = value.nodes
    .filter((node) => node.kind === 'pdf')
    .map((node) => node.id)
    .join(',');
  const customCss = useMemo(() => {
    try {
      return compileCustomCss(
        normalizePdfPlacementCss(
          nativeHeader ? normalizeHeaderCss(cssSource) : cssSource,
          pdfIds ? pdfIds.split(',') : [],
        ),
        scope,
        editorViewport,
      );
    } catch {
      return '';
    }
  }, [cssSource, scope, editorViewport, pdfIds, nativeHeader]);
  const inserts = (slot: Parameters<typeof placed>[2], target?: string) =>
    placed(design, page, slot, target).map((tree, i) =>
      ast(tree, () => null, i),
    );
  const renderNode = (id: string): ReactNode => {
    if (id === indexPlan.menu?.id) return null;
    if (!mounts.length && rules.get(id)?.hidden) return null;
    const node = renderLayer(id);
    if (!node || !design.placements.length) return node;
    const before = inserts('before', id),
      after = inserts('after', id);
    return before.length || after.length ? (
      <Fragment key={id}>
        {before}
        {node}
        {after}
      </Fragment>
    ) : (
      node
    );
  };
  const renderLayer = (id: string): ReactNode => {
    const n = nodeMap.get(id)!;
    const inspecting = !!websiteData?.['studio:inspect'];
    const publicView = publication && !editing && !inspecting;
    if(publicView && n && !n.src && !n.title && !n.body && !n.caption && !n.linkTo &&
      ['image','audio','video','model','pdf','embed'].includes(n.kind) && !childrenMap.get(id)?.length) return null;
    if(!editing && n?.id==='custom-intro' && n.title==='Overview' && n.body==='Write this page’s content here.')return null;
    const rule = rules.get(id);
    const footerLinks = rule?.footerLinks
      ? orderFooterLinks(
          activeFooterLinks(rule).map((link) => ({ ...link, key: link.id })),
          rule.footerOrder,
        )
      : [];
    const locked = nodeLocked(value, id);
    const allKids = childrenMap.get(id) || [];
    const nativeMenu =
      headerIds.has(id) &&
      rule &&
      (rule.navigation ||
        rule.headerGap !== undefined ||
        (rule.headerLayout && rule.headerLayout !== 'template'))
        ? nativeNavigation(
            value.order.flatMap((k) => nodeMap.get(k) ?? []),
            id,
          )
        : undefined;
    const menu = nativeMenu
      ? (rule?.navigation ?? nativeMenu.items)
      : undefined;
    const replaced = nativeMenu?.ids;
    const menuLabels = menu && new Map(
      menu.flatMap(entry => 'links' in entry ? [entry, ...entry.links] : [entry])
        .map(entry => [entry.id, entry.label]),
    );
    const visibleKids = allKids
      .filter((child) => !replaced?.has(child))
      .filter(
        (child) =>
          !builtinMap.get(id)?.sponsorGrid ||
          nodeMap.get(child)?.kind !== 'image',
      );
    const overlays = visibleKids.filter(
      (child) => nodeMap.get(child)?.positioned,
    );
    const kids = visibleKids.filter((child) => !nodeMap.get(child)?.positioned);
    const contentHeight = positionedHeight(overlays);
    const parent = nodeMap.get(n.parentId || '');
    const sponsor =
      n.kind === 'image' &&
      Boolean(builtinMap.get(n.parentId || '')?.sponsorGrid);
    const free = Boolean(
      !sponsor &&
      (n.positioned ||
        (parent &&
          parent.layoutMode === 'free' &&
          parent.kind !== 'accordion' &&
          (!editorViewport || viewport > 760))),
    );
    const builtin = builtinMap.get(id);
    if (n.deleted || (n.hidden && !editing)) return null;
    const fillSlots = (element: ReactElement): ReactNode => {
      const props = element.props as Record<string, unknown> & {
        children?: ReactNode;
      };
      const slot = props['data-canvas-slot'];
      if (element.type === 'img' && typeof props.src === 'string') {
        // A sponsor's saved layout may provide a default source. An explicit
        // edit of this particular template image takes precedence over it.
        const src = rules.get(String(props['data-template-key']))?.src || props.src;
        const preview = editing ? editorImageURL(src) : src;
        if (preview !== props.src || src!==props.src)
          return cloneElement(
            element as ReactElement<Record<string, unknown>>,
            {
              src,srcSet: preview!==src ? preview + ' 1x' : undefined,
              sizes: undefined,
              loading: 'lazy',
              decoding: 'async',
            },
          );
      }
      if (typeof slot === 'string')
        return nodeMap.has(slot) ? renderNode(slot) : null;
      if (props['data-sponsor-grid']) {
        const gridIds = allKids.filter(
          (child) =>
            nodeMap.get(child)?.kind === 'image' &&
            builtinMap.get(child)?.sponsorSlot !== 'fixed',
        );
        // Older saved layouts know only the added images: put those after the original logos.
        if (
          !layout.order.some(
            (child) => builtinMap.get(child)?.sponsorSlot === 'grid',
          )
        )
          gridIds.sort(
            (a, b) => Number(!builtinMap.has(a)) - Number(!builtinMap.has(b)),
          );
        return cloneElement(element as ReactElement<{ children: ReactNode }>, {
          children: gridIds.map(renderNode),
        });
      }
      if (sponsor && element.type === 'a' && n.linkTo)
        return cloneElement(element as ReactElement<Record<string, unknown>>, {
          href: n.linkTo,
          rel: 'noopener noreferrer',
        });
      return props.children
        ? cloneElement(element as ReactElement<{ children: ReactNode }>, {
            children: Children.map(props.children, (child) =>
              isValidElement(child) ? fillSlots(child) : child,
            ),
          })
        : element;
    };
    const templateElement = templateNodes.get(id);
    const sponsorAnchor =
      sponsor &&
      templateElement &&
      Children.toArray(
        (templateElement.props as { children?: ReactNode }).children,
      ).find((child) => isValidElement(child) && child.type === 'a');
    const {
      children: sponsorChildren,
      className: sponsorClass,
      ...sponsorProps
    } = (isValidElement(sponsorAnchor) ? sponsorAnchor.props : {}) as Record<
      string,
      unknown
    > & { children?: ReactNode; className?: string };
    const LayerTag = sponsor ? 'a' : 'div';
    const destination = (rule?.groupId && rule.groupLink) || n.objectLink;
    const objectLink = !sponsor && n.kind !== 'button' && destination;
    const sponsorLink = destination ||
      (builtin?.linkPath && Object.hasOwn(n.links || {}, builtin.linkPath)
        ? n.links![builtin.linkPath]
        : n.linkTo);
    return (
      <LayerTag
        {...(sponsor ? sponsorProps : {})}
        {...(sponsor
          ? {
              href: sponsorLink || undefined,
              target: sponsorLink?.startsWith('/') || sponsorLink?.startsWith('#') ? undefined : '_blank',
              rel: 'noopener noreferrer',
            }
          : {})}
        key={id}
        id={sectionAnchor(id)}
        {...(objectLink ? {
          'data-object-href': objectLink,
          role: 'link', tabIndex: editing ? undefined : 0,
          'aria-label': n.alt || n.title || n.body?.slice(0, 120) || n.name || objectLink,
        } : {})}
        data-layer-id={id}
        data-canvas-omit={rule?.hidden ? '1' : undefined}
        data-fit-child={hasBox(rule)}
        {...motionAttrs(rule?.motion)}
        data-layer-kind={n.kind}
        data-canvas-behavior={n.behavior}
        data-layer-name={n.name||n.title||n.kind}
        data-scroll-scene={n.scene && JSON.stringify(n.scene)}
        data-scroll-track={n.track && JSON.stringify(n.track)}
        data-track-playback={n.track && n.playback && JSON.stringify(n.playback)}
        data-page-index-grid={
          nativeIndex && id === 'custom-content' ? 'native' : undefined
        }
        data-site-header={headerIds.has(id) || undefined}
        data-region={n.siteRole === 'footer' ? 'footer' : undefined}
        className={
          'canvas-section node-styled' +
          (n.hidden ? ' canvas-hidden' : '') +
          (editing && selected.includes(id) ? ' studio-selected' : '') +
          (locked ? ' studio-locked' : '') +
          (sponsor ? ' canvas-sponsor ' + (sponsorClass || 'sponsor-logo') : '')
        }
        data-free-child={free || undefined}
        data-positioned={n.positioned || undefined}
        data-section-index={n.indexLabel?.trim() || undefined}
        data-index-hidden={n.indexHidden || undefined}
        style={{
          ...nodeStyle(n),
          ...(['pdf', 'html', 'shape'].includes(n.kind) && free
            ? { height: n.freeHeight ?? 80, minHeight: n.freeHeight ?? 80 }
            : {}),
          ...(sponsor
            ? {
                gridColumn: 'auto',
                paddingInline: n.paddingX,
                paddingBlock: n.paddingY,
                minHeight: undefined,
              }
            : {}),
          ...(free
            ? {
                position: 'absolute',
                left: (n.x ?? 5) + '%',
                top: n.y ?? 20,
                width: (n.freeWidth ?? 40) + '%',
                minHeight: n.freeHeight ?? 80,
                ...(['pdf', 'html', 'shape'].includes(n.kind)
                  ? { height: n.freeHeight ?? 80 }
                  : {}),
              }
            : {}),
          ...(n.positioned
            ? {
                gridColumn: 'auto',
                margin: 0,
                boxSizing: 'border-box',
                overflowWrap: 'anywhere',
              }
            : {}),
          ...(contentHeight
            ? {
                minHeight: Math.max(
                  contentHeight,
                  free ? (n.freeHeight ?? 80) : (n.minHeight ?? 0),
                ),
              }
            : {}),
        }}
        onPointerDown={
          editing && free && !locked
            ? (e) => {
                if (
                  (e.target as HTMLElement)
                    .closest('[data-layer-id]')
                    ?.getAttribute('data-layer-id') === id &&
                  !(e.target as HTMLElement).closest(
                    'button,input,textarea,.editable,[data-citation-link],.modern-pdf-reader,[data-page-index-host]',
                  )
                )
                  onFreeMove?.(e, id);
              }
            : undefined
        }
        onDoubleClickCapture={
          editing && !locked
            ? (e) => {
                const element = e.target as Element;
                if (
                  element
                    .closest('[data-layer-id]')
                    ?.getAttribute('data-layer-id') !== id ||
                  element.closest(
                    '.studio-section-handle,.studio-resize,input,textarea,[data-page-index-host]',
                  )
                )
                  return;
                if (element.closest('[data-field-id],[data-node-text]')) {
                  e.preventDefault();
                  e.stopPropagation();
                  onTextEdit?.(element);
                }
              }
            : undefined
        }
        onClickCapture={
          editing
            ? (e) => {
                const target = e.target as HTMLElement;
                if (
                  target.closest(
                    '[data-citation-link],.modern-pdf-reader,[data-page-index-host],[data-html-interaction-control],[data-studio-runtime-control],.regel-header-search',
                  )
                )
                  return;
                if (
                  target.closest(
                    '.studio-section-handle,.studio-resize,.field-editor',
                  )
                )
                  return;
                if (
                  target
                    .closest('[data-layer-id]')
                    ?.getAttribute('data-layer-id') !== id
                )
                  return;
                const adding = e.shiftKey || e.ctrlKey || e.metaKey;
                onSelect?.(id, adding);
                onElementSelect?.(target, adding);
                if (!locked && target.closest('summary') && e.detail < 2) {
                  e.stopPropagation();
                  return;
                }
                e.preventDefault();
                e.stopPropagation();
              }
            : undefined
        }
      >
        {editing && (
          <button
            className="studio-section-handle"
            onPointerDown={(e) =>
              free ? onFreeMove?.(e, id) : onLayerPointerDown?.(e, id)
            }
            onDragStart={(e) => e.preventDefault()}
            disabled={locked}
            onClick={(e) => {
              const adding = e.shiftKey || e.ctrlKey || e.metaKey;
              onSelect?.(id, adding);
              // The handle stands for the whole section in a multi-selection.
              if (adding) onElementSelect?.(e.currentTarget, true);
            }}
            title="Drag to reorder section"
          >
            <GripVertical size={13} />
            {n.name || n.title || n.kind}
            <span>
              {viewport <= 760
                ? (n.mobileSpan ?? 12)
                : viewport <= 1000
                  ? (n.tabletSpan ?? n.span)
                  : n.span}
              /12
            </span>
          </button>
        )}
        {(n.kind === 'html' || n.vector) &&
        parent &&
        headerIds.has(parent.id) &&
        rule?.src ? (
          <img
            className="studio-brand-replacement"
            src={rule.src}
            alt={rule.alt || ''}
            style={{
              height: '100%',
              width: '100%',
              objectFit: 'contain',
              display: 'block',
            }}
          />
        ) : rule?.artwork ? (
          <ArtFrame art={rule.artwork} title={rule.alt || n.alt || n.name} />
        ) : sponsor ? (
          sponsorAnchor ? (
            Children.map(sponsorChildren, (child) =>
              isValidElement(child) ? fillSlots(child) : child,
            )
          ) : n.src ? (
            <img
              src={n.src}
              srcSet={
                editing && editorImageURL(n.src) !== n.src
                  ? editorImageURL(n.src) + ' 1x'
                  : undefined
              }
              alt={n.alt || n.name || 'Sponsor logo'}
              loading="lazy"
              decoding="async"
            />
          ) : (
            <span>Add sponsor logo</span>
          )
        ) : builtin ? (
          fillSlots(templateNodes.get(id)!)
        ) : n.kind !== 'template' ? (
          <MediaBlock
            rule={rule}
            parts={templateId === 'luca' ? rules : undefined}
            node={n}
            editing={editing}
            htmlInteracting={
              editing && selected.includes(n.id) && interactingHtmlId === n.id
            }
            publication={publication}
            inspecting={inspecting}
            openItems={
              editing
                ? (n.items || [])
                    .filter(
                      (item) =>
                        (selectedItem?.layerId === n.id &&
                          selectedItem.itemId === item.id) ||
                        selected.some((selectedId) => {
                          let child = nodeMap.get(selectedId);
                          while (child?.parentId && child.parentId !== n.id)
                            child = nodeMap.get(child.parentId);
                          return (
                            child?.parentId === n.id &&
                            child.parentItemId === item.id
                          );
                        }),
                    )
                    .map((item) => item.id)
                : []
            }
            itemMinHeight={
              overlays.length
                ? (itemId) => positionedHeight(overlays, itemId)
                : undefined
            }
            renderItem={
              n.kind === 'accordion'
                ? (itemId) => {
                    const itemKids = kids.filter(
                      (child) => nodeMap.get(child)?.parentItemId === itemId,
                    );
                    return (
                      <>
                        {itemKids.length ? (
                          <div className="canvas-children canvas-children-flow">
                            {itemKids.map(renderNode)}
                          </div>
                        ) : null}
                        {overlays
                          .filter(
                            (child) =>
                              nodeMap.get(child)?.parentItemId === itemId,
                          )
                          .map(renderNode)}
                      </>
                    );
                  }
                : undefined
            }
          />
        ) : null}
        {nativeIndex && id === 'custom-content' && indexHost}
        {n.kind !== 'accordion' &&
          (kids.length > 0 || !!menu?.length || footerLinks.length > 0) && (
            <div
              className={
                'canvas-children ' +
                (n.layoutMode === 'free'
                  ? 'canvas-children-free'
                  : 'canvas-children-flow')
              }
              style={
                n.layoutMode === 'free'
                  ? {
                      minHeight: Math.max(
                        320,
                        ...kids.map((child) => {
                          const c = nodeMap.get(child)!;
                          return (c.y ?? 20) + (c.freeHeight ?? 80) + 30;
                        }),
                      ),
                    }
                  : undefined
              }
            >
              {kids.map(renderNode)}
              {!!menu?.length &&
                ast(
                  {
                    t: 'nav',
                    a: {
                      class: 'studio-native-nav',
                      'aria-label': 'Main navigation',
                    },
                    c: navigationAst(menu, templateId === 'luca' ? id : undefined),
                  },
                  (key) => (
                    <MathText
                      text={menuLabels?.get(key) || ''}
                      runs={rules.get(partAttributes(id, 'nav', key)['data-template-key'])?.textRuns}
                    />
                  ),
                  -1,
                )}
              {footerLinks.map((link) => (
                <a
                  key={link.id}
                  data-footer-link={link.id}
                  href={link.href}
                  style={{ color: link.color }}
                >
                  {link.linkImage ? (
                    <img
                      src={link.linkImage}
                      alt={link.text}
                      style={{
                        width: link.linkWidth ?? 80,
                        maxWidth: '100%',
                        height: 'auto',
                        display: 'block',
                      }}
                    />
                  ) : (
                    link.text
                  )}
                </a>
              ))}
            </div>
          )}
        {n.kind !== 'accordion' && overlays.map(renderNode)}
        {n.linkTo && !sponsor && (
          <a
            className={
              'canvas-page-link' + (n.kind === 'button' ? ' canvas-button' : '')
            }
            href={n.linkTo}
            style={
              n.kind === 'button'
                ? {
                    background: n.background || '#3478f6',
                    color: n.textColor || '#ffffff',
                    borderRadius: n.radius,
                    fontSize: n.fontSize,
                  }
                : undefined
            }
          >
            <span data-node-text="linkLabel">
              <MathText runs={rule?.textRuns} text={n.linkLabel ||
                (n.kind === 'button' ? n.title || 'Button' : 'Open page')} />
            </span>{' '}
            <span aria-hidden="true">↗</span>
          </a>
        )}
        {editing && selected.includes(id) && !locked && (
          <>
            <i className="studio-corner nw" />
            <i className="studio-corner ne" />
            <i className="studio-corner sw" />
            <i className="studio-corner se" />
            {(['width', 'height', 'both'] as const).map((axis) => (
              <button
                key={axis}
                type="button"
                className={'studio-resize studio-resize-' + axis}
                data-resize-axis={axis}
                aria-label={'Resize ' + (n.name || n.kind) + ' ' + axis}
                title={
                  axis === 'both'
                    ? 'Drag to resize width and height'
                    : 'Drag to resize ' + axis
                }
                onPointerDown={(e) => onResize?.(e, id)}
                onKeyDown={(e) => {
                  if (
                    ['ArrowLeft', 'ArrowRight'].includes(e.key) &&
                    axis !== 'height'
                  ) {
                    e.preventDefault();
                    e.stopPropagation();
                    onResizeKey?.(id, e.key === 'ArrowRight' ? 1 : -1);
                  }
                }}
              />
            ))}
          </>
        )}
        {inserts('inside', id)}
      </LayerTag>
    );
  };
  const regions = websiteData && templateId ? websiteRegions(websiteData,page,nativeHeader,editing,
    value.nodes.some(n => !n.hidden && n.title && n.headingLevel === 1 && !['button','section'].includes(n.kind)),
    value.nodes.some(n => !n.deleted && n.siteRole === 'footer')) : undefined;
  const sceneWidth = editorViewport ? viewport : undefined;
  const sceneCss = useMemo(
    () => constraintRules(value.nodes.filter(n => (n.scene || n.constraints) && validScenes(n)), sceneWidth),
    [value.nodes, sceneWidth],
  );
  const pageTree = (
    <div
      ref={surface}
      className="page-css-root"
      data-ws-no-header={regions?.noHeader||undefined} data-ws-no-footer={regions?.noFooter||undefined}
      data-template-theme={templateId}
      data-studio-canvas={editing || !!websiteData?.['studio:inspect'] || undefined}
      data-page-css={page.replace(/[^a-z0-9-]/gi, '')}
      data-editor-viewport={editorViewport || undefined}
      data-editor-breakpoint={
        editorViewport
          ? viewport <= 760
            ? 'mobile'
            : viewport <= 1000
              ? 'tablet'
              : 'desktop'
          : undefined
      }
      data-mobile-preview={(editorViewport && viewport <= 760) || undefined}
    >
      {templateId && (
        <TemplateStyles
          id={templateId}
          appearanceId={appearanceId}
          editor={editorViewport || !!sectionIndex}
        />
      )}
      {templateId && <TemplateMotion id={templateId} page={page} />}
      {designStyles && (
        <style dangerouslySetInnerHTML={{ __html: designStyles }} />
      )}
      {customCss && <style dangerouslySetInnerHTML={{ __html: customCss }} />}
      {sceneCss && <style>{sceneCss}</style>}
      {templateId ? (
        <Fragment key="template">
          {regions?.before}
          {inserts('top')}
          {value.order
            .filter(
              (id) =>
                !nodeMap.get(id)?.parentId &&
                builtinMap.get(id)?.region === 'header',
            )
            .map(renderNode)}
          {inserts('start')}
          <main
            key="main"
            className={pageMainClass(templateId, sourcePage || page)}
            data-page-index-grid={sectionIndex ? 'sections' : undefined}
          >
            {/* Native full-width headers remain sticky above both columns. */}
            {outerIndex &&
              nativeHeader &&
              value.order
                .filter(
                  (id) =>
                    headerIds.has(id) &&
                    !nodeMap.get(id)?.parentId &&
                    !builtinMap.has(id),
                )
                .map(renderNode)}
            {/* Keep the page canvas mounted when switching sidebar styles. */}
            {sectionIndex && indexHost}
            {withPageIndex(
              <div
                key="page-canvas"
                className={'page-canvas' + (editing ? ' studio-canvas' : '')}
                data-width={value.width}
                data-sidebar={String(value.sidebar)}
                data-page-index-settings={indexSettings}
                style={pageStyle}
              >
                {value.order
                  .filter(
                    (id) =>
                      !nodeMap.get(id)?.parentId &&
                      !(
                        outerIndex &&
                        nativeHeader &&
                        headerIds.has(id) &&
                        !builtinMap.has(id)
                      ) &&
                      !['header', 'footer'].includes(
                        builtinMap.get(id)?.region || '',
                      ),
                  )
                  .map(renderNode)}
              </div>,
            )}
          </main>
          {regions?.after}
          {inserts('end')}
          {value.order
            .filter(
              (id) =>
                !nodeMap.get(id)?.parentId &&
                builtinMap.get(id)?.region === 'footer',
            )
            .map(renderNode)}
          {inserts('bottom')}
          {(editing || websiteData?.['studio:inspect']) && value.nodes.length === 0 && (
            <div className="template-empty-canvas">
              <button type="button" style={{pointerEvents:'auto'}} data-website-tool="Sections">Add a section</button>
            </div>
          )}
        </Fragment>
      ) : (
        <div
          key="page-canvas"
          className={'page-canvas' + (editing ? ' studio-canvas' : '')}
          data-sidebar={String(value.sidebar)}
          data-page-index-settings={indexSettings}
          data-width={value.width}
          style={pageStyle}
        >
          {inserts('top')}
          {inserts('start')}
          {value.order
            .filter((id) => !nodeMap.get(id)?.parentId)
            .map(renderNode)}
        </div>
      )}
    </div>
  );
  return (
    <ReferenceContext.Provider value={references}>
      {mountCanvas(pageTree, mounts)}
    </ReferenceContext.Provider>
  );
}
