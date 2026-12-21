import { sameSnapshot } from './property-merge';
import {
  validateDesign,
  matchesScope,
  type Design,
  type Placement,
  type Tile,
} from './template-design';

export type Side = 0 | 1;
type Ordered = { id: string };
type Schedule = (list: Ordered[], from: Ordered[], id: string) => void;
export type VersionChange = {
  id: string;
  label: string;
  scope: string;
  // Native element, placement or placement/block identifiers, never array indices.
  targets: string[];
  values: [unknown, unknown];
  apply: (draft: Design, side: Side, schedule: Schedule) => void;
};

const ids = <T>(a: T[], b: T[]) => [...new Set([...a, ...b])];
const keyed = <T extends { id: string }>(list: T[]) =>
  new Map(list.map((x) => [x.id, x]));
const nameOf = (b?: Tile) =>
  b?.text?.trim().slice(0, 64) || b?.alt || b?.kind || 'Block';

// Restore relative to surviving neighbours. Inserting an item at the start
// should not make every following element look like an edit.
function put<T extends { id: string }>(list: T[], source: T[], id: string) {
  const item = source.find((x) => x.id === id);
  const index = list.findIndex((x) => x.id === id);
  if (item && index >= 0) {
    list[index] = structuredClone(item);
    return;
  }
  if (index >= 0) list.splice(index, 1);
  if (!item) return;
  const at = source.indexOf(item);
  const positions = new Map(list.map((x, i) => [x.id, i]));
  let place = list.length;
  for (let i = at + 1; i < source.length; i++) {
    const next = positions.get(source[i].id);
    if (next !== undefined) {
      place = next;
      break;
    }
  }
  for (let i = at - 1; i >= 0; i--) {
    const prev = positions.get(source[i].id);
    if (prev !== undefined) {
      place = prev + 1;
      break;
    }
  }
  list.splice(place, 0, structuredClone(item));
}
function order<T extends { id: string }>(a: T[], b: T[]) {
  const left = keyed(a),
    right = keyed(b);
  return [
    a.filter((x) => right.has(x.id)),
    b.filter((x) => left.has(x.id)),
  ].map((list) => new Map(list.map((x, i) => [x.id, i + 1])));
}

type ObjectSettings = {
  settings?: Omit<Design['rules'][number], 'scope' | 'target'>;
  position?: Omit<NonNullable<Design['mounts']>[number], 'page' | 'source'>;
  stacking?: { rank: number; relative?: boolean };
};
function objects(d: Design) {
  const rows = new Map<
    string,
    { scope: string; target: string; value: ObjectSettings }
  >();
  function get(scope: string, target: string) {
    const key = JSON.stringify([scope, target]);
    if (!rows.has(key)) rows.set(key, { scope, target, value: {} });
    return rows.get(key)!.value;
  }
  for (const { scope, target, ...props } of d.rules)
    get(scope, target).settings = props;
  for (const { page, source, ...props } of d.mounts ?? [])
    get(page, source).position = props;
  for (const { page, source, ...props } of d.stacking ?? [])
    get(page, source).stacking = props;
  return rows;
}
function changeRow<T>(rows: T[], match: (item: T) => boolean, replacement?: T) {
  const index = rows.findIndex(match);
  if (replacement)
    rows.splice(
      index < 0 ? rows.length : index,
      index < 0 ? 0 : 1,
      structuredClone(replacement),
    );
  else if (index >= 0) rows.splice(index, 1);
  return rows;
}
function applyObject(
  d: Design,
  scope: string,
  target: string,
  value?: ObjectSettings,
) {
  const row = { page: scope, source: target };
  const matches = (x: typeof row) => x.page === scope && x.source === target;
  changeRow(
    d.rules,
    (r) => r.scope === scope && r.target === target,
    value?.settings && { ...value.settings, scope, target },
  );
  if (value?.position || d.mounts)
    d.mounts = changeRow(
      d.mounts ?? [],
      matches,
      value?.position && { ...value.position, ...row },
    );
  if (value?.stacking || d.stacking)
    d.stacking = changeRow(
      d.stacking ?? [],
      matches,
      value?.stacking && { ...value.stacking, ...row },
    );
}

function ensureComponent(d: Design, src: Design, id: string) {
  if (!d.components.some((c) => c.id === id))
    put(d.components, src.components, id);
  return d.components.find((c) => c.id === id)!;
}
function ensurePlacement(d: Design, src: Design, p: Placement) {
  ensureComponent(d, src, p.component);
  if (!d.placements.some((x) => x.id === p.id))
    put(d.placements, src.placements, p.id);
  return d.placements.find((x) => x.id === p.id)!;
}
function ensureBlock(d: Design, src: Design, component: string, id: string) {
  const blocks = ensureComponent(d, src, component).blocks;
  if (blocks.some((x) => x.id === id)) return;
  const saved = src.components.find((c) => c.id === component)!.blocks;
  const block = saved.find((b) => b.id === id);
  if (block?.parent) ensureBlock(d, src, component, block.parent);
  put(blocks, saved, id);
}
function placementInfo({ overrides, hiddenOn, id, ...info }: Placement) {
  return info;
}

export function designChanges(left: Design, right: Design): VersionChange[] {
  const changes: VersionChange[] = [];
  const designs = [left, right] as const;
  function add(
    id: string,
    label: string,
    scope: string,
    targets: string[],
    values: [unknown, unknown],
    apply: VersionChange['apply'],
  ) {
    if (!sameSnapshot(...values))
      changes.push({ id, label, scope, targets, values, apply });
  }
  const [a, b] = designs.map(objects);
  for (const key of ids([...a.keys()], [...b.keys()])) {
    const { scope, target } = (a.get(key) ?? b.get(key))!;
    const values = [a.get(key)?.value, b.get(key)?.value] as [
      ObjectSettings | undefined,
      ObjectSettings | undefined,
    ];
    add('element:' + key, '', scope, [target], values, (d, i) =>
      applyObject(d, scope, target, values[i]),
    );
  }
  for (const key of ids(
    Object.keys(left.theme),
    Object.keys(right.theme),
  ) as (keyof Design['theme'])[]) {
    const values: [unknown, unknown] = [left.theme[key], right.theme[key]];
    add('theme:' + key, key, '*', [], values, (d, i) => {
      if (values[i] === undefined) delete d.theme[key];
      else Object.assign(d.theme, { [key]: structuredClone(values[i]) });
    });
  }
  const [ca, cb] = designs.map((d) => keyed(d.components));
  const [pa, pb] = designs.map((d) => keyed(d.placements));
  const places = ids([...pa.keys()], [...pb.keys()]);
  for (const id of ids([...ca.keys()], [...cb.keys()])) {
    const x = ca.get(id),
      y = cb.get(id);
    const links = places.filter(
      (p) => pa.get(p)?.component === id || pb.get(p)?.component === id,
    );
    const component = (x ?? y)!;
    if (!x || !y) {
      add(
        'component:' + id,
        component.name,
        ':library',
        links,
        [x, y],
        (d, i) => {
          put(d.components, designs[i].components, id);
        },
      );
      continue;
    }
    add(
      'name:' + id,
      component.name,
      ':library',
      links,
      [x.name, y.name],
      (d, i) => {
        ensureComponent(d, designs[i], id).name = i ? y.name : x.name;
      },
    );
    const blocks = [keyed(x.blocks), keyed(y.blocks)];
    const positions = order(x.blocks, y.blocks);
    for (const bid of ids([...blocks[0].keys()], [...blocks[1].keys()])) {
      const one = blocks[0].get(bid),
        two = blocks[1].get(bid);
      const moved = positions[0].get(bid) !== positions[1].get(bid);
      const values = ([one, two] as const).map((block, i) =>
        moved ? { ...block, sequence: positions[i].get(bid) } : block,
      );
      add(
        'block:' + id + '/' + bid,
        component.name + ' / ' + nameOf(one ?? two),
        ':shared',
        links.map((p) => p + '/' + bid),
        [values[0], values[1]],
        (d, i, schedule) => {
          const src = designs[i],
            saved = i ? y : x;
          const tile = i ? two : one;
          if (tile?.parent) ensureBlock(d, src, id, tile.parent);
          const dest = ensureComponent(d, src, id);
          put(dest.blocks, saved.blocks, bid);
          if (tile && (moved || !one || !two))
            schedule(dest.blocks, saved.blocks, bid);
        },
      );
    }
  }
  const positions = order(left.placements, right.placements);
  for (const id of places) {
    const x = pa.get(id),
      y = pb.get(id),
      p = (x ?? y)!;
    const label =
      ca.get(p.component)?.name ?? cb.get(p.component)?.name ?? 'Component';
    const full = !x || !y || x.component !== y.component;
    const moved = positions[0].get(id) !== positions[1].get(id);
    const info = (v: Placement | undefined, i: Side) =>
      full
        ? v
        : {
            ...placementInfo(v!),
            ...(moved ? { sequence: positions[i].get(id) } : {}),
          };
    add(
      'placement:' + id,
      label,
      p.scope,
      [id],
      [info(x, 0), info(y, 1)],
      (d, i, schedule) => {
        const src = designs[i],
          saved = i ? y : x;
        if (saved) ensureComponent(d, src, saved.component);
        const prior = d.placements.find((v) => v.id === id);
        put(d.placements, src.placements, id);
        if (saved && (moved || full))
          schedule(d.placements, src.placements, id);
        if (!full && prior && prior.component === saved?.component) {
          const next = d.placements.find((v) => v.id === id)!;
          if (prior.overrides) next.overrides = prior.overrides;
          else delete next.overrides;
          if (prior.hiddenOn) next.hiddenOn = prior.hiddenOn;
          else delete next.hiddenOn;
        }
      },
    );
    if (full) continue;
    for (const bid of ids(
      Object.keys(x.overrides ?? {}),
      Object.keys(y.overrides ?? {}),
    )) {
      const tile =
        ca.get(p.component)?.blocks.find((b) => b.id === bid) ??
        cb.get(p.component)?.blocks.find((b) => b.id === bid);
      add(
        'override:' + id + '/' + bid,
        label + ' / ' + nameOf(tile),
        p.scope,
        [id + '/' + bid],
        [x.overrides?.[bid], y.overrides?.[bid]],
        (d, i) => {
          const src = designs[i],
            saved = i ? y : x;
          const value = saved.overrides?.[bid];
          const dest = ensurePlacement(d, src, saved);
          if (value) {
            ensureBlock(d, src, saved.component, bid);
            dest.overrides = {
              ...dest.overrides,
              [bid]: structuredClone(value),
            };
          } else if (dest.overrides) {
            delete dest.overrides[bid];
            if (!Object.keys(dest.overrides).length) delete dest.overrides;
          }
        },
      );
    }
    for (const page of ids(
      Object.keys(x.hiddenOn ?? {}),
      Object.keys(y.hiddenOn ?? {}),
    )) {
      const old = x.hiddenOn?.[page] ?? [],
        next = y.hiddenOn?.[page] ?? [];
      for (const bid of ids(old, next)) {
        add(
          'hidden:' + page + '/' + id + '/' + bid,
          label + ' / Visibility',
          page,
          [id + '/' + bid],
          [!old.includes(bid), !next.includes(bid)],
          (d, i) => {
            const dest = ensurePlacement(d, designs[i], i ? y : x);
            const hidden = new Set(dest.hiddenOn?.[page] ?? []);
            if ((i ? next : old).includes(bid)) hidden.add(bid);
            else hidden.delete(bid);
            if (hidden.size)
              dest.hiddenOn = { ...dest.hiddenOn, [page]: [...hidden] };
            else if (dest.hiddenOn) {
              delete dest.hiddenOn[page];
              if (!Object.keys(dest.hiddenOn).length) delete dest.hiddenOn;
            }
          },
        );
      }
    }
  }
  return changes;
}

export function restoreElements(
  current: Design,
  changes: VersionChange[],
  choices: ReadonlyMap<string, Side>,
) {
  const result = structuredClone(current);
  // Reinsert selected siblings in source order, after all copies and
  // overrides are in place. Never move the other siblings relative to each other.
  const moves = new Map<Ordered[], { list: Ordered[]; ids: Set<string> }>();
  const schedule: Schedule = (list, from, id) => {
    if (!moves.has(from)) moves.set(from, { list, ids: new Set() });
    moves.get(from)!.ids.add(id);
  };
  for (const change of changes) {
    const side = choices.get(change.id);
    if (side !== undefined) change.apply(result, side, schedule);
  }
  for (const [from, { list, ids }] of moves) {
    const applied = keyed(list);
    const ordered = from
      .map((x) => applied.get(x.id))
      .filter((item): item is Ordered => !!item);
    for (let i = list.length - 1; i >= 0; i--)
      if (ids.has(list[i].id)) list.splice(i, 1);
    for (const item of ordered)
      if (ids.has(item.id)) put(list, ordered, item.id);
  }
  // Never silently delete dependent copies or leave a dangling canvas parent.
  const components = keyed(result.components);
  const placements = keyed(result.placements);
  for (const p of result.placements) {
    const c = components.get(p.component);
    if (!c)
      throw Error(
        'This component still has copies. Include the linked copies or keep the component.',
      );
    if (
      Object.keys(p.overrides ?? {}).some(
        (id) => !c.blocks.some((b) => b.id === id),
      )
    )
      throw Error(
        'A copy still uses this block. Include its overrides in the restore.',
      );
  }
  for (const row of [...(result.mounts ?? []), ...(result.stacking ?? [])]) {
    for (const key of [row.source, 'parent' in row ? row.parent : '']) {
      if (!key.includes('/')) continue;
      const [instance, bid] = key.split('/');
      const p = placements.get(instance);
      if (
        !p ||
        !matchesScope(p.scope, row.page) ||
        !components.get(p.component)?.blocks.some((b) => b.id === bid)
      )
        throw Error(
          'Include the linked position, layer order and component together.',
        );
    }
  }
  return validateDesign(result);
}
