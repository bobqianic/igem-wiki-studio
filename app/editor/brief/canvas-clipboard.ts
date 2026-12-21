import {
  copiedAppearance,
  copyText,
  withoutMotion,
  type CopiedAnimations,
} from './copy-appearance';
import { localRect } from './transform-math';
import { geometry } from './box-edit';
import type { Design, Tile } from '../../document/template-design';
import { safeLink } from '../../link-url';
import { canContain } from '../../document/template-tree';
import { hit, itemFor, settings, type QuickTools, type Hit } from './canvas-selection';
import { objectTargets, union } from './box-edit';

import {placeCopy,removeSelection,type Clip} from '../../document/selection-copy';
export type {Clip} from '../../document/selection-copy';
const uid = () => crypto.randomUUID();
// Built-in shapes contain just SVG geometry. Preserve the editable drawing
// without copying editor controls, scripts or document-specific IDs.
function shapeArtwork(box: HTMLElement) {
  const svg = box.querySelector(':scope > .media-shape > svg');
  if (!svg) return;
  const drawing = svg.cloneNode(true) as SVGElement;
  for (const node of [drawing, ...drawing.querySelectorAll('*')]) {
    if (
      !['svg', 'g', 'ellipse', 'polygon', 'path', 'rect'].includes(
        node.localName,
      )
    ) {
      node.remove();
      continue;
    }
    for (const name of node.getAttributeNames())
      if (
        ![
          'viewBox',
          'preserveAspectRatio',
          'fill',
          'stroke',
          'stroke-width',
          'cx',
          'cy',
          'rx',
          'ry',
          'points',
          'vector-effect',
          'd',
          'x',
          'y',
          'width',
          'height',
        ].includes(name)
      )
        node.removeAttribute(name);
  }
  return { markup: new XMLSerializer().serializeToString(drawing) };
}
function parentKey(el: HTMLElement) {
  return el.dataset.templateKey || el.dataset.layerId;
}
function commonParent(items: Hit[], t: QuickTools) {
  for (let node = items[0].box.parentElement; node; node = node.parentElement) {
    const key = parentKey(node);
    if (!key || !items.every((v) => node!.contains(v.box))) continue;
    const info = itemFor(t, key);
    if (info && !info.locked && (!info.depth || canContain(info.tag)))
      return key;
  }
}
// Snapshot serializable design values, never elements or live HTML. Source
// rules, group IDs, linked instances and text bindings are not shared.
export function snapshot(items: Hit[], t: QuickTools): Clip {
  return withoutMotion(
    items.map((item) => item.box),
    (frames) => capture(items, t, frames),
  );
}
function capture(items: Hit[], t: QuickTools, frames: CopiedAnimations): Clip {
  const blocks: Tile[] = [];
  const bounds = union(items.map((v) => v.box.getBoundingClientRect()));
  const view = items[0].box.ownerDocument.defaultView!;
  function copy(item: Hit, origin: DOMRect, parent?: string, depth = 0) {
    const { box, key, instance } = item;
    const base = geometry(box, settings(item, t).part);
    // A rotated template label already has a larger client rectangle.
    // Reapply its CSS transform to the untransformed box exactly once.
    const transform = view.getComputedStyle(box).transform;
    const matrix = transform === 'none' ? undefined : new DOMMatrix(transform);
    const r = localRect(box, base.rotation || 0, 1, !!matrix);
    if (matrix) {
      r.x -= matrix.e;
      r.y -= matrix.f;
    }
    if (!r.width || !r.height) return;
    if (depth > 8 || blocks.length >= 200)
      throw Error('Select a smaller section to copy.');
    const info = instance ? undefined : itemFor(t, key);
    const part = settings(item, t).part;
    const tile = instance ? (part as Tile) : undefined;
    const art =
      part?.artwork ??
      info?.artwork ??
      (info?.tag === 'shape' ? shapeArtwork(box) : undefined);
    const src =
      part?.src ??
      info?.src ??
      (box.matches('img') ? box.getAttribute('src') : undefined);
    const sourceLink = src ? box.closest('a')?.getAttribute('href') : undefined;
    const href =
      part?.href ??
      info?.href ??
      (safeLink(sourceLink) ? sourceLink : undefined);
    const text = hit(item.el, t, true)?.text ?? part?.text ?? item.text;
    const content =
      box.querySelector<HTMLElement>(
        ':scope > .media-text [data-node-text="body"], :scope > .canvas-button, :scope > .media-button > .canvas-button, :scope > [data-copy-content]',
      ) || item.el;
    const title = box.querySelector<HTMLElement>(
      ':scope > .media-text [data-node-text="title"]',
    );
    const tag = box.localName;
    const kind: Tile['kind'] = art
      ? /^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(art.markup)
        ? 'svg'
        : 'widget'
      : tile?.kind ||
        (title
          ? 'stack'
          : src != null
            ? 'image'
            : tag === 'hr'
              ? 'divider'
              : text !== undefined
                ? href || tag === 'a' || info?.tag === 'button'
                  ? 'button'
                  : /^h[1-6]$/.test(tag) || item.heading
                    ? 'heading'
                    : tag === 'blockquote'
                      ? 'quote'
                      : 'text'
                : 'stack');
    const id = uid();
    const b: Tile = {
      id,
      kind,
      parent,
      groupId: part?.groupId,
      groupLink: part?.groupLink,
      objectLink: part?.objectLink ?? info?.objectLink,
      motion: part?.motion,
      rotation: base.rotation,
      flipX: base.flipX,
      flipY: base.flipY,
      groupRotation: base.groupRotation,
      compactBox:
        base.rotation || base.flipX || base.flipY
          ? {
              rotation: base.rotation,
              flipX: base.flipX,
              flipY: base.flipY,
              groupRotation: base.groupRotation,
            }
          : undefined,
      canvas: {
        x: r.left - origin.left,
        y: r.top - origin.top,
        w: r.width,
        h: r.height,
        styles: copiedAppearance(box, title ? box : content),
        keyframes: frames.get(box),
      },
    };
    if (art) {
      b.artwork = { ...art };
      b.alt = part?.alt ?? info?.alt ?? info?.label;
    }
    if (src != null && !art) {
      b.src = src;
      b.imageCrop =
        part?.imageCrop === undefined ? info?.imageCrop : part.imageCrop;
      b.imageAspect = part?.imageAspect ?? info?.imageAspect;
      b.alt = part?.alt ?? info?.alt ?? '';
    }
    if (href) b.href = href;
    if (
      kind === 'button' &&
      content !== box &&
      content.matches('.canvas-button,[data-copy-content]')
    ) {
      b.canvas!.buttonFace = true;
      b.text = text ?? '';
    } else if (text !== undefined && !title) {
      b.text = part?.textRuns?.length
        ? text
        : copyText(content, text, b.canvas!);
    }
    if (b.text !== undefined && part?.textRuns?.length)
      b.textRuns = part.textRuns;
    blocks.push(b);
    if (kind === 'columns' || kind === 'stack') {
      const start = blocks.length;
      // An absolutely positioned child uses its parent's inner border edge.
      const inner = new DOMRect(
        r.x + box.clientLeft,
        r.y + box.clientTop,
        r.width,
        r.height,
      );
      if (title) {
        for (const field of [title, content]) {
          const rect = field.getBoundingClientRect();
          if (!rect.width || !rect.height) continue;
          const canvas = {
            x: rect.x - inner.x,
            y: rect.y - inner.y,
            w: rect.width,
            h: rect.height,
            styles: copiedAppearance(field, field),
          };
          const value =
            field === title
              ? (t.rules.get(key)?.textHeading ??
                info?.textHeading ??
                field.textContent ??
                '')
              : (part?.text ?? info?.text ?? '');
          const textRuns =
            field === title ? t.rules.get(key)?.headingRuns : part?.textRuns;
          blocks.push({
            id: uid(),
            parent: id,
            kind: field === title ? 'heading' : 'text',
            text: textRuns?.length ? value : copyText(field, value, canvas),
            textRuns,
            canvas,
          });
        }
      }
      for (const el of box.querySelectorAll<HTMLElement>(objectTargets)) {
        if (el.parentElement?.closest(objectTargets) !== box) continue;
        const child = hit(el, t, true);
        if (child && child.box === el) copy(child, inner, id, depth + 1);
      }
      if (start === blocks.length) {
        const value = box.textContent?.trim();
        if (!value)
          throw Error(
            'This object cannot be copied as an editable block. Select its content instead.',
          );
        b.kind = 'text';
        b.text = value;
      }
    }
  }
  for (const item of items) copy(item, bounds);
  if (!blocks.length) throw Error('Select a visible object to copy.');
  return {
    blocks,
    canvasId: t.canvasId,
    page: t.page,
    anchor: commonParent(items, t),
    x: bounds.left + view.scrollX,
    y: bounds.top + view.scrollY,
    count: 0,
    label: (items.length > 1
      ? items.length + ' objects'
      : blocks[0].text?.trim() || blocks[0].alt || blocks[0].kind
    ).slice(0, 74),
  };
}

export function paste(clip: Clip, t: QuickTools, doc: Document) {
  const view = doc.defaultView!;
  const same = clip.canvasId === t.canvasId && clip.page === t.page;
  const anchor =
    same && clip.anchor
      ? doc.querySelector<HTMLElement>(
          '[data-template-key="' +
            CSS.escape(clip.anchor) +
            '"],[data-layer-id="' +
            CSS.escape(clip.anchor) +
            '"]',
        )
      : null;
  const root = anchor || doc.querySelector<HTMLElement>('.page-css-root');
  if (!root) throw Error('Wait for the page to open before pasting.');
  const r = root.getBoundingClientRect();
  // Cross-page copies use document coordinates. The destination header,
  // viewport scroll and template grid must not shift or scale the selection.
  const shift = same ? 20 * (clip.count + 1) : 0;
  const css = view.getComputedStyle(root);
  const origin = (axis: string) =>
    root.hasAttribute('data-fit-frame')
      ? parseFloat(css.getPropertyValue('--studio-origin-' + axis)) || 0
      : 0;
  const x =
    clip.x +
    shift -
    view.scrollX -
    r.left -
    root.clientLeft -
    origin('x') +
    root.scrollLeft;
  const y =
    clip.y +
    shift -
    view.scrollY -
    r.top -
    root.clientTop -
    origin('y') +
    root.scrollTop;
  return placeCopy(clip,t,x,y,same,!!anchor);
}
export function removeObjects(items: Hit[], t: QuickTools): Design {
  return removeSelection(items,t);
}
