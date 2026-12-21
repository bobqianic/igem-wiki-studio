import assert from 'node:assert/strict';
import { localEditor } from './preview-studio.mjs';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { readdir } from 'node:fs/promises';
const dir = await mkdtemp(path.resolve('work/website-test-'));
let server = await localEditor(0, dir);
let origin = 'http://127.0.0.1:' + server.address().port;
let project;
const api = async (route, body, pr = project) => {
  const r = await fetch(origin + '/api/' + route, {
    method: body ? 'POST' : 'GET',
    headers: {
      origin,
      'content-type': 'application/json',
      'x-prion-layout-protocol': '2',
      ...(pr ? { 'x-prion-project': pr } : {}),
    },
    body: body && JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) throw Error(r.status + ' ' + data.error);
  return data;
};
async function connection(name, mode = 'template') {
  const { link, url } = await api('mcp-links', { name, days: 1, mode });
  return client(link, url);
}
async function client(link, url) {
  let id = 0;
  async function rpc(method, params) {
    const response = await fetch(
      url.replace('http://127.0.0.1:0/', origin + '/'),
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
      },
    );
    const { result, error } = await response.json();
    if (error) throw Error(response.status + ' ' + (error.message || error));
    return result;
  }
  const tools = (await rpc('tools/list', {})).tools.map((t) => t.name);
  const call = async (name, args = {}) => {
    const result = await rpc('tools/call', { name, arguments: args });
    if (result.isError) throw Error(result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  const review = () =>
    api('mcp-links', { action: 'review-website', id: link.id });
  const decide = (d, action = 'approve-website') =>
    api('mcp-links', {
      action,
      id: link.id,
      draft: d.id,
      revision: d.revision,
      token: d.token,
    });
  return { link, call, review, decide, tools };
}
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXs8AAAAASUVORK5CYII=';
const close = () =>
  new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
async function restart(expire = false) {
  await close();
  if (expire) {
    const db = new DatabaseSync(path.join(dir, 'wiki.sqlite'));
    db.prepare('UPDATE mcp_links SET expires_at=? WHERE project_id=?').run(
      Date.now() - 1,
      project,
    );
    db.close();
  }
  server = await localEditor(0, dir);
  origin = 'http://127.0.0.1:' + server.address().port;
}
const links = async () => (await api('mcp-links')).links;
async function renew(a, action = 'reconnect-proposal') {
  const { url } = await api('mcp-links', { action, id: a.link.id });
  return client(a.link, url);
}
try {
  project = (
    await api('projects', {
      action: 'create',
      name: 'Studio persistence',
      templateId: 'regelerate',
    })
  ).id;
  const original = (await api('export')).values;
  const forever = await api('mcp-links', {
    name: 'Permanent reader',
    mode: 'readonly',
    days: 'never',
  });
  assert.equal(forever.link.expiresAt, null);
  const observer = await client(forever.link, forever.url);
  const a = await connection('Builder'),
    b = await connection('Designer'),
    c = await connection('Template');
  const draft = await a.call('create_project', { name: 'Field notes' });
  await a.call('create_page', {
    slug: 'photos',
    title: 'Photos',
    menuGroup: 'Field',
  });
  const up = await a.call('upload_media', {
    page: 'photos',
    name: 'sample.png',
    base64: png,
  });
  await a.call('add_section', {
    page: 'photos',
    kind: 'html',
    html: '<p>Ocean</p><img src="' + up.url + '">',
    javascript: 'document.body.dataset.test="yes"',
  });
  const bytes = Buffer.from(png, 'base64');
  const { uploadId } = await a.call('start_media_upload', {
    page: 'home',
    name: 'later.png',
    size: bytes.length,
  });
  await a.call('upload_media_chunk', {
    page: 'home',
    uploadId,
    offset: 0,
    base64: bytes.subarray(0, 30).toString('base64'),
  });
  const design = await b.call('get_template_structure');
  await b.call('update_theme', {
    version: design.version,
    theme: { accent: '#228855' },
  });
  await c.call('create_template', { name: 'Reusable', from: 'blank' });
  await c.call('update_theme', {
    version: (await c.call('get_template_structure')).version,
    theme: { accent: '#114422' },
  });
  const prior = await a.review();
  const now = Date.now;
  try {
    Date.now = () => now() + 75 * 60 * 1000;
    assert.equal((await a.call('get_website_draft')).id, draft.id);
    assert.equal(
      (await b.call('get_template_structure')).design.theme.accent,
      '#228855',
    );
  } finally {
    Date.now = now;
  }
  await api('mcp-links', {
    action: 'change-access',
    id: a.link.id,
    accessVersion: 0,
    mode: 'readonly',
  });
  await restart();
  const clock = Date.now;
  try {
    Date.now = () => clock() + 5 * 365 * 86400000;
    assert.equal(
      (await observer.call('get_site_overview')).accessMode,
      'readonly',
    );
    assert.equal(
      (await links()).find((l) => l.id === forever.link.id).expiresAt,
      null,
    );
  } finally {
    Date.now = clock;
  }
  await api('mcp-links', { action: 'revoke', id: forever.link.id });
  await assert.rejects(observer.call('get_site_overview'), /401/);
  const paused = (await links()).find((l) => l.id === a.link.id);
  assert.equal(paused.mode, 'readonly');
  assert.equal(paused.pausedProposal, true);
  await assert.rejects(a.call('get_website_draft'), /Unknown tool/);
  await api('mcp-links', {
    action: 'change-access',
    id: a.link.id,
    accessVersion: paused.accessVersion,
    mode: 'template',
  });
  await assert.rejects(a.decide(prior), /409/);
  const preview = await b.call('get_preview_url', { page: 'home' });
  assert.ok(new URL(preview.url).searchParams.has('draft'));
  const restored = await a.call('get_website_draft');
  assert.equal(restored.revision, prior.revision);
  assert.deepEqual(restored.pages.sort(), ['home', 'photos']);
  assert.equal(
    restored.files.find((f) => f.uploadId === uploadId).nextOffset,
    30,
  );
  assert.equal(restored.files.find((f) => f.complete).url, up.url);
  assert.equal((await b.call('get_website_draft')).designProposal, true);
  assert.equal(
    (await c.call('get_template_structure')).design.theme.accent,
    '#114422',
  );
  await assert.rejects(
    c.call('get_media_upload', { page: 'home', uploadId }),
    /not found/i,
  );
  assert.equal((await fetch(origin + up.url)).status, 404);
  const oldDesign = await api('mcp-links', {
    action: 'template-draft',
    id: b.link.id,
  });
  assert.equal(oldDesign.design.theme.accent, '#228855');
  const pending = await api('template-design', {
    action: 'preview',
    ...oldDesign,
  });
  await b.call('update_theme', {
    version: design.version,
    theme: { accent: '#225566' },
  });
  await assert.rejects(
    api('template-design', {
      action: 'apply',
      version: design.version,
      token: pending.token,
    }),
    /proposal changed/,
  );
  console.log(
    'Passed elapsed time, persisted pages, media isolation, partial upload, template and design restart and stale review.',
  );
  await restart(true);
  await assert.rejects(a.call('get_website_draft'), /401 .*expired/);
  assert.equal((await links()).filter((l) => l.disconnected).length, 3);
  const review = await a.review();
  const ticket = review.data['layout:photos'].value.match(
    /\/mcp\/media\/[a-f0-9-]+\.png\?ticket=[0-9a-f-]+/,
  )[0];
  assert.equal((await fetch(origin + ticket)).status, 200);
  const other = (
    await api('projects', {
      action: 'create',
      name: 'Other',
      templateId: 'blank',
    })
  ).id;
  await assert.rejects(
    api('mcp-links', { action: 'reconnect-proposal', id: a.link.id }, other),
    /403/,
  );
  const again = await renew(a);
  await assert.rejects(renew(a), /403/);
  await assert.rejects(a.call('get_website_draft'), /401 .*expired/);
  assert.equal((await again.call('get_website_draft')).id, draft.id);
  const last = await again.call('upload_media_chunk', {
    page: 'home',
    uploadId,
    offset: 30,
    base64: bytes.subarray(30).toString('base64'),
  });
  assert.equal(last.complete, true);
  await again.call('add_section', {
    page: 'home',
    kind: 'html',
    html: '<img src="' + last.url + '">',
  });
  await assert.rejects(again.decide(review), /409/);
  await api('mcp-links', { action: 'revoke', id: again.link.id });
  await assert.rejects(again.call('get_website_draft'), /401 .*revoked/);
  const fresh = await renew(again);
  await assert.rejects(again.call('get_website_draft'), /401 .*revoked/);
  const after = await fresh.review();
  assert.equal(after.files.length, 2);
  const result = await fresh.decide(after);
  assert.ok(
    (await api('export', undefined, result.id)).values[
      'layout:photos'
    ].includes('Ocean'),
  );
  assert.equal((await fetch(origin + up.url)).status, 200);
  await c.decide(await c.review(), 'discard-website');
  assert.deepEqual((await api('export')).values, original);
  await restart();
  assert.equal((await fresh.call('get_website_draft')).active, false);
  assert.deepEqual(await readdir(path.join(dir, 'website-proposals')), []);
  assert.equal((await links()).length, 2);
  const designAgain = await renew(b);
  assert.equal(
    (await designAgain.call('get_template_structure')).design.theme.accent,
    '#225566',
  );
  const item = await api('mcp-links', {
    action: 'template-draft',
    id: b.link.id,
  });
  const token = await api('template-design', { action: 'preview', ...item });
  await api('template-design', {
    action: 'apply',
    token: token.token,
    version: item.version,
  });
  assert.equal(
    (await links()).some((l) => l.designProposal),
    false,
  );
  console.log(
    'Passed owner recovery after link expiry and revocation, continued MCP edits, approval, discard and file cleanup.',
  );
} finally {
  await close();
}
