import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
const folder = await mkdtemp('work/direct-review-');
let server, origin, f;
async function restart() {
  if (server) {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
  server = await localEditor(0, folder);
  origin = 'http://127.0.0.1:' + server.address().port;
  f = studioFixture(origin);
}
await restart();
try {
  const p = await f.project('blank'),
    other = await f.project('regelerate');
  const { call } = await f.link(p, 'standard'),
    b = await f.link(p, 'standard');
  const page = 'home';
  const api = (action, data = {}, project = p) =>
    f.api('mcp-links', action ? { action, ...data } : undefined, project);
  const list = async () => (await api()).proposals;
  const capture = async (fn) => {
    try {
      await fn();
    } catch (e) {
      let result;
      try {
        result = JSON.parse(e.message);
      } catch {
        throw e;
      }
      assert.equal(result.status, 'pending_review');
      assert.equal(result.applied, false);
      assert(result.proposalId);
      return result.proposalId;
    }
    assert.fail('A conflicting direct write was applied');
  };
  const inspect = (id) => api('review-direct', { id });
  const preview = async (id, sides = [], snapshot) => {
    const { revision, overlaps } = snapshot ?? (await inspect(id));
    const choices = Object.fromEntries(
      overlaps.map((item, i) => [item.id, sides[i] ?? { side: 'mine' }]),
    );
    const resolution = { id, revision, choices };
    const data = await api('resolve-direct', resolution);
    return { ...resolution, ...data };
  };
  const accept = async (id, choices) =>
    api('approve-direct', await preview(id, choices));
  const text = 'Set 1 with 2 and 3 points.';
  const { id } = await call('add_section', {
    page,
    kind: 'text',
    heading: 'Example',
    body: text,
  });
  const read = () => call('get_page', { page });
  const get = async () => (await read()).sections.find((s) => s.id === id);
  const base = await read();
  const update = (client, s, changes) =>
    client('update_section', {
      page,
      id,
      changes,
      ifVersion: s.version,
      designVersion: s.designVersion,
    });
  await update(call, base, { body: 'Set 4 with 5 and 6 points.', padding: 24 });
  const attempt = () =>
    update(b.call, base, {
      body: 'Set 7 with 8 and 9 points.',
      background: '#118899',
    });
  const existing = await b.call('start_website_draft');
  const first = await capture(attempt);
  const active = await b.call('get_website_draft');
  assert.equal(active.id, existing.id);
  assert.equal(active.revision, existing.revision);
  assert.equal(await capture(attempt), first);
  assert.equal((await list()).length, 1);
  assert.equal((await get()).body, 'Set 4 with 5 and 6 points.');
  assert.notEqual((await get()).background, '#118899');
  await assert.rejects(api('review-direct', { id: first }, other), /404/);
  await assert.rejects(
    update(b.call, { ...base, version: 99999 }, { body: 'x' }),
  );
  await assert.rejects(
    b.call('update_section', { page, id, changes: { body: 'x' } }),
  );
  assert.equal((await list()).length, 1);
  const lock = async (locked) =>
    call('set_layer_lock', {
      page,
      id,
      ifVersion: (await read()).version,
      locked,
    });
  await lock(true);
  await assert.rejects(inspect(first), /423/);
  await assert.rejects(
    update(b.call, base, { body: 'Different while locked' }),
  );
  assert.equal((await list()).length, 1);
  await lock(false);
  const check = await inspect(first);
  assert.equal(check.overlaps.length, 3);
  await assert.rejects(
    api('resolve-direct', { id: first, revision: check.revision, choices: {} }),
    /409/,
  );
  const choices = [
    { side: 'theirs' },
    { side: 'manual', text: '10' },
    { side: 'mine' },
  ];
  const stale = await preview(first, choices);
  assert(stale.changes.some((x) => x.after === '#118899'));
  await assert.rejects(
    api('approve-direct', { ...stale, token: 'wrong' }),
    /409/,
  );
  await update(call, await read(), {
    body: 'Set 4 with 5 and 6 points. Saved.',
  });
  await assert.rejects(api('approve-direct', stale), /409/);
  const final = await preview(first, choices);
  assert.equal((await get()).body, 'Set 4 with 5 and 6 points. Saved.');
  await api('approve-direct', final);
  assert.equal((await get()).body, 'Set 4 with 10 and 9 points. Saved.');
  assert.equal((await get()).background, '#118899');
  assert.equal((await get()).padding, 24);
  await assert.rejects(api('approve-direct', final), /404/);
  console.log(
    'Passed atomic mixed edits, deduplication, missing versions, project isolation, stale approvals and manual decisions.',
  );

  assert.equal((await b.call('get_website_draft')).id, existing.id);
  await api('discard-website', {
    id: b.connection.id,
    draft: existing.id,
    revision: existing.revision,
  });
  console.log(
    'Passed target locks and isolation from an existing website draft on the same connection.',
  );

  const { id: component } = await call('add_section', {
    page,
    kind: 'html',
    html: '<p>Demo</p>',
    javascript: 'const speed = 10;',
  });
  const code = { page, id: component, field: 'javascript' };
  const js = () => call('get_section_code', code);
  const c = await js();
  const guard = {
    ...code,
    ifVersion: c.version,
    ifHash: c.sha256,
    reviewedForUpload: true,
  };
  const source = 'const speed = 40;';
  const upload = await b.call('get_section_code_upload_url', {
    ...guard,
    sha256: createHash('sha256').update(source).digest('hex'),
    size: Buffer.byteLength(source),
  });
  const replace = (client, to) =>
    client('replace_section_text', { ...guard, find: '10', replace: to });
  await replace(call, '20');
  const jsId = await capture(() => replace(b.call, '30'));
  assert.equal((await js()).content, 'const speed = 20;');
  const u = new URL(upload.url);
  const response = await fetch(origin + u.pathname + u.search, {
    method: 'POST',
    body: source,
    headers: upload.headers,
  });
  const receipt = await response.json();
  assert.equal(response.status, 409);
  assert(receipt.proposalId, JSON.stringify(receipt));
  assert.notEqual(receipt.proposalId, jsId);
  await accept(jsId);
  assert.equal((await js()).content, 'const speed = 30;');
  await accept(receipt.proposalId);
  assert.equal((await js()).content, source);
  console.log(
    'Passed conflicting exact patches and uploaded code, with distinct proposals on one link.',
  );

  const meta = await call('get_site_metadata');
  await call('update_site_metadata', {
    ifVersion: meta.version,
    description: 'Alpha',
  });
  const metaId = await capture(() =>
    b.call('update_site_metadata', {
      ifVersion: meta.version,
      description: 'Beta',
      title: 'Other title',
    }),
  );
  await accept(metaId);
  assert.equal((await call('get_site_metadata')).description, 'Beta');
  const load = await call('get_loading_animation');
  const editLoad = (client, customJs) =>
    client('update_loading_animation', {
      ifVersion: load.version,
      settings: { customJs },
    });
  await editLoad(call, 'let p = 1;');
  const loading = await capture(() => editLoad(b.call, 'let p = 2;'));
  await accept(loading);
  assert.equal(
    (await call('get_loading_animation')).settings.customJs,
    'let p = 2;',
  );
  const design = await call('get_template_structure', { page });
  const setTheme = (client, accent) =>
    client('update_theme', { version: design.version, theme: { accent } });
  await setTheme(call, '#011223');
  const theme = await capture(() => setTheme(b.call, '#123456'));
  await accept(theme);
  assert.equal(
    (await call('get_template_structure', { page })).design.theme.accent,
    '#123456',
  );
  console.log('Passed metadata, loading code and template design proposals.');
  const summary = async () =>
    (await read()).pageFields.find((x) => x.fieldId === 'home:summary');
  const start = await summary();
  const designVersion = (await read()).designVersion;
  const raw = (client, value) =>
    client('update_text', {
      page,
      fieldId: start.fieldId,
      value,
      ifVersion: start.version,
      designVersion,
    });
  await raw(call, 'Team');
  const scoped = await f.link(p, 'standard', page);
  const textId = await capture(() => raw(scoped.call, 'Author'));
  await assert.rejects(
    scoped.call('update_text', {
      page: 'other',
      fieldId: start.fieldId,
      value: 'Bad',
      ifVersion: start.version,
      designVersion,
    }),
  );
  const discard = await capture(() => raw(b.call, 'Discard'));
  assert.equal((await list()).length, 2);
  await api('discard-direct', { id: discard });
  assert.equal((await list()).length, 1);
  await restart();
  assert.equal((await list())[0].id, textId);
  await accept(textId);
  const after = await f.link(p, 'standard');
  assert.equal(
    (await after.call('get_page', { page })).pageFields.find(
      (x) => x.fieldId === start.fieldId,
    ).value,
    'Author',
  );
  assert.equal((await list()).length, 0);
  console.log(
    'Passed page-scoped text, discard, owner recovery after restart and explicit approval.',
  );
} finally {
  server.closeAllConnections();
  server.close();
}
