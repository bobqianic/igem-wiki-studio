// Runs in a disposable browser fixture against the real Studio iframe.
// Exercise each layer independently, without saving a thousand test versions.
import { templateOutline } from '../app/document/template-outline';
import {
  emptyDesign,
  pageRules,
  validateDesign,
} from '../app/document/template-design';
import { designCss } from '../app/renderer/design-styles';
import {
  previewBoxes,
  translateBy,
  geometryPatch,
} from '../app/editor/brief/box-edit';
import {
  hit,
  subjects,
  selectObject,
} from '../app/editor/brief/canvas-selection';

export function probe(data, page, geometry = true) {
  const doc = document.querySelector(
    'iframe[title="Website canvas"]',
  ).contentDocument;
  const root = doc.querySelector('[data-page-css="' + page + '"]');
  const win = doc.defaultView;
  const items = templateOutline(data, page);
  const draft = emptyDesign();
  const edits = [];
  const tools = { page, items, draft, rules: pageRules(draft, page) };
  const problems = {},
    totals = {},
    hidden = [],
    misses = [];
  const layers = [
    ...root.querySelectorAll('[data-layer-id],[data-canvas-part]'),
  ];
  const before = layers.map((n) => n.getBoundingClientRect());
  const initialWidth = doc.documentElement.scrollWidth;
  const initialHeight = doc.documentElement.scrollHeight;
  const states = new Map(
    [...root.querySelectorAll('details')].map((n) => [n, n.open]),
  );
  const sheet = doc.createElement('style');
  doc.head.append(sheet);
  let fields = 0;
  const rect = (n) => n.getBoundingClientRect();
  const same = (x, y) => Math.abs(x - y) <= 1.1;
  const check = (a, b) =>
    same(a.width, b.width) &&
    same(a.height, b.height) &&
    same(a.left, b.left) &&
    same(a.top, b.top);
  for (const box of layers) {
    const id = box.dataset.layerId || box.dataset.templateKey,
      kind = box.dataset.layerKind || box.dataset.canvasPart;
    const details = box.parentElement.closest('details');
    if (details) details.open = true;
    const item = items.find((v) => v.key === id);
    const label =
      kind + ' ' + (item?.label || box.textContent || id).slice(0, 23);
    const fail = (name, reason = label) => {
      (problems[name] ??= []).push(reason);
    };
    const origin = rect(box);
    if (!origin.width || !origin.height) {
      hidden.push(label);
      if (id !== 'custom-heading') fail('missing');
      continue;
    }
    totals[kind] = (totals[kind] || 0) + 1;
    if (!item) fail('missingOutline');
    if (origin.right < 1 || origin.left > win.innerWidth - 1) fail('offscreen');
    const at = hit(box, tools, true);
    if (
      !at ||
      at.key !== id ||
      selectObject(at, [], false, tools)[0]?.key !== id
    )
      fail('unselectable');
    if (!hit(box, tools)) misses.push(label);
    if (box.hasAttribute('data-canvas-part')) {
      fields++;
      if (!at?.text?.trim() || hit(at.el, tools)?.key !== id)
        fail('notEditable');
    }
    for (const field of box.querySelectorAll('[data-node-text]')) {
      if (
        field.closest('[data-layer-id]') !== box ||
        !field.offsetWidth ||
        !field.offsetHeight
      )
        continue;
      fields++;
      const selected = hit(field, tools);
      if (!selected || selected.key !== id || selected.text === undefined)
        fail('notEditable');
      else if (selected.text.trim() !== field.textContent.trim())
        fail('textMismatch', [
          label,
          selected.text.slice(0, 18),
          field.textContent.slice(0, 18),
        ]);
    }
    if (!geometry) {
      if (details) details.open = states.get(details);
      continue;
    }
    const set = subjects([at || { key: id, box, el: box }], tools);
    edits.push({
      scope: page,
      target: id,
      ...geometryPatch(box, undefined, {
        offsetX: 1,
        offsetY: 1,
        boxWidth: Math.max(1, Math.round(origin.width)),
        boxHeight: Math.max(1, Math.round(origin.height)),
      }),
      style: { italic: true },
      ...(item?.text !== undefined && kind !== 'nav' ? { text: 'Edited' } : {}),
      ...(item?.textHeading !== undefined ? { textHeading: 'Checked' } : {}),
    });
    const direct = previewBoxes(set);
    const save = (patch) => {
      const r = {
        scope: page,
        target: id,
        ...geometryPatch(box, undefined, patch),
      };
      const next = validateDesign({ ...draft, rules: [r] });
      sheet.textContent = designCss(next, page, pageRules(next, page));
    };
    try {
      const moved = translateBy(set, 7, 5);
      direct.draw(moved);
      const moving = rect(box);
      if (
        !same(moving.left - origin.left, 7) ||
        !same(moving.top - origin.top, 5)
      )
        fail('drag');
      direct.clear();
      save(moved[0]);
      if (!check(moving, rect(box))) fail('drop');
      sheet.textContent = '';
      const width = Math.max(8, Math.round(origin.width) - 9);
      const height = Math.round(origin.height) + 12;
      const size = previewBoxes(set);
      const changed = size.resize(width, height);
      size.draw(changed);
      const resized = rect(box);
      const reflowed =
        resized.height > height &&
        same(parseFloat(win.getComputedStyle(box).minHeight), height) &&
        box.scrollHeight <= box.clientHeight + 1;
      if (
        !same(width, resized.width) ||
        !(same(height, resized.height) || reflowed)
      )
        fail('resize', [
          label,
          width,
          height,
          Math.round(resized.width),
          Math.round(resized.height),
        ]);
      size.clear();
      save(changed[0]);
      if (!check(resized, rect(box))) fail('resizeDrop');
    } catch (e) {
      fail('error', [label, e.message]);
    } finally {
      sheet.textContent = '';
    }
    if (!check(origin, rect(box))) fail('layoutShift');
    if (details) details.open = states.get(details);
  }
  sheet.remove();
  const changed = layers.filter((n, i) => !check(rect(n), before[i]));
  if (changed.length)
    problems.notRestored = changed.map(
      (n) => n.dataset.layerId || n.dataset.templateKey,
    );
  if (
    doc.documentElement.scrollWidth !== initialWidth ||
    doc.documentElement.scrollHeight !== initialHeight ||
    initialWidth > win.innerWidth + 1
  )
    problems.overflow = [initialWidth, win.innerWidth];
  if (misses.length) problems.noDirectHit = misses;
  return {
    edits,
    page,
    inner: win.innerWidth,
    scroll: doc.documentElement.scrollWidth,
    totals,
    fields,
    hidden,
    problems,
  };
}
