import type { Design, Placement, Tile } from './template-design';
export type Clip = {
  blocks: Tile[];
  canvasId: string;
  page: string;
  anchor?: string;
  x: number;
  y: number;
  count: number;
  label: string;
};
const uid = () => crypto.randomUUID();
export function placeCopy(
  clip: Clip,
  t: { draft: Design; page: string },
  x: number,
  y: number,
  same: boolean,
  anchor: boolean,
) {
  const ids = new Map(clip.blocks.map((b) => [b.id, uid()]));
  const groups = new Map<string, string>();
  const blocks = clip.blocks.map((b) => {
    const u: Tile = {
      ...b,
      id: ids.get(b.id)!,
      parent: b.parent ? ids.get(b.parent) : undefined,
    };
    if (b.groupId) {
      if (!groups.has(b.groupId)) groups.set(b.groupId, uid());
      u.groupId = groups.get(b.groupId);
    }
    if (!u.parent && u.canvas)
      u.canvas = { ...u.canvas, x: x + u.canvas.x, y: y + u.canvas.y };
    return u;
  });
  const component = { id: uid(), name: clip.label + ' copy', blocks };
  const p: Placement = {
    id: uid(),
    component: component.id,
    scope: t.page,
    slot: anchor ? 'inside' : 'top',
    target: anchor ? clip.anchor : undefined,
  };
  const d = t.draft;
  const top = Math.max(
    0,
    ...(d.stacking ?? []).filter((r) => r.page === t.page).map((r) => r.rank),
  );
  // Pasting into an explicitly ordered stack puts the new copy above it.
  const added = top
    ? blocks
        .filter((b) => !b.parent)
        .map((b, i) => ({
          page: t.page,
          source: p.id + '/' + b.id,
          rank: top + 1 + i,
        }))
    : [];
  return {
    id: p.id,
    samePage: same,
    design: {
      ...d,
      ...(added.length ? { stacking: [...(d.stacking ?? []), ...added] } : {}),
      components: [...d.components, component],
      placements: [...d.placements, p],
    },
  };
}
export function removeSelection(
  items: { key: string; instance?: string }[],
  t: { draft: Design; page: string },
): Design {
  const d = t.draft,
    page = t.page;
  let rules = [...d.rules],
    components = [...d.components],
    placements = [...d.placements];
  for (const item of items) {
    if (!item.instance) {
      const i = rules.findIndex(
        (v) => v.target === item.key && v.scope === page,
      );
      if (i < 0) rules.push({ target: item.key, scope: page, hidden: true });
      else rules[i] = { ...rules[i], hidden: true };
      continue;
    }
    const p = placements.find((x) => x.id === item.instance);
    const c = components.find((x) => x.id === p?.component);
    if (!p || !c) continue;
    // A child that has moved out of a component must survive deletion of
    // its original parent. Keep its source definition for the renderer.
    const moved = new Set(
      d.mounts
        ?.filter((m) => m.page === page && m.source.startsWith(p.id + '/'))
        .map((m) => m.source.split('/')[1]),
    );
    const ids = new Set([item.key]);
    for (const b of c.blocks)
      if (b.parent && ids.has(b.parent) && !moved.has(b.id)) ids.add(b.id);
    const independent =
      !moved.size &&
      !d.mounts?.some(
        (m) => m.page === page && m.parent.startsWith(p.id + '/'),
      ) &&
      p.scope === page &&
      c.blocks.some((b) => b.canvas) &&
      !placements.some((v) => v.id !== p.id && v.component === c.id);
    if (independent) {
      const blocks = c.blocks.filter((b) => !ids.has(b.id));
      if (!blocks.length) {
        components = components.filter((v) => v !== c);
        placements = placements.filter((v) => v !== p);
        continue;
      }
      components = components.map((v) => (v === c ? { ...c, blocks } : v));
      const overrides = { ...p.overrides };
      ids.forEach((id) => delete overrides[id]);
      placements = placements.map((v) => (v === p ? { ...p, overrides } : v));
    } else {
      const existing =
        p.hiddenOn && Object.hasOwn(p.hiddenOn, page) ? p.hiddenOn[page] : [];
      const hidden = Array.from(new Set([...existing, ...ids]));
      if (
        p.scope === page &&
        !d.mounts?.some(
          (m) => m.page === page && m.parent.startsWith(p.id + '/'),
        ) &&
        c.blocks.every((b) => hidden.includes(b.id))
      )
        placements = placements.filter((v) => v !== p);
      else
        placements = placements.map((v) =>
          v === p ? { ...p, hiddenOn: { ...p.hiddenOn, [page]: hidden } } : v,
        );
    }
  }
  const kept = new Set(placements.map((p) => p.id));
  const mounts = d.mounts?.filter(
    (m) => !m.source.includes('/') || kept.has(m.source.split('/')[0]),
  );
  const stacking = d.stacking?.filter((r) => {
    if (!r.source.includes('/')) return true;
    const [instance, id] = r.source.split('/');
    const entry = placements.find((v) => v.id === instance);
    return (
      entry &&
      components
        .find((c) => c.id === entry.component)
        ?.blocks.some((b) => b.id === id)
    );
  });
  return {
    ...d,
    rules,
    placements,
    components,
    ...(mounts ? { mounts } : {}),
    ...(stacking ? { stacking } : {}),
  };
}
