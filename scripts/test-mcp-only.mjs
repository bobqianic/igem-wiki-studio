import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdtemp } from 'node:fs/promises';
import { localEditor } from './preview-studio.mjs';

const dir = await mkdtemp(path.resolve('work/mcp-only-'));
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const request = (route, project, data) =>
  fetch(origin + '/api/' + route, {
    method: data ? 'POST' : 'GET',
    headers: {
      origin,
      'content-type': 'application/json',
      ...(project && { 'x-prion-project': project }),
    },
    body: data && JSON.stringify(data),
  });
try {
  const { id } = await (
    await request('projects', null, {
      action: 'create',
      templateId: 'regelerate',
      name: 'MCP only',
    })
  ).json();
  assert.ok(id);
  for (const route of [
    'ai/status',
    'ai/chats',
    'ai/page',
    'ai/apply',
    'ai/css',
  ]) {
    for (const body of [undefined, {}]) {
      const result = await request(route, id, body);
      assert.equal(result.status, 404, route);
    }
  }
  assert.equal((await request('mcp-links', id)).status, 200);
  const notes = await (await request('brief', id)).json();
  assert.deepEqual(notes.notes, []);
  for (const action of ['generate', 'copy']) {
    const response = await request('brief', id, {
      action,
      version: notes.version,
    });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /Unknown brief action/);
  }
  console.log(
    'PASS: legacy AI endpoints are unavailable and the MCP notebook stays accessible.',
  );
} finally {
  server.close();
  server.closeAllConnections();
}
