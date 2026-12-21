import assert from 'node:assert/strict';
import { localEditor } from './preview-studio.mjs';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
const dir = await mkdtemp(path.resolve('work/website-test-'));
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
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
async function connection(name, mode = 'template', page = null) {
  const { link, url } = await api('mcp-links', { name, days: 1, mode, page });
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
    if (error) throw Error(error.message);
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
  const target = () => ({
    id: link.id,
    accessVersion: link.accessVersion,
    detailsVersion: link.detailsVersion,
  });
  const change = async (mode, extra = {}) => {
    const result = await api('mcp-links', {
      action: 'change-access',
      ...target(),
      mode,
      ...extra,
    });
    Object.assign(link, result);
  };
  const grant = () =>
    api('mcp-links', { action: 'prepare-developer', ...target() });
  return { link, url, call, review, decide, tools, rpc, change, grant };
}
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXs8AAAAASUVORK5CYII=';
try {
  project = (
    await api('projects', {
      action: 'create',
      name: 'Initial',
      templateId: 'regelerate',
    })
  ).id;
  const a = await connection('Designer'),
    b = await connection('Another');
  const original = (await api('export')).values;
  const mutable = await connection('Change me', 'readonly');
  const current = async () =>
    (await api('mcp-links')).links.find((l) => l.id === mutable.link.id);
  const names = async () =>
    (await mutable.rpc('tools/list')).tools.map((t) => t.name);
  let expires = mutable.link.expiresAt;
  const sameURL = async () => {
    const result = await api('mcp-links', {
      action: 'reveal',
      id: mutable.link.id,
    });
    assert.ok(result.url === mutable.url);
    assert.equal((await current()).expiresAt, expires);
  };
  await mutable.change(undefined, { name: '  Reader  ' });
  await sameURL();
  assert.equal((await current()).name, 'Reader');
  assert.equal(mutable.link.accessVersion, 0);
  await assert.rejects(
    mutable.change(undefined, { name: 'Stale rename', detailsVersion: 0 }),
    /409/,
  );
  await assert.rejects(mutable.change(undefined, { name: '   ' }), /400/);
  await assert.rejects(
    mutable.change(undefined, { name: 'x'.repeat(61) }),
    /400/,
  );
  for (const days of [null, 0, 3, 99, 'forever'])
    await assert.rejects(mutable.change(undefined, { days }), /400/);
  await mutable.change(undefined, { days: 'never' });
  expires = null;
  await sameURL();
  assert.equal(
    (await mutable.call('get_site_overview')).accessMode,
    'readonly',
  );
  const init = await mutable.rpc('initialize', {});
  assert.equal(init.capabilities.tools.listChanged, true);
  const sse = await fetch(
    mutable.url.replace('http://127.0.0.1:0/', origin + '/'),
    {
      headers: { accept: 'text/event-stream' },
      signal: AbortSignal.timeout(12000),
    },
  );
  assert.equal(sse.status, 200);
  const reader = sse.body.getReader();
  await reader.read();
  await mutable.change('standard');
  const notice = await reader.read();
  assert.match(
    new TextDecoder().decode(notice.value),
    /notifications\/tools\/list_changed/,
  );
  await reader.cancel();
  assert.ok((await names()).includes('create_page'));
  await sameURL();
  await assert.rejects(mutable.change('readonly', { accessVersion: 0 }), /409/);
  await assert.rejects(mutable.change('developer'), /403/);
  const grant = await mutable.grant();
  const approvedGrant = {
    confirmDeveloper: true,
    confirmation: grant.confirmation,
  };
  await assert.rejects(a.change('developer', approvedGrant), /403/);
  await mutable.change('developer', approvedGrant);
  assert.ok((await current()).approvedAt);
  await sameURL();
  const file = { path: 'app/page-index.css' };
  await mutable.call('acquire_source_lock', file);
  await mutable.change('developer', { name: 'Developer - styling' });
  assert.equal(
    (await mutable.call('get_source_status', file)).lock.owner.linkName,
    'Developer - styling',
  );
  await assert.rejects(mutable.change('developer', { days: 7 }), /403/);
  const start = Date.now();
  await mutable.change('developer', {
    days: 7,
    confirmDeveloper: true,
    ...(await mutable.grant()),
  });
  expires = mutable.link.expiresAt;
  assert.ok(
    expires >= start + 7 * 86400000 && expires <= Date.now() + 7 * 86400000,
  );
  await sameURL();
  assert.equal((await mutable.call('read_source_file', file)).editable, true);
  await mutable.change('readonly');
  assert.equal((await current()).approvedAt, null);
  await assert.rejects(mutable.call('read_source_file', file), /Unknown tool/);
  await assert.rejects(
    mutable.call('create_page', { slug: 'nope', title: 'No' }),
    /Unknown tool/,
  );
  await assert.rejects(mutable.change('developer', approvedGrant), /403/);
  await mutable.change('developer', {
    confirmDeveloper: true,
    ...(await mutable.grant()),
  });
  assert.equal(
    (await mutable.call('get_source_status', file)).lock.status,
    'unlocked',
  );
  await mutable.change('template');
  await mutable.call('start_website_draft');
  await mutable.call('create_page', { slug: 'paused', title: 'Paused' });
  const draft = await mutable.review();
  await mutable.change('template', { name: 'My saved draft', days: 'never' });
  expires = null;
  await sameURL();
  assert.equal((await mutable.review()).id, draft.id);
  await mutable.change('readonly');
  assert.equal((await current()).pausedProposal, true);
  await assert.rejects(mutable.call('get_website_draft'), /Unknown tool/);
  assert.equal((await mutable.call('list_pages')).pages.length, 20);
  await mutable.change('template');
  assert.equal((await mutable.review()).id, draft.id);
  assert.equal((await mutable.call('list_pages')).pages.length, 21);
  await mutable.decide(await mutable.review(), 'discard-website');
  const designVersion = (await mutable.call('get_template_structure')).version;
  const designDraft = await mutable.call('update_theme', {
    version: designVersion,
    theme: { accent: '#158158' },
  });
  await mutable.change('standard');
  await assert.rejects(
    mutable.call('apply_template_changes', {
      version: designVersion,
      token: designDraft.token,
    }),
    /expired/i,
  );
  await mutable.change('template');
  assert.equal(
    (await mutable.call('get_template_structure')).design.theme.accent,
    '#158158',
  );
  await api('mcp-links', {
    action: 'discard-design-proposal',
    id: mutable.link.id,
    proposal: designDraft.token,
  });
  await sameURL();
  await api('mcp-links', { action: 'revoke', id: mutable.link.id });
  await assert.rejects(mutable.change('standard'), /404/);
  await assert.rejects(mutable.change(undefined, { days: 'never' }), /404/);
  console.log(
    'Passed in-place rename, permanent and finite expiry, owner access, Developer approval and draft preservation.',
  );
  console.log(
    'Passed same URL, notifications, access changes, stale requests, Developer grants, lock release, private draft isolation and resume.',
  );
  const list = () => api('projects');
  await assert.rejects(connection('Invalid mode', 'admin'), /400/);
  await assert.rejects(connection('Source', 'developer'), /403/);
  const viewer = await connection('Observer', 'readonly');
  assert.equal(viewer.link.mode, 'readonly');
  const allowed = [
    'get_site_overview',
    'list_pages',
    'search_project',
    'get_page',
    'get_editability_report',
    'start_visual_check',
    'get_visual_report',
    'get_page_styles',
    'get_project_template',
    'get_loading_animation',
    'get_site_metadata',
    'get_website_settings',
    'check_website',
    'get_section_code',
    'get_preview_url',
    'get_template_structure',
    'get_template_artwork',
    'get_edit_brief',
  ];
  assert.deepEqual(viewer.tools.slice().sort(), allowed.sort());
  assert.ok(
    (await viewer.rpc('tools/list')).tools.every(
      (t) => t.annotations.readOnlyHint,
    ),
  );
  assert.match((await viewer.rpc('initialize')).instructions, /Read only/);
  assert.deepEqual((await viewer.rpc('prompts/list')).prompts, []);
  const overview = await viewer.call('get_site_overview');
  assert.equal(overview.accessMode, 'readonly');
  assert.match(overview.scope, /Read only/);
  assert.equal(overview.loadingAnimation.canEdit, false);
  assert.equal((await viewer.call('get_loading_animation')).canEdit, false);
  assert.equal((await viewer.call('get_edit_brief')).scope, 'team');
  await viewer.call('get_page', { page: 'home' });
  await viewer.call('get_template_structure', { page: 'home' });
  const preview = await viewer.call('get_preview_url', { page: 'home' });
  const viewerData = new URL(
    preview.url.replace('http://127.0.0.1:0/', origin + '/'),
  );
  viewerData.pathname = '/mcp/preview-data';
  assert.equal((await fetch(viewerData)).status, 200);
  viewerData.searchParams.set('draft', 'private');
  assert.equal((await fetch(viewerData)).status, 403);
  for (const name of [
    'create_page',
    'add_section',
    'delete_page',
    'update_text',
    'update_site_metadata',
    'get_media_upload_url',
    'get_media_upload',
    'get_section_code_upload_url',
    'upload_media',
    'upload_media_chunk',
    'preview_changes',
    'update_theme',
    'create_project',
    'create_template',
    'start_website_draft',
    'review_team_brief',
    'apply_template_changes',
    'rollback_changes',
    'write_source_file',
    'update_loading_animation',
    'constructor',
  ]) {
    await assert.rejects(
      viewer.call(name, { page: 'home', slug: 'blocked', title: 'Blocked' }),
      /Unknown tool/,
    );
  }
  const scoped = await connection('One page', 'readonly', 'home');
  await assert.rejects(scoped.change('template'), /400/);
  await assert.rejects(scoped.grant(), /400/);
  await assert.rejects(scoped.change('standard', { page: null }), /400/);
  await scoped.change('standard');
  await assert.rejects(
    scoped.call('get_page', { page: 'design' }),
    /can only edit/,
  );
  await scoped.change('readonly');
  assert.deepEqual(
    (await scoped.call('list_pages')).pages.map((p) => p.slug),
    ['home'],
  );
  assert.ok(
    !scoped.tools.includes('get_edit_brief') &&
      !scoped.tools.includes('get_template_structure'),
  );
  await assert.rejects(
    scoped.call('get_page', { page: 'design' }),
    /only read/,
  );
  await assert.rejects(
    scoped.call('get_preview_url', { page: 'design' }),
    /only read/,
  );
  await assert.rejects(
    scoped.call('search_project', { page: 'design', query: 'test' }),
    /only read/,
  );
  assert.deepEqual((await api('export')).values, original);
  assert.ok(
    !(await api('mcp-links')).links.find((l) => l.id === viewer.link.id)
      .website,
  );
  console.log(
    'Passed read-only discovery, preview, page scope and denied writes.',
  );

  assert.ok(
    !a.tools.includes('apply_template_changes') &&
      !a.tools.includes('rollback_changes') &&
      !a.tools.includes('write_source_file'),
  );
  await assert.rejects(
    a.call('add_section', { page: 'home', kind: 'text', body: 'x' }),
    /draft/i,
  );
  await a.call('create_project', {
    name: 'Studio Demo',
    templateName: 'Portfolio',
  });
  await assert.rejects(
    a.call('create_template', { name: 'Overwrite' }),
    /already/,
  );
  assert.equal((await a.call('list_pages')).pages.length, 1);
  assert.equal((await b.call('list_pages')).pages.length, 20);
  await a.call('create_page', {
    slug: 'studies',
    title: 'Studies',
    menuGroup: 'Research',
  });
  const up = await a.call('upload_media', {
    page: 'studies',
    name: 'sample.png',
    base64: png,
  });
  assert.equal((await fetch(origin + up.url)).status, 404);
  await a.call('add_section', {
    page: 'studies',
    kind: 'html',
    html: '<img alt="Example" src="' + up.url + '"><button>Try</button>',
    css: 'body{color:#222}',
    javascript: 'document.body.dataset.example="1"',
  });
  await a.call('add_section', {
    page: 'home',
    kind: 'text',
    heading: 'Hello',
    body: 'Introductions',
  });
  const version = (await a.call('get_template_structure')).version;
  const theme = await a.call('update_theme', {
    version,
    theme: { accent: '#126644' },
  });
  assert.equal(
    (await a.call('get_template_structure')).design.theme.accent,
    '#126644',
  );
  assert.equal(theme.version, version + 1);
  const link = await a.call('get_preview_url', { page: 'studies' });
  const where = new URL(link.url.replace('http://127.0.0.1:0/', origin + '/'));
  where.pathname = '/mcp/preview-data';
  const res = await fetch(where);
  assert.equal(res.status, 200);
  const data = (await res.json()).data;
  const url = data['layout:studies'].value.match(
    /\/mcp\/media\/[a-f0-9-]+\.png\?ticket=[0-9a-f-]+/,
  )[0];
  assert.equal((await fetch(origin + url)).status, 200);
  assert.equal((await fetch(origin + url + 'b')).status, 404);
  const early = await a.review();
  assert.equal(early.files.length, 1);
  assert.deepEqual((await list()).teamTemplates.map(t => t.name), ['Luca']);
  assert.equal((await list()).projects.length, 1);
  await assert.rejects(b.decide(early), /409/);
  await a.call('duplicate_page', {
    source: 'studies',
    title: 'Notes',
    slug: 'notes',
  });
  await assert.rejects(a.decide(early), /409/);
  const latest = await a.review();
  const approved = await a.decide(latest);
  assert.ok(approved.id && approved.templateId);
  assert.equal((await list()).projects.length, 2);
  assert.equal((await list()).teamTemplates.length, 2);
  assert.equal((await list()).defaultId, project);
  assert.deepEqual((await api('export')).values, original);
  assert.equal((await fetch(origin + url)).status, 404);
  assert.equal((await fetch(origin + up.url)).status, 200);
  const copied = await api('projects', {
    action: 'create',
    name: 'From team library',
    templateId: approved.templateId,
  });
  assert.deepEqual(
    (await api('export', null, copied.id)).values,
    (await api('export', null, approved.id)).values,
  );
  assert.match(
    (await api('export', null, copied.id)).values['layout:studies'],
    /Try/,
  );
  await assert.rejects(a.decide(latest), /409/);
  console.log(
    'Passed website approval, nested uploads, templates, library reuse, ticket scope and revision checks.',
  );
  await a.call('create_template', { name: 'Another template', from: 'blank' });
  await a.call('create_page', { slug: 'news', title: 'News' });
  await a.decide(await a.review());
  assert.equal((await list()).projects.length, 3);
  assert.equal((await list()).teamTemplates.length, 3);
  await a.call('start_website_draft');
  await a.call('create_page', { slug: 'journal', title: 'Journal' });
  const discarded = await a.review();
  await a.decide(discarded, 'discard-website');
  assert.deepEqual((await api('export')).values, original);
  await a.call('start_website_draft');
  await a.call('create_page', { slug: 'journal', title: 'Journal' });
  await b.call('start_website_draft');
  await b.call('create_page', { slug: 'sample', title: 'Sample' });
  const second = await b.review();
  await a.decide(await a.review());
  await assert.rejects(b.decide(second), /409/);
  assert.equal((await a.call('list_pages')).pages.length, 21);
  assert.equal((await list()).projects.length, 3);
  await b.decide(second, 'discard-website');
  const editor = await connection('Editor', 'standard');
  assert.ok(editor.tools.includes('apply_template_changes'));
  assert.ok(!editor.tools.includes('write_source_file'));
  await editor.call('create_page', { slug: 'direct', title: 'Direct edit' });
  assert.ok(
    (await viewer.call('list_pages')).pages.some((p) => p.slug === 'direct'),
  );
  await api('mcp-links', { action: 'revoke', id: viewer.link.id });
  assert.equal((await fetch(viewerData)).status, 401);
  console.log('Passed direct editing, separate source access and revocation.');
  console.log(
    'Passed template-only, discard, current site update and concurrent site safeguards.',
  );
} finally {
  server.close();
  server.closeAllConnections();
}
