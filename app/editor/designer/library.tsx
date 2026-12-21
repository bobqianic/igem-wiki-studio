import { ToolPicker } from '../pickers';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Plus,
  Trash2,
  ChevronLeft,
  Box,
  Link2,
} from 'lucide-react';
import {
  blockKinds,
  type Component,
  type Tile,
  type Placement,
  type Part,
  type Design,
  matchesScope,
} from '../../document/template-design';
import { Group, Select, Looks, ContentFields, change, uid } from './controls';
import { ObjectLinkEditor, type LinkData } from '../object-link';
import { canContain, type OutlineItem } from '../../document/template-tree';
import { Graphic, Animation } from './effects';
import { starter } from '../../document/artwork';
import { useState } from 'react';
export type Pick = { component: string; block?: string; instance?: string };
export type Edit = (next: Design) => void;
const blue = '#234ac6';
const names = [
  'Feature card',
  'Announcement',
  'Two columns',
  'Text',
  'SVG graphic',
  'JavaScript',
];
export function preset(i: number): Component {
  const id = uid(),
    root = uid();
  const blocks: Tile[] = [
    {
      id: root,
      kind: i === 2 ? 'columns' : 'stack',
      style: {
        padding: 32,
        background: i === 1 ? '#173e36' : '#eef3ff',
        radius: 12,
        gap: 14,
      },
    },
  ];
  function add(kind: Tile['kind'], text: string, parent = root) {
    const id = uid();
    blocks.push({
      id,
      kind,
      text,
      parent,
      style: { color: i === 1 ? '#ffffff' : '#162842' },
      ...(kind === 'button'
        ? { href: '/', style: { background: blue, color: '#ffffff' } }
        : {}),
    });
    return id;
  }
  if (i === 0) {
    add('heading', 'Your new headline');
    add('text', 'Describe your project in a sentence.');
    add('button', 'Explore the project');
  }
  if (i === 1) {
    add('text', 'An update from the team');
    add('button', 'Learn more');
  }
  if (i === 2)
    for (const label of ['First idea', 'Second idea']) {
      const p = add('stack', '');
      add('heading', label, p);
      add('text', 'Add a short description.', p);
    }
  if (i === 3)
    blocks[0] = {
      id: root,
      kind: 'text',
      text: 'Write something here.',
      style: { padding: 20 },
    };
  if (i >= 4) {
    const kind = i === 4 ? 'svg' : 'widget';
    blocks[0] = { id: root, kind, artwork: starter(kind) };
  }
  return { id, name: names[i], blocks };
}
function moved<T>(rows: T[], i: number, delta: number) {
  const a = rows.slice();
  a.splice(i + delta, 0, ...a.splice(i, 1));
  return a;
}
function subtree(c: Component, id: string) {
  const kids = new Set([id]);
  for (const b of c.blocks) if (b.parent && kids.has(b.parent)) kids.add(b.id);
  return kids;
}
export function Library({
  linkData,
  design: d,
  edit,
  pick,
  setPick,
  scope,
  scopeOptions,
  items,
  page,
}: {
  design: Design;
  linkData: LinkData;
  edit: Edit;
  pick: Pick;
  setPick: (p: Pick) => void;
  scope: string;
  scopeOptions: [string, string][];
  items: OutlineItem[];
  page: string;
}) {
  const [kind, setKind] = useState<Tile['kind']>('text');
  const [confirm, setConfirm] = useState('');
  const c = d.components.find((x) => x.id === pick.component),
    b = c?.blocks.find((x) => x.id === pick.block);
  const instance = d.placements.find(
    (p) => p.id === pick.instance && p.component === c?.id,
  );
  const add = (c: Component) => {
    const p: Placement = { id: uid(), component: c.id, scope, slot: 'start' };
    edit({
      ...d,
      components: [...d.components, c],
      placements: [...d.placements, p],
    });
    setPick({ component: c.id, block: c.blocks[0]?.id });
  };
  if (!c)
    return (
      <>
        <div className="ds-intro">
          <strong>Reusable components</strong>
          <p>
            Choose a starting point. A linked copy appears below the header in
            your selected scope.
          </p>
        </div>
        <div className="ds-presets">
          {names.map((name, i) => (
            <button key={name} onClick={() => add(preset(i))}>
              <span aria-hidden="true" className={'ds-sample ds-sample-' + i}>
                <i />
                <i />
                <i />
              </span>
              <Plus size={13} />
              {name}
            </button>
          ))}
        </div>
        <Group label={'My components · ' + d.components.length}>
          {!d.components.length && (
            <p>Components you create here stay linked across pages.</p>
          )}
          {d.components.map((it) => (
            <button
              className="ds-row"
              key={it.id}
              onClick={() => setPick({ component: it.id })}
            >
              <Box size={15} />
              <span>{it.name}</span>
              <small>
                {d.placements.filter((p) => p.component === it.id).length}{' '}
                linked
              </small>
            </button>
          ))}
        </Group>
      </>
    );
  const list = d.placements.filter((p) => p.component === c.id);
  const update = (patch: Partial<Component>) =>
    edit({
      ...d,
      components: d.components.map((x) =>
        x.id === c.id ? change(x, patch) : x,
      ),
    });
  const position = (p: Placement, patch: Partial<Placement>) =>
    edit({
      ...d,
      placements: d.placements.map((x) =>
        x.id === p.id ? change(p, patch) : x,
      ),
    });
  const block = (id: string, patch: Partial<Tile>) =>
    update({
      blocks: c.blocks.map((x) => (x.id === id ? change(x, patch) : x)),
    });
  const addInstance = () => {
    const p: Placement = { id: uid(), component: c.id, scope, slot: 'start' };
    edit({ ...d, placements: [...d.placements, p] });
    setPick({ component: c.id, instance: p.id, block: b?.id });
  };
  const custom = instance && b ? instance.overrides?.[b.id] : undefined;
  const nativeLink = (b?.kind === 'button' || (b?.kind === 'image' && b.canvas && b.href !== undefined))
    && (custom?.objectLink ?? b?.objectLink) === undefined;
  const destination = nativeLink ? custom?.href ?? b?.href : custom?.objectLink ?? b?.objectLink;
  const setPart = (patch: Part) => {
    if (!b) return;
    if (instance)
      position(instance, {
        overrides: {
          ...instance.overrides,
          [b.id]: change(custom || {}, patch),
        },
      });
    else block(b.id, patch);
  };
  const siblings = c.blocks.filter((x) => x.parent === b?.parent);
  const move = (delta: number) => {
    if (!b) return;
    const next = siblings[siblings.indexOf(b) + delta];
    if (!next) return;
    const ids = subtree(c, b.id),
      other = subtree(c, next.id);
    const group = c.blocks.filter((x) => ids.has(x.id)),
      rest = c.blocks.filter((x) => !ids.has(x.id));
    const ix = rest.findIndex((x) => x.id === next.id);
    rest.splice(ix + (delta > 0 ? other.size : 0), 0, ...group);
    update({ blocks: rest });
  };
  const insert = () => {
    const id = uid(),
      parent = b && ['stack', 'columns'].includes(b.kind) ? b.id : b?.parent;
    const next: Tile = {
      id,
      kind,
      parent,
      ...(['heading', 'button', 'text', 'quote'].includes(kind)
        ? { text: 'New ' + kind }
        : {}),
      ...(kind === 'button' ? { href: '/' } : {}),
      ...(['svg', 'widget'].includes(kind) ? { artwork: starter(kind) } : {}),
    };
    const rows = [...c.blocks];
    const ix = parent
      ? rows.findIndex((x) => x.id === parent) + subtree(c, parent).size
      : rows.length;
    rows.splice(ix, 0, next);
    update({ blocks: rows });
    setPick({ component: c.id, block: id });
  };
  return (
    <>
      <button className="ds-back" onClick={() => setPick({ component: '' })}>
        <ChevronLeft size={14} />
        All components
      </button>
      {b && (
        <>
          <ContentFields
            part={{...b,...custom}}
            update={setPart}
            text={
              ['text', 'heading', 'button', 'quote'].includes(b.kind)
                ? b.text || ''
                : undefined
            }
            src={b.kind === 'image' ? b.src || '' : undefined}
            alt={b.alt}
          />

          <Group label="Link" open={!!destination}>
            <ObjectLinkEditor
              key={b.id + (instance?.id || '')}
              data={linkData}
              page={page}
              value={destination}
              onChange={href => setPart(nativeLink ? { href } : { objectLink: href })}
            />
          </Group>
          <Graphic
            key={b.id}
            kind={b.kind}
            src={b.src}
            part={instance ? custom || {} : b}
            base={instance ? b : undefined}
            update={setPart}
          />
          <Looks
            textFirst={['text', 'heading', 'button', 'quote'].includes(b.kind)}
            style={instance ? custom?.style || {} : b.style || {}}
            onChange={(style) => setPart({ style })}
          />
        </>
      )}
      <div className="ds-inline">
        <button onClick={addInstance}>
          <Plus size={14} />
          Place copy
        </button>
        <button
          onClick={() =>
            add({
              ...structuredClone(c),
              id: uid(),
              name: c.name.slice(0, 78) + ' copy',
            })
          }
        >
          <Copy size={14} />
          Duplicate
        </button>
      </div>

      <Group label={'Placements · ' + list.length} open={!!instance}>
        {list.map((p, i) => {
          const anchored = ['before', 'after', 'inside'].includes(p.slot);
          const allowed = items.filter(
            (it) =>
              !it.locked &&
              (p.slot !== 'inside' || !it.depth || canContain(it.tag)),
          );
          const ix = d.placements.indexOf(p);
          return (
            <div
              key={p.id}
              className="ds-placement"
              data-active={instance?.id === p.id}
            >
              <div className="ds-inline">
                <strong>Copy {i + 1}</strong>
                <button
                  title="Move copy up"
                  disabled={ix === 0}
                  onClick={() =>
                    edit({ ...d, placements: moved(d.placements, ix, -1) })
                  }
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  title="Move copy down"
                  disabled={ix === d.placements.length - 1}
                  onClick={() =>
                    edit({ ...d, placements: moved(d.placements, ix, 1) })
                  }
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  title="Remove copy"
                  onClick={() => {
                    edit({
                      ...d,
                      placements: d.placements.filter((v) => v.id !== p.id),
                    });
                    setPick({ component: c.id });
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <Select
                label="Show on"
                value={p.scope}
                items={scopeOptions}
                onChange={(scope) => position(p, { scope })}
              />
              <Select
                label="Position"
                value={p.slot}
                items={[
                  ['top', 'Above header'],
                  ['start', 'Below header'],
                  ['end', 'Above footer'],
                  ['bottom', 'Below footer'],
                  ['before', 'Before element'],
                  ['after', 'After element'],
                  ['inside', 'Inside element'],
                ]}
                onChange={(slot) =>
                  position(p, {
                    slot: slot as Placement['slot'],
                    target: ['before', 'after', 'inside'].includes(slot)
                      ? items.find((x) => !x.depth && !x.locked)?.key
                      : undefined,
                  })
                }
              />
              {anchored && (
                <Select
                  label="Element"
                  value={p.target || ''}
                  items={[
                    ['', 'Choose element'],
                    ...allowed.map((it): [string, string] => [
                      it.key,
                      it.tag + ' · ' + it.label,
                    ]),
                  ]}
                  onChange={(target) => position(p, { target })}
                />
              )}
              {!matchesScope(p.scope, page) && (
                <p>This copy appears on another page.</p>
              )}
              <button
                className="ds-row"
                onClick={() =>
                  setPick({
                    ...pick,
                    instance: instance?.id === p.id ? undefined : p.id,
                  })
                }
              >
                <Link2 size={14} />
                {instance?.id === p.id
                  ? 'Return to linked design'
                  : 'Customize just this copy'}
              </button>
            </div>
          );
        })}
      </Group>
      <Group
        label={instance ? 'This copy only' : 'Linked design'}
        open={!b || !['svg', 'widget'].includes(b.kind)}
      >
        <p>
          {instance
            ? 'Changes here override the shared block.'
            : 'Updates all linked copies unless a property has its own override.'}
        </p>
        {c.blocks.map((x) => {
          let depth = 0,
            p = x.parent;
          while (p && depth < 8) {
            depth++;
            p = c.blocks.find((v) => v.id === p)?.parent;
          }
          return (
            <button
              key={x.id}
              style={{ paddingLeft: 9 + depth * 11 }}
              className="ds-row"
              aria-pressed={b?.id === x.id}
              onClick={() => setPick({ ...pick, block: x.id })}
            >
              <Box size={13} />
              <span>{x.text || x.alt || x.kind}</span>
              <small>{x.kind}</small>
            </button>
          );
        })}
        {!instance && (
          <div className="ds-inline">
            <ToolPicker
              name="Block type"
              value={kind}
              onChange={(next) => setKind(next as Tile['kind'])}
              options={blockKinds.map((value) => ({
                value,
                label: value.charAt(0).toUpperCase() + value.slice(1),
              }))}
            />
            <button onClick={insert}>
              <Plus size={14} />
              Add block
            </button>
          </div>
        )}
        {b && !instance && (
          <div className="ds-inline">
            <button
              title="Move block up"
              disabled={siblings[0] === b}
              onClick={() => move(-1)}
            >
              <ArrowUp size={14} />
            </button>
            <button
              title="Move block down"
              disabled={siblings.at(-1) === b}
              onClick={() => move(1)}
            >
              <ArrowDown size={14} />
            </button>
            <button
              onClick={() => {
                const ids = subtree(c, b.id);
                const placements = d.placements.map((p) =>
                  p.component !== c.id || !p.overrides
                    ? p
                    : {
                        ...p,
                        overrides: Object.fromEntries(
                          Object.entries(p.overrides).filter(
                            ([id]) => !ids.has(id),
                          ),
                        ),
                      },
                );
                edit({
                  ...d,
                  placements,
                  components: d.components.map((x) =>
                    x.id !== c.id
                      ? x
                      : {
                          ...c,
                          blocks: c.blocks.filter((x) => !ids.has(x.id)),
                        },
                  ),
                });
                setPick({ component: c.id });
              }}
            >
              <Trash2 size={14} />
              Remove block
            </button>
          </div>
        )}
        {instance && b && custom && (
          <button
            onClick={() =>
              position(instance, {
                overrides: Object.fromEntries(
                  Object.entries(instance.overrides || {}).filter(
                    ([id]) => id !== b.id,
                  ),
                ),
              })
            }
          >
            Reset override
          </button>
        )}
      </Group>
      <Group label="Advanced settings" key={b?.id || c.id} open={false}>
        {b && (
          <Animation
            part={instance ? custom || {} : b}
            base={instance ? b : undefined}
            update={setPart}
          />
        )}
        <label className="ds-field">
          Component name
          <input
            value={c.name}
            maxLength={90}
            onChange={(e) => update({ name: e.target.value })}
          />
        </label>
        {b && !instance && (
          <Select
            label="Parent"
            value={b.parent || ''}
            items={[
              ['', 'Top level'],
              ...c.blocks
                .filter(
                  (o) =>
                    ['stack', 'columns'].includes(o.kind) &&
                    !subtree(c, b.id).has(o.id),
                )
                .map((x): [string, string] => [
                  x.id,
                  x.kind + ' ' + (c.blocks.indexOf(x) + 1),
                ]),
            ]}
            onChange={(v) => {
              const ids = subtree(c, b.id),
                rows = c.blocks.filter((x) => !ids.has(x.id)),
                group = c.blocks
                  .filter((x) => ids.has(x.id))
                  .map((x) =>
                    x.id === b.id ? change(x, { parent: v || undefined }) : x,
                  );
              const i = v
                ? rows.findIndex((x) => x.id === v) +
                  subtree({ ...c, blocks: rows }, v).size
                : rows.length;
              rows.splice(i, 0, ...group);
              update({ blocks: rows });
            }}
          />
        )}
        <button
          className="ds-danger"
          onClick={() => {
            if (confirm !== c.id) {
              setConfirm(c.id);
              return;
            }
            edit({
              ...d,
              components: d.components.filter((x) => x.id !== c.id),
              placements: d.placements.filter((x) => x.component !== c.id),
            });
            setPick({ component: '' });
          }}
        >
          <Trash2 size={14} />
          {confirm === c.id
            ? 'Confirm removal of all copies'
            : 'Remove component'}
        </button>
      </Group>
    </>
  );
}
