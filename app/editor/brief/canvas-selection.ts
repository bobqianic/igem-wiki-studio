import type { ReactNode } from 'react';
import type {
  Design,
  Rule,
  Part,
  BoxGeometry,
} from '../../document/template-design';
import type { OutlineItem } from '../../document/template-tree';
import {
  geometry,
  geometryPatch,
  objectTargets as targets,
  excluded as skip,
  union,
  translateBy,
  type Subject,
} from './box-edit';

export type QuickTools = {
  linkData: import('../object-link').LinkData;
  openEquation?: (id:string, anchor:import('../canvas-equation').Anchor)=>void;
  cropImage?: (image: HTMLImageElement) => void;
  page: string;
  items: OutlineItem[];
  rules: Map<string, Rule>;
  draft: Design;
  prose?: import('../../live-text').LiveText;
  finishText:(change:{target:string;instance?:string;patch:Partial<Rule>},prior?:Partial<Rule>,shared?:Set<string>)=>void;
  stageText: (change?: {
    target: string;
    patch: Partial<Rule>;
    instance?: string;
  },typing?:boolean) => void;
  canvasId: string;
  clipboard: import('./use-canvas-clipboard').CanvasClipboard;
  commit: (draft: Design, keepSelection?: boolean) => void;
  notify: (message: string) => void;
  batch: (
    changes: { target: string; patch: Partial<Rule>; instance?: string }[],
  ) => void;
  selectionPanel: (panel: ReactNode) => void;
  apply: (target: string, patch: Partial<Rule>, instance?: string) => void;
};
export type Hit = {
  key: string;
  instance?: string;
  heading?: boolean;
  el: HTMLElement;
  box: HTMLElement;
  text?: string;
};
export function settings(hit: Hit, tools: QuickTools) {
  if (hit.instance) {
    const p = tools.draft.placements.find((p) => p.id === hit.instance);
    const local = p?.overrides?.[hit.key];
    const tile = tools.draft.components
      .find((c) => c.id === p?.component)
      ?.blocks.find((b) => b.id === hit.key);
    return {
      local,
      part: {
        ...tile,
        ...local,
        compactBox: { ...tile?.compactBox, ...local?.compactBox },
      } as Part,
    };
  }
  return {
    local: tools.draft.rules.find(
      (r) => r.scope === tools.page && r.target === hit.key,
    ),
    part: tools.rules.get(hit.key),
  };
}
// Large group and marquee selections resolve an item for each DOM node.
// Cache the immutable outline by identity instead of scanning it per hit.
const outlines = new WeakMap<OutlineItem[], Map<string, OutlineItem>>();
export function itemFor(t: QuickTools, key: string) {
  let index = outlines.get(t.items);
  if (!index) {
    index = new Map();
    for (const item of t.items) if (!index.has(item.key)) index.set(item.key, item);
    outlines.set(t.items, index);
  }
  return index.get(key);
}
export function hit(
  target: HTMLElement,
  tools: QuickTools,
  includeContainers = false,
): Hit | undefined {
  if (!target?.closest || target.closest(skip)) return;
  // SVG paths are not separate editable blocks. Anchor handles on the artwork.
  const box =
    target.closest<HTMLElement>('svg[data-template-key]') ||
    target.closest<HTMLElement>(targets);
  if (!box) return;
  const { designBlock, layerId, templateKey } = box.dataset;
  if (designBlock) {
    const instance = box.closest<HTMLElement>('[data-design-instance]')?.dataset
      .designInstance;
    const p = tools.draft.placements.find((v) => v.id === instance);
    const block = tools.draft.components
      .find((v) => v.id === p?.component)
      ?.blocks.find((b) => b.id === designBlock);
    if (!p || !block) return;
    const editable = ['text', 'heading', 'button', 'quote'].includes(
      block.kind,
    );
    if (
      !editable &&
      !includeContainers &&
      ['stack', 'columns'].includes(block.kind)
    )
      return;
    return {
      key: designBlock,
      instance,
      el: box,
      box,
      text: editable
        ? (p.overrides?.[designBlock]?.text ?? block.text ?? '')
        : undefined,
    };
  }
  const key = templateKey || layerId;
  if (!key) return;
  const part = box.hasAttribute('data-canvas-part');
  const item = itemFor(tools, part ? key.split(':')[0] : key);
  if (!item || item.locked) return;
  const luca = !!box.closest('[data-template-theme="luca"]');
  if ((item.headerPart || item.footerPart) && !(luca && (layerId || part))) return;
  const r = tools.rules.get(key);
  if (part) {
    const el = box.querySelector<HTMLElement>(':scope > [data-part-label],:scope > summary > [data-part-label]') || box;
    const authored = box.dataset.canvasPart === 'nav' ? undefined : itemFor(tools,key)?.text;
    return { key, box, el, text: r?.text ?? authored ?? el.textContent ?? '' };
  }
  const field = target.closest<HTMLElement>('[data-node-text],.canvas-button') ||
    (item.tag === 'text' && !item.text && item.textHeading
      ? box.querySelector<HTMLElement>(':scope > .media-text > [data-node-text="title"]') : null);
  const heading =
    field?.dataset.nodeText === 'title' && item.textHeading !== undefined;
  const text = heading
    ? (r?.footerHeading ?? r?.textHeading ?? item.textHeading)
    : (r?.text ?? item.text);
  if (
    !includeContainers &&
    !(luca && layerId && ['section','accordion','template'].includes(box.dataset.layerKind || '')) &&
    text === undefined &&
    !item.artwork &&
    item.src === undefined &&
    !['image', 'video', 'svg', 'canvas', 'img', 'iframe'].includes(item.tag)
  )
    return;
  return { key, box, el: field || box, heading, text };
}

export function resolveHit(item: Hit, tools: QuickTools) {
  const { box, key, instance, heading } = item;
  const updated = box.isConnected
    ? box
    : box.ownerDocument.querySelector<HTMLElement>(
        instance
          ? '[data-block-owner="' +
              CSS.escape(instance) +
              '"][data-design-block="' +
              CSS.escape(key) +
              '"]'
          : '[data-template-key="' +
              CSS.escape(key) +
              '"],[data-layer-id="' +
              CSS.escape(key) +
              '"]',
      );
  if (!updated || !updated.getClientRects().length) return;
  const el =
    item.el === item.box
      ? updated
      : item.el.isConnected
        ? item.el
        : updated.querySelector<HTMLElement>(
            heading
              ? '[data-node-text="title"]'
              : ':scope > [data-part-label],:scope > summary > [data-part-label],[data-node-text="body"],.canvas-button',
          ) || updated;
  const found = hit(el, tools, true);
  if (found && found.box === updated)
    return found.el === item.el ? item : found;
}
const group = (item: Hit, t: QuickTools) => settings(item, t).part?.groupId;
export function applyBoxes(items: Hit[], values: BoxGeometry[], t: QuickTools) {
  t.batch(
    items.flatMap((item, i) => {
      const patch = values[i];
      if (!patch || !Object.keys(patch).length) return [];
      const { part, local } = settings(item, t);
      const prior = geometry(item.box, part);
      if (
        (Object.keys(patch) as (keyof BoxGeometry)[]).every(
          (k) => (prior[k] ?? 0) === patch[k],
        )
      )
        return [];
      return [
        {
          target: item.key,
          instance: item.instance,
          patch: geometryPatch(item.box, local, patch),
        },
      ];
    }),
  );
}

export function subjects(items: Hit[], t: QuickTools): Subject[] {
  return items.map((item) => ({
    box: item.box,
    base: geometry(item.box, settings(item, t).part),
  }));
}
export function available(doc: Document, t: QuickTools, containers: boolean) {
  const result: Hit[] = [];
  for (const el of doc.querySelectorAll<HTMLElement>(targets)) {
    const item = hit(el, t, containers);
    if (item?.box !== el || !el.getClientRects().length) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) continue;
    if (
      !containers &&
      item.text !== undefined &&
      !item.text.trim() &&
      !el.textContent?.trim()
    )
      continue;
    result.push(item);
  }
  return result;
}
// Only include one level of a subtree, so a child never receives both its
// own transformation and a second transformation through an ancestor.
function append(existing: Hit[], added: Hit[]) {
  return added.reduce((list, item) => {
    if (list.some((v) => v.box.contains(item.box))) return list;
    return [...list.filter((v) => !item.box.contains(v.box)), item];
  }, existing);
}
export function groupOwner(next: Hit, t: QuickTools) {
  let owner = next;
  // A click inside a grouped section selects the containing group.
  for (
    let node = next.box.parentElement;
    node && !group(owner, t);
    node = node.parentElement
  ) {
    if (!node.matches(targets)) continue;
    const parent = hit(node, t, true);
    if (parent && group(parent, t)) owner = parent;
  }
  return owner;
}

// History can restore a group while just one of its members is selected.
export function includeGroups(items: Hit[], t: QuickTools) {
  if (!items.length) return items;
  const ids = new Set(
    items.map((v) => group(groupOwner(v, t), t)).filter(Boolean),
  );
  if (!ids.size) return items;
  const others = available(items[0].box.ownerDocument, t, true).filter((v) => {
    const id = group(v, t);
    return id && ids.has(id);
  });
  return append(items, others);
}
export function selectObject(
  next: Hit,
  existing: Hit[],
  toggle: boolean,
  t: QuickTools,
) {
  const owner = groupOwner(next, t);
  const id = group(owner, t);
  const target = existing.find((v) => v.box.contains(owner.box));
  if (!toggle && target && existing.length > 1) return existing;
  const added = id ? includeGroups([owner], t) : [owner];
  if (!toggle) return append([], added);
  if (target) {
    const oldId = group(target, t);
    return existing.filter((v) =>
      oldId ? group(v, t) !== oldId : v.box !== target.box,
    );
  }
  return append(existing, added);
}

export function marquee(
  e: PointerEvent,
  t: QuickTools,
  prior: Hit[],
  done: (items: Hit[]) => void,
) {
  const target = e.target as HTMLElement,
    doc = target.ownerDocument;
  const shape = doc.createElement('div');
  shape.style.cssText =
    'position:fixed;pointer-events:none;z-index:2147483646;background:color-mix(in srgb,var(--studio-selection, #0871f6) 8%,transparent);outline:1px solid var(--studio-selection, #0871f6)';
  let rect: DOMRect | undefined;
  function move(ev: PointerEvent) {
    if (ev.pointerId !== e.pointerId) return;
    const x = Math.min(ev.clientX, e.clientX),
      y = Math.min(ev.clientY, e.clientY);
    const w = Math.abs(ev.clientX - e.clientX),
      h = Math.abs(ev.clientY - e.clientY);
    if (!rect && Math.hypot(w, h) < 5) return;
    if (!rect) {
      target.setPointerCapture(e.pointerId);
      doc.body.appendChild(shape);
    }
    ev.preventDefault();
    doc.defaultView?.getSelection()?.removeAllRanges();
    rect = new DOMRect(x, y, w, h);
    Object.assign(shape.style, {
      left: x + 'px',
      top: y + 'px',
      width: w + 'px',
      height: h + 'px',
    });
  }
  function end(ev: PointerEvent) {
    if (ev.pointerId !== e.pointerId) return;
    cancel();
    if (!rect) return;
    const all = available(doc, t, false);
    const matches = all.filter((item) => {
      const r = item.box.getBoundingClientRect();
      if (
        r.left < rect!.left ||
        r.right > rect!.right ||
        r.top < rect!.top ||
        r.bottom > rect!.bottom
      )
        return false;
      return true;
    });
    done(includeGroups(append(prior, matches), t));
    const suppress = (evt: MouseEvent) => {
      evt.preventDefault();
      evt.stopImmediatePropagation();
    };
    doc.defaultView?.addEventListener('click', suppress, true);
    setTimeout(
      () => doc.defaultView?.removeEventListener('click', suppress, true),
      0,
    );
  }
  function escape(ev: KeyboardEvent) {
    if (ev.key === 'Escape') cancel();
  }
  function cancel() {
    shape.remove();
    doc.removeEventListener('pointermove', move, true);
    doc.removeEventListener('pointerup', end, true);
    doc.removeEventListener('pointercancel', cancel, true);
    doc.removeEventListener('keydown', escape, true);
    target.removeEventListener('lostpointercapture', cancel);
    if (target.hasPointerCapture(e.pointerId))
      target.releasePointerCapture(e.pointerId);
  }
  doc.addEventListener('pointermove', move, true);
  doc.addEventListener('pointerup', end, true);
  doc.addEventListener('pointercancel', cancel, true);
  doc.addEventListener('keydown', escape, true);
  target.addEventListener('lostpointercapture', cancel);
  return cancel;
}

export type Arrange =
  | 'left'
  | 'center'
  | 'right'
  | 'top'
  | 'middle'
  | 'bottom'
  | 'horizontal'
  | 'vertical';
export function selectionUnits(items: Hit[], t: QuickTools) {
  const units = new Map<string | number, number[]>();
  items.forEach((item, i) => {
    const id = group(item, t) ?? i;
    units.set(id, [...(units.get(id) ?? []), i]);
  });
  const grouped = units.size === 1 && items.length > 1;
  // Inside one selected group align its members. When selected alongside
  // other objects, each group moves as one unit.
  return {
    grouped,
    parts: grouped ? items.map((_, i) => [i]) : Array.from(units.values()),
    hasGroups: Array.from(units.keys()).some((id) => typeof id === 'string'),
  };
}
export function arrangeObjects(
  action: Arrange,
  objects: Subject[],
  parts: number[][],
) {
  const groups = parts.map((indices) => ({
    indices,
    rect: union(indices.map((i) => objects[i].box.getBoundingClientRect())),
  }));
  const total = union(groups.map((g) => g.rect));
  const horizontal = ['left', 'center', 'right', 'horizontal'].includes(action);
  const start = horizontal ? 'left' : 'top',
    size = horizontal ? 'width' : 'height';
  const offsets = objects.map(() => 0);
  if (action === 'horizontal' || action === 'vertical') {
    if (groups.length < 3) return [];
    groups.sort((a, b) => a.rect[start] - b.rect[start]);
    const first = groups[0].rect,
      last = groups[groups.length - 1].rect;
    const gap =
      (last[start] +
        last[size] -
        first[start] -
        groups.reduce((sum, g) => sum + g.rect[size], 0)) /
      (groups.length - 1);
    let next = first[start];
    for (const { indices, rect } of groups) {
      indices.forEach((i) => (offsets[i] = next - rect[start]));
      next += rect[size] + gap;
    }
  } else {
    const factor =
      action === 'center' || action === 'middle'
        ? 0.5
        : action === 'right' || action === 'bottom'
          ? 1
          : 0;
    for (const { indices, rect } of groups) {
      const delta =
        total[start] - rect[start] + (total[size] - rect[size]) * factor;
      indices.forEach((i) => (offsets[i] = delta));
    }
  }
  return objects.map(
    (v, i) =>
      translateBy(
        [v],
        horizontal ? offsets[i] : 0,
        horizontal ? 0 : offsets[i],
      )[0],
  );
}
