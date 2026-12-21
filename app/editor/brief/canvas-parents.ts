import { appearanceOnDrop } from './move-appearance';
import { localRect } from './transform-math';
import type {
  CanvasMount,
  BoxGeometry,
  Design,
} from '../../document/template-design';
import { canContain } from '../../document/template-tree';
import { objectTargets, excluded, geometry } from './box-edit';
import { hit, itemFor, settings, type Hit, type QuickTools } from './canvas-selection';

export const identity = (v: Hit) =>
  v.instance ? v.instance + '/' + v.key : v.key;
export function objectName(v: Hit, t: QuickTools) {
  const label = v.instance
    ? v.text || v.box.className.replace(/^dt-/, '') || 'Block'
    : itemFor(t, v.key)?.label;
  const name =
    v.box.dataset.templateKey &&
    !v.text &&
    label === v.box.getAttribute('class')
      ? label.replace(/[-_]/g, ' ')
      : label;
  const text = (name || v.box.localName).replace(/\s+/g, ' ').trim();
  return text.slice(0, 1).toUpperCase() + text.slice(1);
}
// Walk the actual resolved tree. The original outline does not include
// placed blocks or page-specific overrides and can have identical bounds.
export function ancestors(items: Hit[], t: QuickTools) {
  const result: Hit[] = [];
  for (
    let node = items[0]?.box.parentElement;
    node;
    node = node.parentElement
  ) {
    if (
      !node.matches(objectTargets) ||
      !items.every((it) => node!.contains(it.box))
    )
      continue;
    const parent = hit(node, t, true);
    if (parent?.box === node) result.push(parent);
  }
  return result;
}
const sharedRegion = '[data-site-header],[data-region="footer"],[data-layer-id^="luca-footer-"],[data-canvas-part]';
export const staysInRegion = (items: Hit[]) => items.some(it=>it.box.closest(sharedRegion));
const protectedArea =
  excluded +
  ',' + sharedRegion + ',.studio-locked,.wiki-sidebar,.canvas-hidden,[data-page-index-host]';
function container(el: HTMLElement) {
  if (el.hasAttribute('data-design-block'))
    return el.matches('.dt-stack,.dt-columns');
  if (el.dataset.layerId)
    return ['section', 'template'].includes(el.dataset.layerKind || '');
  return (
    canContain(el.localName) &&
    !el.matches('.ds-visual,[data-studio-navigation]')
  );
}
export function dropTarget(items: Hit[], t: QuickTools, x: number, y: number) {
  if (staysInRegion(items)) return;
  const doc = items[0].box.ownerDocument;
  // Pointer capture keeps the active element on top while dragging. Look
  // underneath every selected subtree, without making it non-interactive.
  for (const el of doc.elementsFromPoint(x, y)) {
    if (items.some((it) => it.box.contains(el))) continue;
    if (el.closest(protectedArea)) return;
    let node = el.closest<HTMLElement>(objectTargets);
    while (node) {
      if (items.some((it) => node!.contains(it.box))) return;
      if (container(node)) {
        const candidate = hit(node, t, true);
        if (!candidate || candidate.box !== node) return;
        const rect = node.getBoundingClientRect();
        if (
          x >= rect.left &&
          x <= rect.right &&
          y >= rect.top &&
          y <= rect.bottom &&
          rect.width &&
          rect.height
        )
          return candidate;
      }
      node = node.parentElement?.closest<HTMLElement>(objectTargets) ?? null;
    }
  }
}
// An empty block slot loses the descender space below an inline object's
// baseline. Measure the line next to it before changing its parent.
function slotBaseline(
  box: HTMLElement,
  rect: DOMRect,
  offsetY: number,
  margin: number,
) {
  const marker = box.ownerDocument.createElement('span');
  marker.style.cssText =
    'all:initial!important;display:inline-block!important;width:0!important;height:0!important;vertical-align:baseline!important;visibility:hidden!important';
  try {
    box.parentNode!.insertBefore(marker, box.nextSibling);
    return marker.getBoundingClientRect().top - rect.bottom + offsetY - margin;
  } finally {
    marker.remove();
  }
}

export function reparent(
  items: Hit[],
  t: QuickTools,
  dest?: Hit,
  delta?: BoxGeometry[],
): Design {
  const root = dest?.box || items[0].box.closest<HTMLElement>('.page-css-root');
  if (
    !root?.isConnected ||
    items.some((v) => !v.box.isConnected || v.box.contains(root))
  )
    throw Error('Choose a frame outside the selection.');
  const parent = dest ? identity(dest) : '';
  const view = root.ownerDocument.defaultView!;
  const bounds = root.getBoundingClientRect();
  const css = view.getComputedStyle(root);
  const origin = (axis: string) =>
    root.hasAttribute('data-fit-frame')
      ? parseFloat(css.getPropertyValue('--studio-origin-' + axis)) || 0
      : 0;
  const moves = new Map<string, CanvasMount>();
  for (let i = 0; i < items.length; i++) {
    const it = items[i],
      source = identity(it);
    const old = t.draft.mounts?.find(
      (m) => m.source === source && m.page === t.page,
    );
    const style = view.getComputedStyle(it.box);
    const base = geometry(it.box, settings(it, t).part);
    const r = localRect(it.box, base.rotation || 0);
    const dx =
      delta?.[i]?.offsetX === undefined
        ? 0
        : delta[i].offsetX! - (base.offsetX ?? 0);
    const dy =
      delta?.[i]?.offsetY === undefined
        ? 0
        : delta[i].offsetY! - (base.offsetY ?? 0);
    const m: CanvasMount = {
      source,
      page: t.page,
      parent,
      x:
        r.x +
        dx -
        bounds.left -
        root.clientLeft -
        origin('x') -
        (base.offsetX ?? 0) +
        root.scrollLeft,
      y:
        r.y +
        dy -
        bounds.top -
        root.clientTop -
        origin('y') -
        (base.offsetY ?? 0) +
        root.scrollTop,
      w: r.width,
      h: r.height,
      slot: old?.slot,
      baseline: old?.baseline,
      styles: appearanceOnDrop(it.box, root, r),
    };
    if (!old && !['fixed', 'absolute'].includes(style.position)) {
      m.slot = [
        r.width,
        r.height,
        ...[
          style.marginTop,
          style.marginRight,
          style.marginBottom,
          style.marginLeft,
        ].map((v) => parseFloat(v) || 0),
      ];
    }
    if (!old && m.slot && style.display.startsWith('inline')) {
      m.baseline = slotBaseline(it.box, r, base.offsetY ?? 0, m.slot[4]);
    }
    // Preserve inherited text metrics when a selector such as .hero h1
    // no longer matches. Explicit design rules still take precedence.
    if (!it.instance && it.text !== undefined) {
      if (
        style.fontFamily.length <= 240 &&
        /^[\p{L}\p{N} ,'"_-]+$/u.test(style.fontFamily)
      )
        m.family = style.fontFamily;
      m.size = parseFloat(style.fontSize);
      m.weight = parseFloat(style.fontWeight) || 400;
      if (style.lineHeight.endsWith('px'))
        m.leading = parseFloat(style.lineHeight);
      if (style.letterSpacing.endsWith('px'))
        m.tracking = parseFloat(style.letterSpacing);
      const rgb = style.color.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
      if (rgb)
        m.color =
          '#' +
          rgb
            .slice(1)
            .map((n) => Number(n).toString(16).padStart(2, '0'))
            .join('');
    }
    moves.set(source, m);
  }
  const mounts = [
    ...(t.draft.mounts ?? []).filter(
      (m) => m.page !== t.page || !moves.has(m.source),
    ),
    ...moves.values(),
  ];
  return { ...t.draft, mounts };
}
