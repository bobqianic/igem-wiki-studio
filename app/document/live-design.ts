import { type Design, designLimit, validateDesign } from './template-design';
import { sameSnapshot } from './property-merge';

// Each message stands on its own against a saved revision. A slow receiver
// may miss intermediate frames without missing a change. Reuse unchanged
// records by index so typing never resends an entire site or its artwork.
const arrays = [
  'rules',
  'placements',
  'components',
  'stacking',
  'mounts',
] as const;
export type CanvasPatch = {
  version: number;
  theme?: Design['theme'];
} & Partial<Record<(typeof arrays)[number], unknown[] | null>>;
export type CanvasFrame = { id: string; patch: CanvasPatch | null };

function checkScriptChanges(base: Design, next: Design) {
  const scripts = (d: Design) =>
    [
      ...d.rules,
      ...d.components.flatMap((c) => c.blocks),
      ...d.placements.flatMap((p) => Object.values(p.overrides || {})),
    ].flatMap((item) =>
      item.artwork?.javascript ? [JSON.stringify(item.artwork)] : [],
    );
  const known = new Set(scripts(base));
  if (scripts(next).some((item) => !known.has(item)))
    throw Error('Apply custom scripts before sharing them.');
}

export function canvasPatch(
  base: Design,
  next: Design,
  version: number,
): CanvasPatch | null {
  checkScriptChanges(base, next);
  const patch: CanvasPatch = { version };
  if (!sameSnapshot(base.theme, next.theme)) patch.theme = next.theme;
  for (const key of arrays) {
    const a = base[key],
      b = next[key];
    if (sameSnapshot(a, b)) continue;
    patch[key] =
      b?.map((item, i) => (sameSnapshot(item, a?.[i]) ? i : item)) ?? null;
  }
  return Object.keys(patch).length > 1 ? patch : null;
}

export function expandCanvasPatch(base: Design, patch: CanvasPatch): Design {
  if (
    !patch ||
    !Number.isSafeInteger(patch.version) ||
    patch.version < 0 ||
    Object.keys(patch).some(
      (k) => !['version', 'theme', ...arrays].includes(k),
    ) ||
    JSON.stringify(patch).length > designLimit + 128
  )
    throw Error('Invalid canvas preview.');
  const next = { ...base };
  if (Object.hasOwn(patch, 'theme')) next.theme = patch.theme!;
  for (const key of arrays) {
    const list = patch[key];
    if (list === undefined) continue;
    if (list === null && (key === 'mounts' || key === 'stacking')) {
      delete next[key];
      continue;
    }
    if (!Array.isArray(list)) throw Error('Invalid preview list.');
    const rows = list.map((item, i) => {
      if (typeof item !== 'number') return item;
      if (i !== item || !base[key]?.[i])
        throw Error('Invalid preview reference.');
      return base[key]![i];
    });
    Object.assign(next, { [key]: rows });
  }
  validateDesign(next);
  checkScriptChanges(base, next);
  return next;
}
