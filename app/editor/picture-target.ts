import { nodeLocked } from '../canvas-schema';
import { patchNodes } from '../document/operations';
import type { ImageFrame } from '../document/image-frame';
import type { QuickTools } from './brief/canvas-selection';
import type { StudioController } from './use-studio-controller';
import { canvasSurface, type Preview } from './insert-drag';

export function pictureIn(element: Element) {
  if (element.matches('img')) return element as HTMLImageElement;
  return element.querySelector<HTMLImageElement>(
    ':scope > .media-image .media-image-frame > img, :scope.dt-image > img, :scope.canvas-sponsor img',
  );
}

export function pictureTarget(
  c: StudioController,
  tools: QuickTools | undefined,
  img: HTMLImageElement,
) {
  if (
    img.closest(
      'header,footer,[data-site-header],[data-canvas-omit],.canvas-hidden,.studio-locked,.wiki-page-index,[data-page-index-sidebar]',
    )
  )
    return;
  const el = img.closest<HTMLElement>(
    '[data-design-block],[data-template-key],[data-layer-id]',
  );
  if (!el || pictureIn(el) !== img) return;
  const { designBlock, layerId, templateKey, blockOwner } = el.dataset;
  const key = designBlock || templateKey || layerId;
  if (!key) return;
  const owner = el.closest<HTMLElement>('[data-layer-id]')?.dataset.layerId;
  if (owner && nodeLocked(c.document.current, owner)) return;
  const node = c.document.current.nodes.find((v) => v.id === layerId);
  const rule = tools?.rules.get(key);
  const local =
    node?.kind === 'image' &&
    !rule?.src &&
    rule?.imageCrop === undefined &&
    !rule?.imageAspect;
  const instance = designBlock
    ? blockOwner ||
      el.closest<HTMLElement>('[data-design-instance]')?.dataset.designInstance
    : undefined;
  const item = tools?.items.find((i) => i.key === key);
  if (item?.locked || item?.headerPart || item?.footerPart) return;
  if (!local && !instance && (!item || item.src === undefined)) return;
  const placement = instance
    ? tools?.draft.placements.find((p) => p.id === instance)
    : undefined;
  const block =
    placement &&
    tools?.draft.components
      .find((v) => v.id === placement.component)
      ?.blocks.find((v) => v.id === key);
  if (designBlock && !block) return;
  const frame = placement
    ? { ...block, ...placement.overrides?.[key] }
    : { ...node, ...rule };
  const rect = img.getBoundingClientRect();
  const aspect =
    img.clientWidth && img.clientHeight
      ? img.clientWidth / img.clientHeight
      : rect.width / rect.height;
  if (!rect.width || !rect.height || !Number.isFinite(aspect)) return;
  return {
    img,
    key,
    instance,
    local,
    owner,
    src: img.getAttribute('src'),
    crop: frame.imageCrop,
    aspect: frame.imageAspect || aspect,
  };
}
export type Picture = NonNullable<ReturnType<typeof pictureTarget>>;
export function updatePicture(
  c: StudioController,
  tools: QuickTools | undefined,
  target: Omit<Picture, 'img' | 'src'> & { src?: string | null },
  change: ImageFrame & { src?: string },
) {
  const layout = c.document.currentRef.current;
  const { key, instance, owner, local, aspect } = target;
  if (owner && nodeLocked(layout, owner)) throw Error('The image is locked.');
  const patch = { imageAspect: aspect, ...change };
  if (local) {
    const node = layout.nodes.find((n) => n.id === key);
    if (
      !node ||
      node.deleted ||
      node.hidden ||
      node.kind !== 'image' ||
      node.src !== target.src
    )
      throw Error('The image changed. Select it and try again.');
    c.actions.edit(patchNodes(layout, [key], patch));
    c.selection.select(key);
  } else {
    if (!tools) throw Error('Wait for editing to finish and try again.');
    const after = tools.items.find((v) => v.key === key);
    if (!instance && (!after || after.locked))
      throw Error('This image is no longer editable.');
    tools.apply(key, patch, instance);
  }
}

export function pictureAt(
  c: StudioController,
  tools: QuickTools | undefined,
  cursor: Preview['cursor'],
) {
  const surface = canvasSurface(c, cursor.x, cursor.y);
  const el = surface?.el;
  if (!surface || !el) return;
  const root = el.closest(
    '[data-layer-kind="image"],.media-image-frame,[data-design-block].dt-image',
  );
  const img = el.matches('img')
    ? (el as HTMLImageElement)
    : root?.querySelector<HTMLImageElement>('img');
  // The insert menu also creates empty image slots. A file dropped there
  // fills that slot, without inserting an overlapping sibling.
  const empty = root?.querySelector<HTMLElement>('.media-empty');
  const copied = empty?.closest<HTMLElement>('[data-design-block].dt-image');
  const id = empty?.closest<HTMLElement>('[data-layer-id]')?.dataset.layerId;
  const block = copied?.dataset.designBlock,
    instance = copied?.dataset.blockOwner;
  const component = tools?.draft.placements.find(
    (p) => p.id === instance,
  )?.component;
  const copy =
    block &&
    instance &&
    tools?.draft.components
      .find((c) => c.id === component)
      ?.blocks.some((b) => b.kind === 'image' && b.id === block);
  const slot = id
    ? c.document.current.nodes.find(
        (n) =>
          n.id === id &&
          n.kind === 'image' &&
          !n.src &&
          !n.hidden &&
          !n.deleted,
      )
    : undefined;
  const picture = img
    ? pictureTarget(c, tools, img)
    : empty &&
        (copied ? copy : slot) &&
        (!id || !nodeLocked(c.document.current, id)) &&
        !empty.closest('header,footer,[data-site-header],[data-canvas-omit]')
      ? {
          img: empty,
          key: block || id!,
          local: !copied,
          owner: id,
          src: copied ? '' : slot?.src,
          instance,
          crop: undefined,
          aspect: empty.clientWidth / Math.max(1, empty.clientHeight),
        }
      : undefined;
  if (!picture) return;
  const { view, offsetX, offsetY } = surface;
  const r = picture.img.getBoundingClientRect();
  const left = Math.max(view.left, r.left + offsetX),
    top = Math.max(view.top, r.top + offsetY);
  const frame = {
    left,
    top,
    width: Math.min(view.right, r.right + offsetX) - left,
    height: Math.min(view.bottom, r.bottom + offsetY) - top,
  };
  const preview: Preview = {
    label: img ? 'Replace image' : 'Add image',
    cursor,
    replace: true,
    target: { frame, box: frame, name: 'Image', destination: {} },
  };
  return { picture, preview };
}
