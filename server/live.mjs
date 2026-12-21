// Live editor channel (Server-Sent Events): who is on which page, what each
// editor has selected, and a nudge when a saved revision changes. State is
// in memory; the process is a single self-hosted Node server.
import {
  DESIGN,
  readDesign,
  expandCanvasPatch,
  checkedTextFrame,
} from './shared.mjs';

const colors = [
  '#e5484d',
  '#f76b15',
  '#0090ff',
  '#30a46c',
  '#8e4ec6',
  '#d6409f',
  '#12a594',
  '#6e56cf',
];
const clientPattern = /^[a-zA-Z0-9-]{8,64}$/;
const maxClientsPerUser = 12;

function colorFor(userId) {
  let hash = 0;
  for (const char of userId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return colors[hash % colors.length];
}
function validSelection(selection) {
  return (
    selection === null ||
    (selection &&
      typeof selection === 'object' &&
      typeof selection.layerId === 'string' &&
      /^[a-zA-Z0-9_-]{1,160}$/.test(selection.layerId) &&
      typeof selection.selector === 'string' &&
      selection.selector.length <= 820 &&
      (selection.label === undefined ||
        (typeof selection.label === 'string' && selection.label.length <= 120)))
  );
}

// Only structured object references and finite geometry cross the live
// channel. Never accept selectors, styles, names or markup from a pointer.
function cleanMotion(value) {
  if (value === null) return null;
  const number = (v, limit = 1e7) => Number.isFinite(v) && Math.abs(v) <= limit;
  function anchor(v) {
    if (
      !v ||
      !['layer', 'template', 'block'].includes(v.kind) ||
      typeof v.key !== 'string' ||
      !v.key.length ||
      v.key.length > 640 ||
      (v.kind === 'block' &&
        (typeof v.owner !== 'string' || v.owner.length > 160))
    )
      throw Error();
    return {
      kind: v.kind,
      key: v.key,
      ...(v.kind === 'block' ? { owner: v.owner } : {}),
    };
  }
  if (
    !value ||
    !number(value.x, 2) ||
    !number(value.y) ||
    !Array.isArray(value.boxes) ||
    value.boxes.length > 200
  )
    throw Error();
  const point = { x: value.x, y: value.y, boxes: [] };
  if (value.anchor && number(value.u, 2) && number(value.v, 2))
    Object.assign(point, {
      anchor: anchor(value.anchor),
      u: value.u,
      v: value.v,
    });
  for (const row of value.boxes) {
    const box = {};
    for (const key of [
      'offsetX',
      'offsetY',
      'boxWidth',
      'boxHeight',
      'rotation',
    ]) {
      if (row[key] === undefined) continue;
      if (!number(row[key], 100000)) throw Error();
      box[key] = row[key];
    }
    point.boxes.push({ ...anchor(row), ...box });
  }
  return point;
}
export function createLiveHub() {
  const clients = new Map();
  // AI agents connected through an MCP link appear as peers while active.
  const agents = new Map();
  const agentTimeout = 90000;
  const peers = (project) =>
    [...clients.values(), ...agents.values()]
      .filter((client) => client.project === project)
      .map(({ id, userId, name, color, page, selection }) => ({
        id,
        userId,
        name,
        color,
        page,
        selection,
      }));
  function send(client, event, data) {
    client.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }
  function broadcast(project, event, data) {
    for (const client of clients.values())
      if (client.project === project) send(client, event, data);
  }
  const announce = (project) =>
    broadcast(project, 'presence', { peers: peers(project) });
  function prose(client, frame, selection) {
    client.prose = frame?.closed ? null : frame;
    for (const peer of clients.values()) {
      if (
        peer === client ||
        !peer.canvas ||
        peer.project !== client.project ||
        peer.page !== client.page
      )
        continue;
      send(
        peer,
        'prose',
        selection ? { id: client.id, selection } : { id: client.id, frame },
      );
    }
  }
  function replayText(client) {
    if (!client.canvas) return;
    for (const peer of clients.values()) {
      if (
        peer !== client &&
        peer.project === client.project &&
        peer.page === client.page &&
        peer.prose
      )
        send(client, 'prose', { id: peer.id, frame: peer.prose });
    }
  }
  function preview(client, patch) {
    client.patch = patch;
    for (const peer of clients.values()) {
      if (peer === client || !peer.canvas || peer.project !== client.project)
        continue;
      // Previews are replaceable. Bound the queue for a slow connection and
      // send just the latest state after the socket drains.
      if (peer.res.writableNeedDrain) {
        if (!peer.pending) {
          peer.pending = new Map();
          peer.res.once('drain', () => {
            if (clients.get(peer.id) !== peer) return;
            const frames = peer.pending;
            peer.pending = null;
            for (const [id, value] of frames)
              send(peer, 'canvas', { id, patch: value });
          });
        }
        peer.pending.set(client.id, patch);
      } else send(peer, 'canvas', { id: client.id, patch });
    }
  }
  function drop(client) {
    if (clients.get(client.id) !== client) return;
    if (client.prose) prose(client, null);
    if (client.patch) preview(client, null);
    clients.delete(client.id);
    clearInterval(client.ping);
    announce(client.project);
  }
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const agent of agents.values())
      if (now - agent.seen > agentTimeout) {
        agents.delete(agent.id);
        announce(agent.project);
      }
  }, 30000);
  sweep.unref?.();
  return {
    fonts() {
      for (const client of clients.values()) send(client, 'fonts', {});
    },
    agent(project, { id, name, page, layerId, label }) {
      agents.set(id, {
        id,
        userId: id,
        name,
        color: '#6e56cf',
        project,
        page,
        seen: Date.now(),
        selection: layerId
          ? {
              layerId,
              selector: `[data-layer-id="${layerId}"]`,
              label: label || '',
            }
          : null,
      });
      announce(project);
    },
    connect(req, res, { project, user, clientId, page, canvas = false }) {
      if (!clientPattern.test(clientId || '')) return false;
      const previous = clients.get(clientId);
      if (
        previous &&
        (previous.userId !== user.userId || previous.project !== project)
      )
        return false;
      const own = [...clients.values()].filter(
        (client) => client.userId === user.userId && client.id !== clientId,
      );
      if (own.length >= maxClientsPerUser) own[0].res.end();
      if (previous) {
        drop(previous);
        previous.res.end();
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store, no-transform',
        'X-Accel-Buffering': 'no',
        Connection: 'keep-alive',
      });
      res.write('retry: 3000\n\n');
      const client = {
        id: clientId,
        canvas,
        sequence: 0,
        res,
        project,
        userId: user.userId,
        name: user.displayName,
        color: colorFor(user.userId),
        page: /^[a-z0-9-]{1,100}$/.test(page || '') ? page : '',
        selection: null,
        // Comments keep Nginx (60 s) and Cloudflare (100 s) from idling the stream out.
        ping: setInterval(() => res.write(': ping\n\n'), 20000),
      };
      clients.set(clientId, client);
      send(client, 'hello', { clientId, color: client.color });
      if (canvas)
        for (const peer of clients.values()) {
          if (peer.project === project && peer.patch)
            send(client, 'canvas', { id: peer.id, patch: peer.patch });
        }
      announce(project);
      replayText(client);
      req.on('close', () => drop(client));
      res.on('close', () => drop(client));
      res.on('error', () => drop(client));
      return true;
    },
    prose(project, user, body, fail) {
      const client = clients.get(body.clientId);
      if (
        !client?.canvas ||
        client.project !== project ||
        client.userId !== user.userId
      )
        throw fail(404, 'Live connection not found.');
      if (!Number.isSafeInteger(body.sequence) || body.sequence < 1)
        throw fail(400, 'Invalid text sequence.');
      if (body.sequence <= (client.textSequence || 0)) return;
      if (body.selection) {
        if (!client.prose || client.page !== body.page)
          throw fail(409, 'Refresh the text session.');
        const { start, end, backwards } = body.selection;
        if (
          !Number.isSafeInteger(start) ||
          !Number.isSafeInteger(end) ||
          start < 0 ||
          end < start ||
          end > client.prose.length
        )
          throw fail(400, 'Invalid selection.');
        const selection = { start, end, backwards: !!backwards };
        client.textSequence = body.sequence;
        prose(client, { ...client.prose, ...selection }, selection);
        return;
      }
      if (client.page !== body.frame?.page)
        throw fail(409, 'The active page changed.');
      if(body.baseSequence!==undefined){
        const p=client.prose, f=body.frame;
        if(!p || body.baseSequence!==client.textSequence || p.target!==f.target ||
          p.seed!==f.seed || p.instance!==f.instance || p.heading!==!!f.heading)
          throw fail(409,'Send a complete text checkpoint.');
      }
      let frame;
      try {
        frame = checkedTextFrame(body.frame,body.baseSequence!==undefined ? client.prose : undefined);
      } catch {
        throw fail(400, 'Invalid collaborative text.');
      }
      client.textSequence = body.sequence;
      prose(client, frame);
    },
    motion(project, user, body, fail) {
      const client = clients.get(body.clientId);
      if (
        !client?.canvas ||
        client.project !== project ||
        client.userId !== user.userId
      )
        throw fail(404, 'Live connection not found.');
      if (
        !Number.isSafeInteger(body.sequence) ||
        body.sequence < 1 ||
        typeof body.page !== 'string' ||
        !/^[a-z0-9-]{1,100}$/.test(body.page)
      )
        throw fail(400, 'Invalid cursor update.');
      if (
        body.page !== client.page ||
        body.sequence <= (client.motionSequence || 0)
      )
        return;
      let point;
      try {
        point = cleanMotion(body.point);
      } catch {
        throw fail(400, 'Invalid cursor position.');
      }
      client.motionSequence = body.sequence;
      for (const peer of clients.values()) {
        if (
          !peer.canvas ||
          peer === client ||
          peer.project !== project ||
          peer.page !== body.page ||
          peer.res.writableNeedDrain
        )
          continue;
        send(peer, 'motion', { id: client.id, page: body.page, point });
      }
    },
    // Never write preview data to the project, draft store or revision log.
    canvas(project, user, body, fail) {
      const client = clients.get(body.clientId);
      if (
        !client?.canvas ||
        client.project !== project.id ||
        client.userId !== user.userId
      )
        throw fail(404, 'Live connection not found.');
      if (!Number.isSafeInteger(body.sequence) || body.sequence < 1)
        throw fail(400, 'Invalid preview sequence.');
      if (body.sequence <= client.sequence) return;
      client.sequence = body.sequence;
      const patch = body.patch;
      if (patch !== null) {
        const saved = project.select.get(DESIGN);
        if (patch?.version !== (saved?.version ?? 0))
          throw fail(409, 'The design changed. Refresh the preview.');
        try {
          expandCanvasPatch(readDesign(saved?.value), patch);
        } catch {
          throw fail(400, 'Invalid design preview.');
        }
      }
      if (patch || client.patch) preview(client, patch);
    },
    update(project, user, body) {
      const client = clients.get(body?.clientId);
      if (
        !client ||
        client.project !== project ||
        client.userId !== user.userId ||
        typeof body.page !== 'string' ||
        !/^[a-z0-9-]{1,100}$/.test(body.page) ||
        !validSelection(body.selection ?? null)
      )
        return false;
      if (client.page !== body.page) {
        if (client.prose) prose(client, null);
        client.page = body.page;
        replayText(client);
      }
      client.selection = body.selection
        ? {
            layerId: body.selection.layerId,
            selector: body.selection.selector,
            label: body.selection.label || '',
          }
        : null;
      announce(project);
      return true;
    },
    discussion(project) {
      broadcast(project, 'discussion', {});
    },
    changed(project, ids, by) {
      // Old patches are relative to the previous revision. Connected canvases
      // replace them when they receive the saved design, avoiding a flash.
      if (ids.includes(DESIGN))
        for (const client of clients.values())
          if (client.project === project) client.patch = null;
      broadcast(project, 'revision', {
        ids,
        by: clientPattern.test(by || '') ? by : '',
      });
    },
    accessChanged(project, stillAllowed) {
      for (const client of clients.values()) {
        if (client.project !== project || stillAllowed(client.name)) continue;
        drop(client);
        client.res.end();
      }
    },
    closeAll() {
      clearInterval(sweep);
      agents.clear();
      for (const client of clients.values()) {
        clearInterval(client.ping);
        client.res.end();
      }
      clients.clear();
    },
  };
}
