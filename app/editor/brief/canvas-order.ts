import type { CanvasLevel, Design } from '../../document/template-design';
import { objectTargets } from './box-edit';
import {
  available,
  groupOwner,
  hit,
  settings,
  type Hit,
  type QuickTools,
} from './canvas-selection';
import { identity } from './canvas-parents';

export type OrderAction = 'front' | 'forward' | 'backward' | 'back';
export type Unit = { items: Hit[]; selected: boolean; interleaved?: boolean };
const toolAreas =
  '.studio-locked,.canvas-hidden,.wiki-sidebar,[data-page-index-host]';
const group = (it: Hit, t: QuickTools) => settings(it, t).part?.groupId;
export const intersects = (a: DOMRect, b: DOMRect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

// Browser hit testing gives the real paint order, including transforms and
// overlapping frames. Don't count a text span, its box and its parent as
// three separate options. The Parent buttons still reach the containers.
export function objectsAt(doc: Document, x: number, y: number, t: QuickTools) {
  const hits: Hit[] = [];
  const seen = new Set<string>();
  for (const element of doc.elementsFromPoint(x, y)) {
    if (element.closest(toolAreas)) continue;
    const item = hit(element as HTMLElement, t, true);
    if (!item) continue;
    const owner = groupOwner(item, t);
    const id = group(owner, t);
    const key = id ? 'group:' + id : identity(owner);
    if (seen.has(key)) continue;
    seen.add(key);
    hits.push(owner);
  }
  return hits.filter(
    (a) => !hits.some((b) => a !== b && a.box.contains(b.box)),
  );
}
export function cycleAt(items: Hit[], selected: Hit[], t: QuickTools) {
  const index = items.findIndex((it) =>
    selected.some(
      (v) => v.box === it.box || (group(v, t) && group(v, t) === group(it, t)),
    ),
  );
  return items.length
    ? items[(Math.max(0, index) + 1) % items.length]
    : undefined;
}

function isContext(s: CSSStyleDeclaration) {
  return (
    s.zIndex !== 'auto' ||
    s.transform !== 'none' ||
    s.translate !== 'none' ||
    s.scale !== 'none' ||
    s.rotate !== 'none' ||
    s.filter !== 'none' ||
    Number(s.opacity) < 1 ||
    s.isolation === 'isolate' ||
    s.position === 'fixed' ||
    s.position === 'sticky' ||
    /layout|paint|strict|content/.test(s.contain)
  );
}
// An auto z-index does not imply identical paint order: positioned and
// transformed nodes paint above plain flow content at the zero level.
function paintLevel(s: CSSStyleDeclaration) {
  if (s.zIndex !== 'auto') return Number(s.zIndex);
  return s.position !== 'static' || isContext(s) ? 0 : -0.5;
}

// Between different nested frames a CSS stacking context is an indivisible
// layer. Don't silently lift an entire frame when the user picked one child.
function context(box: HTMLElement) {
  const win = box.ownerDocument.defaultView!;
  for (let el = box.parentElement; el; el = el.parentElement) {
    if (el.matches('.page-css-root')) return el;
    const s = win.getComputedStyle(el);
    if (s.display === 'contents') continue;
    if (isContext(s)) return el;
  }
}
function compare(a: Hit, b: Hit, levels: Map<HTMLElement, number>) {
  const diff = levels.get(a.box)! - levels.get(b.box)!;
  if (diff) return diff;
  return a.box === b.box
    ? 0
    : a.box.compareDocumentPosition(b.box) & 4
      ? -1
      : 1;
}

// Produce one back-to-front list for the selected frames. A placement's
// display:contents wrapper is transparent, so copies rank with native peers.
export function stackFor(selected: Hit[], t: QuickTools): Unit[] {
  if (!selected.length) return [];
  const doc = selected[0].box.ownerDocument,
    win = doc.defaultView!;
  const own = new Set(selected.map((it) => it.box));
  const parent = (it: Hit) => it.box.parentElement?.closest(objectTargets);
  const frames = new Set(selected.map(parent));
  const all = available(doc, t, true).filter(
    (it) => !it.box.closest(toolAreas) && groupOwner(it, t).box === it.box,
  );
  const peers = all.filter(
    (it) =>
      own.has(it.box) ||
      (frames.has(parent(it)) &&
        !selected.some(
          (s) => s.box.contains(it.box) || it.box.contains(s.box),
        )),
  );
  const membership = new Set(peers.map((v) => v.box));
  // Detached objects and objects in different non-isolated wrappers can
  // overlap the same siblings even though they have different DOM parents.
  const regions = selected.map((v) => ({
    box: v.box,
    rect: v.box.getBoundingClientRect(),
    context: context(v.box),
  }));
  for (const it of all) {
    if (membership.has(it.box) || it.box.querySelector(objectTargets)) continue;
    const rect = it.box.getBoundingClientRect();
    if (
      !regions.some(
        (s) =>
          intersects(rect, s.rect) &&
          !s.box.contains(it.box) &&
          !it.box.contains(s.box) &&
          s.context === context(it.box),
      )
    )
      continue;
    if (peers.some((v) => v.box.contains(it.box))) continue;
    peers.push(it);
    membership.add(it.box);
  }
  const ids = new Set(peers.map((it) => group(it, t)).filter(Boolean));
  for (const it of all) {
    if (
      !membership.has(it.box) &&
      ids.has(group(it, t)) &&
      !peers.some((v) => v.box.contains(it.box) || it.box.contains(v.box))
    )
      peers.push(it);
  }
  const levels = new Map(
    peers.map((it) => [it.box, paintLevel(win.getComputedStyle(it.box))]),
  );
  const units = new Map<string | HTMLElement, Unit>();
  let previous: Unit | undefined;
  for (const it of peers.sort((a, b) => compare(a, b, levels))) {
    const id = group(it, t) || it.box;
    const unit = units.get(id) ?? { items: [], selected: false };
    if (unit.items.length && previous !== unit) unit.interleaved = true;
    previous = unit;
    unit.items.push(it);
    unit.selected ||= own.has(it.box);
    // The topmost member defines where the group sits among its peers.
    units.delete(id);
    units.set(id, unit);
  }
  return [...units.values()];
}
const overlap = (a: Unit, b: Unit) =>
  a.items.some((v) =>
    b.items.some((w) =>
      intersects(v.box.getBoundingClientRect(), w.box.getBoundingClientRect()),
    ),
  );
export function reorder(units: Unit[], action: OrderAction) {
  const up = action === 'front' || action === 'forward';
  const edge = action === 'front' || action === 'back';
  // Work toward the front. Reversing twice gives symmetric backward moves.
  const list = up ? [...units] : [...units].reverse();
  if (edge) {
    const result = [
      ...list.filter((v) => !v.selected),
      ...list.filter((v) => v.selected),
    ];
    return up ? result : result.reverse();
  }
  for (let i = list.length - 2; i >= 0; i--) {
    const unit = list[i];
    if (!unit.selected || list[i + 1].selected) continue;
    let dest = i + 1;
    // Skip unrelated non-overlapping siblings when a covered peer exists.
    for (let j = i + 1; j < list.length && !list[j].selected; j++) {
      if (overlap(unit, list[j])) {
        dest = j;
        break;
      }
    }
    list.splice(i, 1);
    list.splice(dest, 0, unit);
  }
  return up ? list : list.reverse();
}
// A group made from non-adjacent objects may already have one member
// on top and another behind a peer. Let the first command gather it.
export function orderChanges(units: Unit[], next: Unit[]) {
  return units.some((v, i) => v !== next[i] || v.interleaved);
}
export function applyOrder(
  units: Unit[],
  action: OrderAction,
  t: QuickTools,
): Design | undefined {
  const next = reorder(units, action);
  if (!orderChanges(units, next)) return;
  const old = t.draft.stacking ?? [];
  const rows = new Map(
    old.filter((v) => v.page === t.page).map((v) => [v.source, v]),
  );
  let rank = 0;
  for (const { items } of next) {
    for (const item of items) {
      const source = identity(item);
      const style = item.box.ownerDocument.defaultView!.getComputedStyle(
        item.box,
      );
      const row: CanvasLevel = { page: t.page, source, rank: ++rank };
      if (rows.get(source)?.relative || style.position === 'static')
        row.relative = true;
      rows.set(source, row);
    }
  }
  return {
    ...t.draft,
    stacking: [...old.filter((v) => v.page !== t.page), ...rows.values()],
  };
}
