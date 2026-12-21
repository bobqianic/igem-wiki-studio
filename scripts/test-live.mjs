import { LAYOUT_WRITE_PROTOCOL } from '../selfhost-dist/server/shared.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { generateKeyPair, SignJWT } from 'jose';
import { createAppServer } from '../selfhost-dist/server/app.mjs';
const keys = await generateKeyPair('RS256');
const environment = {
  CF_ACCESS_TEAM_DOMAIN: 'https://example.cloudflareaccess.com',
  CF_ACCESS_AUD: 'live-test',
  CF_ACCESS_ORIGIN: 'https://editor.example.com',
};
const token = (email) =>
  new SignJWT({ email })
    .setProtectedHeader({ alg: 'RS256' })
    .setSubject(email)
    .setIssuer(environment.CF_ACCESS_TEAM_DOMAIN)
    .setAudience(environment.CF_ACCESS_AUD)
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(keys.privateKey);
const ada = await token('ada@example.com'),
  bo = await token('bo@example.com');
const server = await createAppServer({
  environment,
  dataDir: await mkdtemp(path.resolve('work/live-test-')),
  clientDir: path.resolve('selfhost-dist/client'),
  keyOverride: keys.publicKey,
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = 'http://127.0.0.1:' + server.address().port;
const request = (jwt, url, body, extra = {}) =>
  fetch(origin + url, {
    method: body ? 'POST' : 'GET',
    headers: {
      origin: environment.CF_ACCESS_ORIGIN,
      'cf-access-jwt-assertion': jwt,
      'Content-Type': 'application/json',
      ...extra,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
/** Minimal SSE reader: resolves the next event matching a predicate. */
async function stream(jwt, clientId, page) {
  const response = await request(
    jwt,
    `/api/live?clientId=${clientId}&page=${page}&canvas=1`,
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/event-stream/);
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let buffer = '';
  const queue = [];
  const waiting = [];
  (async () => {
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ done: true }));
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      let end;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const chunk = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const event = /^event: (.+)$/m.exec(chunk)?.[1];
        const data = /^data: (.+)$/m.exec(chunk)?.[1];
        if (!event) continue;
        queue.push({ event, data: JSON.parse(data) });
        waiting.splice(0).forEach((resolve) => resolve());
      }
    }
  })();
  return {
    reader,
    async next(test, label) {
      const deadline = Date.now() + 3000;
      for (;;) {
        const index = queue.findIndex(test);
        if (index >= 0) return queue.splice(index, 1)[0];
        if (Date.now() > deadline)
          throw Error('Timed out waiting for ' + label);
        await new Promise((resolve) => {
          waiting.push(resolve);
          setTimeout(resolve, 100);
        });
      }
    },
  };
}
try {
  assert.equal(
    (await fetch(origin + '/api/live?clientId=aaaaaaaa1')).status,
    401,
  );
  const created = await request(ada, '/api/projects', {
    action: 'create',
    name: 'Live',
    templateId: 'regelerate',
  });
  assert.equal(created.status, 201);
  const { id: projectId } = await created.json();
  assert.equal((await request(ada, '/api/live?clientId=bad')).status, 400);
  const a = await stream(ada, 'client-ada-1', 'home');
  await a.next((e) => e.event === 'hello', 'hello');
  const b = await stream(bo, 'client-bo-1', 'home');
  const seen = await a.next(
    (e) =>
      e.event === 'presence' &&
      e.data.peers.some((p) => p.id === 'client-bo-1' && p.page === 'home'),
    'Bo joining',
  );
  const boPeer = seen.data.peers.find((p) => p.id === 'client-bo-1');
  assert.match(boPeer.color, /^#[0-9a-f]{6}$/);
  // Selections are broadcast to everyone on the project.
  const selection = {
    layerId: 'intro',
    selector: '[data-layer-id="intro"] h2',
    label: 'Intro heading',
  };
  assert.equal(
    (
      await request(bo, '/api/live', {
        clientId: 'client-bo-1',
        page: 'home',
        selection,
      })
    ).status,
    200,
  );
  await a.next(
    (e) =>
      e.event === 'presence' &&
      e.data.peers.some(
        (p) =>
          p.id === 'client-bo-1' &&
          p.selection?.selector === selection.selector &&
          p.selection.label === 'Intro heading',
      ),
    'Bo selection',
  );
  // Another user cannot move someone else's selection, and bad selectors are refused.
  assert.equal(
    (
      await request(ada, '/api/live', {
        clientId: 'client-bo-1',
        page: 'home',
        selection: null,
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await request(bo, '/api/live', {
        clientId: 'client-bo-1',
        page: 'home',
        selection: { layerId: 'x y', selector: 'div' },
      })
    ).status,
    404,
  );
  const projectHeaders = { 'X-Prion-Project': projectId };
  const design = async () =>
    (
      await request(ada, '/api/template-design', undefined, projectHeaders)
    ).json();
  const before = await design();
  const patch = {
    version: before.version,
    theme: { ...before.design.theme, accent: '#116688' },
  };
  const frame = (user, sequence, value = patch, project = projectId) =>
    request(
      user,
      '/api/live',
      {
        action: 'canvas',
        clientId: 'client-bo-1',
        sequence,
        patch: value,
      },
      { 'X-Prion-Project': project },
    );
  const other = await (
    await request(ada, '/api/projects', {
      action: 'create',
      name: 'Other',
      templateId: 'blank',
    })
  ).json();
  const motion = (user, sequence, point, project = projectId, page = 'home') =>
    request(
      user,
      '/api/live',
      { action: 'motion', clientId: 'client-bo-1', sequence, page, point },
      { 'X-Prion-Project': project },
    );
  // Yjs v1 state update for client 2026 inserting "Live words" into text "t".
  // Use a wire fixture so the test also checks compatibility across releases.
  const textFrame = {
    page: 'home',
    target: 'hero',
    start: 0,
    end: 4,
    seed: 2026,
    update: 'AQHqDwAEAQF0CkxpdmUgd29yZHMA',
  };
  const prose = (user, sequence, frame, project = projectId, selection) =>
    request(
      user,
      '/api/live',
      {
        action: 'prose',
        clientId: 'client-bo-1',
        page: 'home',
        sequence,
        frame,
        selection,
      },
      { 'X-Prion-Project': project },
    );
  assert.equal((await prose(ada, 1, textFrame)).status, 404);
  assert.equal((await prose(bo, 1, textFrame, other.id)).status, 404);
  assert.equal(
    (await prose(bo, 1, { ...textFrame, page: 'other' })).status,
    409,
  );
  for (const patch of [
    { update: 'invalid' },
    { end: 200 },
    { start: -1 },
    { seed: 0 },
    { target: 42 },
  ]) {
    assert.equal((await prose(bo, 1, { ...textFrame, ...patch })).status, 400);
  }
  assert.equal(
    (await prose(bo, 2, { ...textFrame, name: 'Impersonator', html: '<b>' }))
      .status,
    200,
  );
  const isText = (e) => e.event === 'prose';
  const received = await a.next(isText, 'Prose frame');
  assert.equal(received.data.frame.update, textFrame.update);
  assert.equal(received.data.id, 'client-bo-1');
  assert.equal(received.data.frame.name, undefined);
  assert.equal(received.data.frame.html, undefined);
  await prose(bo, 1, textFrame);
  assert.equal(
    (await prose(bo, 3, null, projectId, { start: 1, end: 55 })).status,
    400,
  );
  assert.equal(
    (await prose(bo, 4, null, projectId, { start: 2, end: 5 })).status,
    200,
  );
  assert.equal((await a.next(isText, 'Caret only')).data.selection.start, 2);
  const visitor = await stream(ada, 'client-ada-live', 'home');
  assert.equal(
    (await visitor.next(isText, 'Existing selection')).data.frame.end,
    5,
  );
  await visitor.reader.cancel();
  assert.equal(
    (await prose(bo, 5, { ...textFrame, closed: true })).status,
    200,
  );
  assert.ok((await a.next(isText, 'End editing')).data.frame.closed);
  assert.deepEqual(await design(), before);
  console.log(
    'Passed text presence, selection bounds, replay, ownership, sequence and project isolation.',
  );
  const cursor = {
    x: 0.25,
    y: 66,
    boxes: [{ kind: 'layer', key: 'hero', rotation: 30, offsetX: 20 }],
  };
  assert.equal((await motion(ada, 1, cursor)).status, 404);
  assert.equal((await motion(bo, 1, cursor, other.id)).status, 404);
  assert.equal((await motion(bo, 1, { ...cursor, x: 'oops' })).status, 400);
  assert.equal(
    (
      await motion(bo, 1, {
        ...cursor,
        boxes: [{ ...cursor.boxes[0], rotation: '12deg' }],
      })
    ).status,
    400,
  );
  await motion(bo, 1, cursor, projectId, 'about');
  assert.equal(
    (
      await motion(bo, 3, {
        ...cursor,
        name: 'Another user',
        boxes: [{ ...cursor.boxes[0], css: 'display:none' }],
      })
    ).status,
    200,
  );
  const pointer = (e) => e.event === 'motion';
  assert.deepEqual((await a.next(pointer, 'Live transform')).data, {
    id: 'client-bo-1',
    page: 'home',
    point: cursor,
  });
  await motion(bo, 2, cursor);
  await motion(bo, 4, null);
  assert.equal((await a.next(pointer, 'Pointer leaves')).data.point, null);
  assert.deepEqual(await design(), before);
  assert.equal((await frame(ada, 1)).status, 404);
  assert.equal((await frame(bo, 1, patch, other.id)).status, 404);
  assert.equal(
    (await frame(bo, 1, { ...patch, version: before.version + 1 })).status,
    409,
  );
  assert.equal((await frame(bo, 2, { ...patch, rules: [-1] })).status, 400);
  assert.equal(
    (await frame(bo, 3, { ...patch, theme: { accent: 'bad' } })).status,
    400,
  );
  assert.equal((await frame(bo, 5)).status, 200);
  const liveEdit = (e) => e.event === 'canvas' && e.data.id === 'client-bo-1';
  assert.deepEqual(
    (await a.next(liveEdit, 'Shared preview')).data.patch,
    patch,
  );
  assert.deepEqual(await design(), before);
  assert.equal((await frame(bo, 4, null)).status, 200);
  const late = await stream(ada, 'client-ada-2', 'home');
  assert.deepEqual(
    (await late.next(liveEdit, 'Replay current preview')).data.patch,
    patch,
  );
  assert.equal((await frame(bo, 6, null)).status, 200);
  assert.equal((await a.next(liveEdit, 'Withdraw preview')).data.patch, null);
  await late.reader.cancel();
  assert.equal((await frame(bo, 7)).status, 200);
  await a.next(liveEdit, 'Preview until closing');
  console.log(
    'Passed transient preview ownership, project boundaries, stale and invalid patches, ordering, late join and withdrawal.',
  );
  // A public pin is explicitly elected by its author. Discussion pushes
  // contain no private text, and replies don't change either notebook.
  const brief = (user, body) =>
    request(user, '/api/brief', body, { 'X-Prion-Project': projectId });
  const note = {
    id: 'pin',
    body: 'Heading',
    page: 'home',
    done: false,
    revision: 0,
    element: 'main:0.1',
    block: '',
    instance: '',
    tag: 'h1',
    label: 'Heading',
    excerpt: 'private draft',
    section: 'draft',
    style: 'color:red',
    point: [0.5, 0.5],
    viewport: [1280, 768],
    box: [0, 0, 300, 120],
  };
  const write = (version, notes) =>
    brief(ada, { action: 'save', version, notes });
  const team = () => brief(bo, { action: 'threads' }).then((r) => r.json());
  assert.equal((await write(0, [note])).status, 200);
  assert.deepEqual((await team()).threads, []);
  const shared = { ...note, team: true };
  assert.equal((await write(1, [shared])).status, 200);
  assert.deepEqual(
    (await b.next((e) => e.event === 'discussion', 'published pin')).data,
    {},
  );
  const [pin] = (await team()).threads;
  assert.equal(pin.mine, false);
  assert.equal(pin.note.excerpt, '');
  assert.equal(pin.note.style, '');
  assert.equal((await write(1, [])).status, 409);
  assert.equal((await team()).threads.length, 1);
  const reply = (user, body) =>
    brief(user, {
      action: 'reply',
      thread: pin.id,
      body,
      author: 'Forged name',
    });
  assert.equal((await reply(bo, '   ')).status, 400);
  const sent = await Promise.all([reply(bo, 'One'), reply(ada, 'Two')]);
  assert.ok(sent.every((r) => r.status === 200));
  const messages = async () =>
    (await (await brief(ada, { action: 'replies', thread: pin.id })).json())
      .replies;
  const items = await messages();
  assert.equal(items.length, 2);
  const theirs = items.find((r) => !r.mine);
  assert.equal(theirs.body, 'One');
  assert.notEqual(theirs.author, 'Forged name');
  const erase = { action: 'remove-reply', thread: pin.id, id: theirs.id };
  assert.equal((await brief(ada, erase)).status, 403);
  assert.equal((await brief(bo, erase)).status, 200);
  assert.equal((await write(2, [{ ...shared, done: true }])).status, 200);
  assert.equal((await messages()).length, 1);
  assert.deepEqual(
    (await (await brief(bo, { action: 'read' })).json()).notes,
    [],
  );
  assert.equal((await write(3, [note])).status, 200);
  assert.deepEqual((await team()).threads, []);
  assert.equal((await reply(bo, 'Late reply')).status, 404);
  console.log(
    'Passed private legacy notes, team feed events, simultaneous replies, ownership and withdrawal.',
  );
  // Saves announce a revision to every editor, tagged with the saving tab.
  const rows = (
    await (await request(ada, '/api/content', undefined, projectHeaders)).json()
  ).rows;
  const layout = rows.find((row) => row.id.startsWith('layout:'));
  assert.ok(layout, 'a layout row exists');
  const saved = await request(
    ada,
    '/api/content',
    { id: layout.id, value: layout.value, version: layout.version },
    {
      'X-Prion-Project': projectId,
      'X-Prion-Client': 'client-ada-1',
      'X-Prion-Layout-Protocol': LAYOUT_WRITE_PROTOCOL,
    },
  );
  assert.equal(saved.status, 200);
  const revision = await b.next((e) => e.event === 'revision', 'revision');
  assert.deepEqual(revision.data, { ids: [layout.id], by: 'client-ada-1' });
  // Leaving removes the editor from everyone's presence.
  await b.reader.cancel();
  assert.equal((await a.next(liveEdit, 'Peer closed')).data.patch, null);
  await a.next(
    (e) =>
      e.event === 'presence' &&
      !e.data.peers.some((p) => p.id === 'client-bo-1'),
    'Bo leaving',
  );
} finally {
  await new Promise((resolve) => server.close(resolve));
}
console.log(
  'PASS: live channel auth, presence, selection broadcast and ownership, revision push, disconnect cleanup and shutdown.',
);
