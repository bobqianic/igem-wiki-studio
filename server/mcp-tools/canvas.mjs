import { randomUUID } from 'node:crypto';
import {
  readDesign,
  linkAllowed,
  pageRules,
  nearestGuide,
  placeCopy,
  removeSelection,
  matchesScope,
  validateDesign,
  emptyDesign,
} from '../shared.mjs';
import { tool, str, choice, version, bool, object } from './editing.mjs';
const num = { type: 'number' };
const targets = {
  type: 'array',
  items: str,
  minItems: 1,
  maxItems: 100,
  uniqueItems: true,
};
const boxes = {
  type: 'array',
  items: object({ source: str, x: num, y: num, w: num, h: num }, [
    'source',
    'x',
    'y',
    'w',
    'h',
  ]),
  maxItems: 100,
};
const actions = [
  'group',
  'link_group',
  'ungroup',
  'left',
  'right',
  'center',
  'top',
  'bottom',
  'middle',
  'distribute_x',
  'distribute_y',
  'move',
  'resize',
  'rotate',
  'flip_x',
  'flip_y',
  'front',
  'back',
  'forward',
  'backward',
  'reparent',
  'detach',
  'delete',
  'duplicate',
];
const validBoxes = (list) =>
  Array.isArray(list) &&
  list.length <= 100 &&
  list.every(
    (o) =>
      o &&
      typeof o.source === 'string' &&
      [o.x, o.y, o.w, o.h].every(Number.isFinite) &&
      o.w > 0 &&
      o.h > 0,
  );
const idOf = (instance, key) => (instance ? instance + '/' + key : key);

export function canvasTools({ byHash, projects, fail }) {
  const cache = new Map();
  const prune = () => {
    for (const [id, x] of cache) if (Date.now() >= x.expires) cache.delete(id);
  };
  const timer = setInterval(prune, 60000);
  timer.unref();
  function hold(link, props) {
    prune();
    if (cache.size >= 64)
      throw fail(429, 'Too many canvas captures. Retry in a few minutes.');
    const id = randomUUID();
    cache.set(id, {
      ...props,
      owner: link.id,
      draftId: link.draftId,
      draftRevision: link.draftRevision,
      project: link.project_id,
      hash: link.token_hash,
      access: link.access_version,
      expires: Math.min(link.expires_at, Date.now() + 10 * 60 * 1000),
    });
    return id;
  }
  function retrieve(id, link, transfer = false, recording = false) {
    prune();
    const entry = cache.get(id);
    if (
      !entry ||
      (!transfer && entry.owner !== link.id) ||
      (!recording &&
        entry.draftId !== link.draftId &&
        (!transfer || entry.draftId)) ||
      (!recording &&
        entry.draftId &&
        entry.draftRevision !== link.draftRevision) ||
      byHash.get(entry.hash, Date.now())?.access_version !== entry.access ||
      !projects.has(entry.project)
    )
      throw fail(409, 'Selection expired or unavailable. Copy again.');
    return entry;
  }
  function request(link, id, slug, data) {
    if (!id) return;
    const entry = retrieve(id, link);
    if (entry.page !== slug || entry.ready)
      throw fail(409, 'Request a fresh capture.');
    entry.files = new Map();
    for (const row of Object.values(data))
      for (const [url, key] of row.value.matchAll(
        /\/mcp\/media\/([a-f0-9-]{36}\.\w+)\?ticket=[a-f0-9-]+/g,
      ))
        entry.files.set(url, '/api/media/' + key);
    return entry.targets;
  }
  function record(link, id, body) {
    const entry = retrieve(id, link, false, true);
    if (entry.ready || !entry.files)
      throw fail(409, 'Request a fresh capture.');
    if (body.error) {
      entry.error = String(body.error).slice(0, 300);
      entry.ready = true;
      return;
    }
    if (
      !validBoxes(body.boxes) ||
      !entry.targets.every((i) => body.boxes.some((o) => o.source === i))
    )
      throw fail(400, 'Invalid capture.');
    entry.boxes = body.boxes;
    if (validBoxes(body.peers)) entry.peers = body.peers;
    if (body.clip) {
      let json = JSON.stringify(body.clip);
      if (json.length > 524288) throw fail(413, 'Select a smaller object.');
      json = json.replace(
        /\/mcp\/media\/[a-f0-9-]{36}\.\w+\?ticket=[a-f0-9-]+/g,
        (u) => entry.files.get(u) || u,
      );
      const clip = JSON.parse(json);
      if (
        !Number.isFinite(clip.x) ||
        !Number.isFinite(clip.y) ||
        typeof clip.label !== 'string' ||
        !clip.blocks?.length
      )
        throw fail(400, 'Invalid clipboard.');
      validateDesign({
        ...emptyDesign(),
        components: [{ id: 'test', name: 'Copy', blocks: clip.blocks }],
      });
      entry.clip = clip;
    }
    entry.warning = String(body.warning || '').slice(0, 300);
    entry.ready = true;
    delete entry.files;
  }
  function attach(tools, link, page, readLayout, project) {
    const state = (slug, expected) => {
      const {
        design: current,
        tree,
        version,
      } = tools.get_template_structure.run({ page: slug });
      const design =
        expected !== undefined && expected !== version
          ? readDesign(project.designRevision(expected))
          : current;
      const rules = pageRules(design, slug),
        items = new Map();
      for (const n of tree)
        items.set(n.key, { ...n, part: rules.get(n.key) || {} });
      for (const place of design.placements.filter((x) =>
        matchesScope(x.scope, slug),
      )) {
        const c = design.components.find((x) => x.id === place.component);
        for (const b of c?.blocks || []) {
          if (place.hiddenOn?.[slug]?.includes(b.id)) continue;
          items.set(idOf(place.id, b.id), {
            key: b.id,
            instance: place.id,
            part: { ...b, ...place.overrides?.[b.id] },
            tag: b.kind,
          });
        }
      }
      return { design, items, version };
    };
    function select(items, ids, expand = true) {
      if (
        !Array.isArray(ids) ||
        !ids.length ||
        ids.length > 100 ||
        ids.some((id) => !items.has(id))
      )
        throw fail(
          400,
          'Choose 1–100 keys from get_template_structure. For component blocks use placementId/blockId.',
        );
      const selected = new Set(ids);
      if (expand) {
        const groups = new Set(
          ids.map((id) => items.get(id).part.groupId).filter(Boolean),
        );
        for (const [id, it] of items)
          if (groups.has(it.part.groupId)) selected.add(id);
      }
      if (
        selected.size > 100 ||
        [...selected].some((id) => items.get(id).locked)
      )
        throw fail(409, 'Unlock the selection or choose a smaller group.');
      return [...selected];
    }
    function save(a, d) {
      const { rules, placements, components, mounts, stacking } = d;
      const result = tools.update_template.run({
        page: a.page,
        version: a.version,
        previewOnly: a.previewOnly,
        rules,
        placements,
        components,
        ...(mounts ? { mounts } : {}),
        ...(stacking ? { stacking } : {}),
      });
      if (a.previewOnly || link.mode === 'template') return result;
      return { ok: true, version: result.version };
    }
    const base = { page: str, version, previewOnly: bool };
    const where = { x: num, y: num, parent: str };
    tools.copy_objects = tool(
      'Capture elements and groups with computed appearance, media, SVG and animations. Open the returned previewURL once in a browser. Then call get_canvas_selection. For a direct copy without a browser use arrange_objects duplicate with stored dimensions or supplied boxes.',
      { page: str, targets },
      ['page', 'targets'],
      (a) => {
        const slug = page(a.page),
          s = state(slug),
          ids = select(s.items, a.targets);
        const selection = hold(link, {
          page: slug,
          targets: ids,
          version: s.version,
          layout: readLayout(project, slug).version,
        });
        return {
          selection,
          version: s.version,
          previewURL:
            tools.get_preview_url.run({ page: slug }).url +
            '&capture=' +
            selection,
        };
      },
    );
    tools.get_canvas_selection = tool(
      'Read measured canvas boxes. Treat the selection ID as private. Paste within ten minutes using a whole-project editing link on the same server.',
      { selection: str },
      ['selection'],
      (a) => {
        const item = retrieve(a.selection, link);
        return {
          ready: !!item.ready,
          canPaste: !!item.clip,
          version: item.version,
          boxes: item.boxes,
          error: item.error,
          warning: item.warning,
          expires: item.expires,
        };
      },
      true,
    );
    function paste(a, item) {
      const slug = page(a.page);
      if (!item.clip)
        throw fail(
          409,
          item.error ||
            item.warning ||
            'Open the capture preview before pasting.',
        );
      if (!Number.isInteger(a.version))
        throw fail(400, 'Supply the destination design version.');
      const s = state(slug, a.version),
        same =
          slug === item.page &&
          link.project_id === item.project &&
          link.draftId === item.draftId;
      const clip = { ...item.clip, anchor: a.parent };
      const copied = placeCopy(
        clip,
        { page: slug, draft: s.design },
        a.x ?? clip.x + (same ? 20 : 0),
        a.y ?? clip.y + (same ? 20 : 0),
        same,
        !!a.parent,
      );
      return { ...save(a, copied.design), instance: copied.id };
    }
    tools.paste_objects = tool(
      'Paste a captured selection as an independent editable copy. Use a link for the destination. Defaults to original canvas position or +20 px on the same page.',
      { ...base, ...where, selection: str },
      ['page', 'version', 'selection'],
      (a) => paste(a, retrieve(a.selection, link, true)),
    );
    tools.arrange_objects = tool(
      'Manipulate objects or groups by key. Align or evenly distribute using measured selection from copy_objects, explicit boxes, or saved absolute positions. Resize with width/height, move by dx/dy. Set snap=true to align a move to nearby edges and centers in a capture or additional peer boxes. Reparent with parent and x/y relative to its inner edge. Duplicate accepts a captured selection or stored blocks.',
      {
        ...base,
        ...where,
        targets,
        selection: str,
        boxes,
        operation: choice(...actions),
        href: { type: 'string', description: 'For link_group, pass one member in targets and a page path, section href or URL. Empty string removes the group link.' },
        expandGroups: bool,
        snap: bool,
        dx: num,
        dy: num,
        width: num,
        height: num,
        degrees: num,
      },
      ['page', 'version', 'operation'],
      (a) => {
        const slug = page(a.page),
          op = a.operation;
        if (!actions.includes(op) || !Number.isInteger(a.version))
          throw fail(400, 'Choose an operation and current design version.');
        const cap = a.selection ? retrieve(a.selection, link) : null;
        if (
          cap &&
          (!cap.ready ||
            cap.error ||
            cap.page !== slug ||
            cap.version !== a.version ||
            cap.layout !== readLayout(project, slug).version)
        )
          throw fail(409, cap.error || 'Capture not ready or out of date.');
        const { design: d, items } = state(slug, a.version);
        const ids = select(
          items,
          a.targets ?? cap?.targets,
          a.expandGroups !== false,
        );
        const patch = (id, change) => {
          const entry = items.get(id);
          if (entry.instance) {
            const p = d.placements.find((x) => x.id === entry.instance);
            (p.overrides ??= {})[entry.key] = {
              ...p.overrides[entry.key],
              ...change,
            };
          } else {
            let r = d.rules.find((x) => x.target === id && x.scope === slug);
            if (!r) {
              r = { target: id, scope: slug };
              d.rules.push(r);
            }
            Object.assign(r, change);
          }
        };
        if (op === 'delete')
          return save(
            a,
            removeSelection(
              ids.map((id) => items.get(id)),
              { draft: d, page: slug },
            ),
          );
        if (op === 'link_group') {
          const group = items.get(ids[0]).part.groupId;
          if (!group || a.expandGroups === false || ids.some((id) => items.get(id).part.groupId !== group))
            throw fail(400, 'Select a single group by a member key.');
          if (a.href !== '' && !linkAllowed(a.href, project.destinations()))
            throw fail(400, 'Choose a valid page, section or URL.');
          for (const id of ids) patch(id, { groupLink: a.href });
          return save(a, d);
        }
        if (op === 'group' || op === 'ungroup') {
          if (op === 'group' && ids.length < 2)
            throw fail(400, 'Select two or more objects.');
          const groupId = op === 'group' ? randomUUID() : null;
          for (const id of ids) patch(id, { groupId, groupRotation: 0, groupLink: '' });
          return { ...save(a, d), groupId };
        }
        if (['front', 'back', 'forward', 'backward'].includes(op)) {
          const ranks = new Map(
            d.stacking
              ?.filter((r) => r.page === slug)
              .map((r) => [r.source, r.rank]),
          );
          const parentKeys = new Set(ids.map((id) => items.get(id).parent));
          const sequence = [...items.keys()]
            .filter(
              (k) =>
                parentKeys.has(items.get(k).parent) &&
                !['header', 'footer'].includes(items.get(k).region) &&
                !items.get(k).locked &&
                !items.get(k).headerPart &&
                !items.get(k).footerPart,
            )
            .sort((x, y) => (ranks.get(x) ?? 0) - (ranks.get(y) ?? 0));
          if (!ids.every((k) => sequence.includes(k)))
            throw fail(400, 'Choose movable canvas objects.');
          const up = op === 'front' || op === 'forward';
          if (up) sequence.reverse();
          if (op === 'front' || op === 'back')
            sequence.sort(
              (x, y) => Number(ids.includes(y)) - Number(ids.includes(x)),
            );
          else
            for (let i = 1; i < sequence.length; i++)
              if (ids.includes(sequence[i]) && !ids.includes(sequence[i - 1]))
                [sequence[i], sequence[i - 1]] = [sequence[i - 1], sequence[i]];
          if (up) sequence.reverse();
          d.stacking = [
            ...(d.stacking || []).filter(
              (r) => r.page !== slug || !sequence.includes(r.source),
            ),
            ...sequence.map((source, i) => ({
              source,
              page: slug,
              rank: i + 1,
              relative: true,
            })),
          ];
          return save(a, d);
        }
        if (op === 'duplicate' && cap?.clip) return paste(a, cap);
        const measured = a.boxes ?? cap?.boxes ?? [];
        if (!validBoxes(measured))
          throw fail(400, 'Provide valid boxes with positive w and h.');
        const geometry = ids.map((id) => {
          const info = items.get(id),
            p = info.part,
            m = d.mounts?.find((x) => x.source === id && x.page === slug);
          const explicit = measured.find((x) => x.source === id);
          const rect = explicit ?? {
            x: (m?.x ?? p.canvas?.x ?? 0) + (p.offsetX ?? 0),
            y: (m?.y ?? p.canvas?.y ?? 0) + (p.offsetY ?? 0),
            w: p.boxWidth ?? m?.w ?? p.canvas?.w,
            h: p.boxHeight ?? m?.h ?? p.canvas?.h,
          };
          if (
            (op !== 'move' || a.snap) &&
            !(
              ids.length === 1 && ['rotate', 'flip_x', 'flip_y'].includes(op)
            ) &&
            (!rect.w || !rect.h)
          )
            throw fail(
              400,
              'This object uses responsive sizing. Supply boxes or use copy_objects to measure before arranging.',
            );
          return { id, p, ...rect, w: rect.w || 1, h: rect.h || 1 };
        });
        const x = Math.min(...geometry.map((o) => o.x)),
          y = Math.min(...geometry.map((o) => o.y)),
          w = Math.max(...geometry.map((o) => o.x + o.w)) - x,
          h = Math.max(...geometry.map((o) => o.y + o.h)) - y;

        let moveX = a.dx ?? 0,
          moveY = a.dy ?? 0;
        if (op === 'move' && a.snap) {
          const peers = [...measured, ...(cap?.peers || [])]
            .filter((o) => !ids.includes(o.source))
            .map((o) => ({ x: o.x, y: o.y, width: o.w, height: o.h }));
          if (!peers.length)
            throw fail(
              400,
              'Snap requires a measured selection or extra peer boxes.',
            );
          const box = { x, y, width: w, height: h };
          moveX = nearestGuide(box, peers, true, moveX).delta;
          moveY = nearestGuide(box, peers, false, moveY).delta;
        }
        if (op === 'duplicate') {
          const blocks = geometry.map((o) => {
            const n = items.get(o.id),
              p = o.p;
            const kind =
              p.kind ||
              (n.tag === 'button' || n.tag === 'a' && n.text !== undefined
                ? 'button'
                : p.artwork || n.artwork
                ? 'widget'
                : n.src !== undefined
                  ? 'image'
                  : n.text !== undefined
                    ? 'text'
                    : '');
            if (!kind || ['stack', 'columns'].includes(kind))
              throw fail(
                400,
                'Use copy_objects for containers and complex artwork.',
              );
            const b = {
              kind,
              id: randomUUID(),
              canvas: { ...p.canvas, x: o.x - x, y: o.y - y, w: o.w, h: o.h },
            };
            for (const field of [
              'text',
              'src',
              'artwork',
              'href',
              'alt',
              'imageCrop',
              'imageAspect',
              'motion',
              'groupId',
              'objectLink',
              'groupLink',
              'rotation',
              'flipX',
              'flipY',
              'style',
              'textRuns',
            ])
              if (p[field] !== undefined || n[field] !== undefined)
                b[field] = p[field] ?? n[field];
            return b;
          });
          return paste(a, {
            clip: { x, y, blocks, label: 'Canvas' },
            page: slug,
            project: project.id,
          });
        }
        if (['reparent', 'detach'].includes(op)) {
          if (op === 'reparent' && !a.parent)
            throw fail(400, 'Supply a destination parent.');
          d.mounts = (d.mounts || []).filter(
            (m) => m.page !== slug || !ids.includes(m.source),
          );
          geometry.forEach((o, i) => {
            const old = items.get(o.id).mount;
            const style = cap?.clip?.blocks?.filter((b) => !b.parent)[i]?.canvas
              ?.styles;
            d.mounts.push({
              ...old,
              ...(style ? { styles: style } : {}),
              page: slug,
              source: o.id,
              parent: op === 'detach' ? '' : a.parent,
              x: (a.x ?? x) + o.x - x - (o.p.offsetX || 0),
              y: (a.y ?? y) + o.y - y - (o.p.offsetY || 0),
              w: o.p.boxWidth ?? o.w,
              h: o.p.boxHeight ?? o.h,
            });
          });
          return save(a, d);
        }
        let cursor = 0,
          gap = 0;
        const horizontal = op === 'distribute_x';
        if (op.startsWith('distribute')) {
          if (geometry.length < 3)
            throw fail(400, 'Select at least three objects to distribute.');
          geometry.sort((l, r) => (horizontal ? l.x - r.x : l.y - r.y));
          cursor = horizontal ? x : y;
          gap =
            ((horizontal ? w : h) -
              geometry.reduce((sum, o) => sum + (horizontal ? o.w : o.h), 0)) /
            (geometry.length - 1);
        }
        if (
          (op === 'resize' && !(a.width > 0 || a.height > 0)) ||
          (op === 'rotate' && !Number.isFinite(a.degrees))
        )
          throw fail(
            400,
            'Supply a positive dimension or a rotation in degrees.',
          );
        for (const o of geometry) {
          let dx = 0,
            dy = 0;
          const change = {};
          switch (op) {
            case 'left':
              dx = x - o.x;
              break;
            case 'right':
              dx = x + w - o.x - o.w;
              break;
            case 'center':
              dx = x + (w - o.w) / 2 - o.x;
              break;
            case 'top':
              dy = y - o.y;
              break;
            case 'bottom':
              dy = y + h - o.y - o.h;
              break;
            case 'middle':
              dy = y + (h - o.h) / 2 - o.y;
              break;
            case 'move':
              dx = moveX;
              dy = moveY;
              break;
            case 'distribute_x':
              dx = cursor - o.x;
              cursor += o.w + gap;
              break;
            case 'distribute_y':
              dy = cursor - o.y;
              cursor += o.h + gap;
              break;
            case 'resize': {
              const sx = a.width ? a.width / w : a.height / h,
                sy = a.height ? a.height / h : a.width / w;
              change.boxWidth = Math.max(1, Math.round(o.w * sx));
              change.boxHeight = Math.max(1, Math.round(o.h * sy));
              dx = (o.x - x) * (sx - 1);
              dy = (o.y - y) * (sy - 1);
              break;
            }
            case 'rotate': {
              const angle = (a.degrees * Math.PI) / 180,
                cx = o.x + o.w / 2 - x - w / 2,
                cy = o.y + o.h / 2 - y - h / 2;
              dx = (Math.cos(angle) - 1) * cx - Math.sin(angle) * cy;
              dy = Math.sin(angle) * cx + (Math.cos(angle) - 1) * cy;
              change.rotation = ((o.p.rotation || 0) + a.degrees) % 360;
              if (ids.length > 1)
                change.groupRotation =
                  ((o.p.groupRotation || 0) + a.degrees) % 360;
              break;
            }
            case 'flip_x':
              change.flipX = !o.p.flipX;
              dx = 2 * x + w - 2 * o.x - o.w;
              break;
            case 'flip_y':
              change.flipY = !o.p.flipY;
              dy = 2 * y + h - 2 * o.y - o.h;
              break;
          }
          if (dx) change.offsetX = Math.round((o.p.offsetX || 0) + dx);
          if (dy) change.offsetY = Math.round((o.p.offsetY || 0) + dy);
          patch(o.id, change);
        }
        return save(a, d);
      },
    );
  }
  return {
    attach,
    record,
    request,
    close() {
      clearInterval(timer);
      cache.clear();
    },
  };
}
