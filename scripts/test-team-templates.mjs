import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { temporaryWorkspace } from './test-scratch.mjs';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';

const dir = await temporaryWorkspace('team-templates');
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const { api, link } = studioFixture(origin);
const db = new DatabaseSync(path.join(dir, 'wiki.sqlite'), { readOnly: true });
const template = (operation, args) =>
  api('projects', { action: 'team-template', operation, ...args });
const versions = (id) =>
  db
    .prepare('SELECT count(*) AS n FROM studio_template_versions WHERE id=?')
    .get(id).n;
const saved = (id) =>
  db.prepare('SELECT payload FROM studio_templates WHERE id=?').get(id)
    ?.payload;
try {
  const onlyName = await template('create', { name: 'Design' });
  assert.equal(onlyName.projects.length, 0);
  assert.equal(onlyName.teamTemplates[0].pageCount, 1);
  const invalid = [
    null,
    {},
    ['Home'],
    [''],
    ['a', ' A '],
    ['a'.repeat(101)],
    Array(51).fill('a'),
  ];
  for (const pageTitles of invalid) {
    await assert.rejects(
      template('create', { name: 'Invalid', pageTitles }),
      /400/,
    );
  }
  const { id } = await template('create', {
    name: 'Research',
    pageTitles: ['Our Team', 'About!', 'About?', '研究', 'API'],
  });
  const snapshot = saved(id);
  const values = JSON.parse(snapshot);
  const addresses = ['our-team', 'about', 'about-2', 'page-5', 'page-6'];
  assert.deepEqual(
    JSON.parse(values['pages:custom']).map((row) => row.slug),
    addresses,
  );
  assert.deepEqual(JSON.parse(values['site:menu']).groups[0].pages, addresses);
  const site = (
    await api('projects', {
      action: 'create',
      name: 'Live site',
      templateId: id,
    })
  ).id;
  const scoped = await link(site, 'standard');
  assert(!scoped.names.includes('manage_team_template'));
  const { call, names } = await link(site, 'standard', undefined, true);
  assert(names.includes('manage_team_template'));
  const manage = (operation, fields) =>
    call('manage_team_template', { operation, ...fields });
  await call('add_section', {
    page: 'our-team',
    kind: 'text',
    body: 'New team page',
  });
  assert.equal(saved(id), snapshot);
  const copy = await manage('create', {
    name: 'Independent',
    sourceTemplateId: id,
    sourceRevision: 1,
  });
  assert.equal(saved(copy.id), snapshot);
  const linked = await manage('create', {
    name: 'From live',
    fromLinkedProject: true,
  });
  assert(saved(linked.id).includes('New team page'));
  const fresh = await manage('create', {
    name: 'Handmade',
    pageTitles: ['Contact'],
  });
  assert(saved(fresh.id).includes('layout:contact'));
  console.log(
    'PASS new designs, editable custom pages, unique navigation, independent copies and MCP workspace scope.',
  );
  const confirmation = {
    id,
    revision: 1,
    confirmName: 'Research',
    confirmArchived: false,
  };
  await assert.rejects(template('delete', { id, revision: 1 }), /409/);
  await assert.rejects(
    template('delete', { ...confirmation, id: 'luca' }),
    /404/,
  );
  await template('rename', { id, revision: 1, name: 'Revised' });
  await assert.rejects(template('delete', confirmation), /409/);
  confirmation.confirmName = 'Revised';
  await manage('replace', { id, revision: 1 });
  assert.equal(versions(id), 1);
  await assert.rejects(manage('delete', confirmation), /changed/i);
  await assert.rejects(
    template('create', {
      name: 'Stale',
      sourceTemplateId: id,
      sourceRevision: 1,
    }),
    /409/,
  );
  confirmation.revision = 2;
  await manage('archive', { id, revision: 2 });
  await assert.rejects(manage('delete', confirmation), /confirm/i);
  await assert.rejects(
    template('create', {
      name: 'Archived',
      sourceTemplateId: id,
      sourceRevision: 2,
    }),
    /409/,
  );
  assert.equal((await manage('history', { id })).versions.length, 2);
  const history = () =>
    db
      .prepare(
        'SELECT * FROM layout_history WHERE project_id=? ORDER BY sequence',
      )
      .all(site);
  const before = history();
  assert(before.length > 0);
  const content = async () => (await api('content', null, site)).rows;
  const rows = await content();
  await manage('delete', { ...confirmation, confirmArchived: true });
  assert.equal(versions(id), 0);
  assert.equal(saved(id), undefined);
  assert.equal(saved(copy.id), snapshot);
  assert.deepEqual(await content(), rows);
  assert.deepEqual(history(), before);
  assert.equal((await api('projects')).archivedTemplates.length, 0);
  await assert.rejects(
    template('delete', { ...confirmation, confirmArchived: true }),
    /404/,
  );
  await template('create', { name: 'Revised' });
  console.log(
    'PASS version and confirmation checks, permanent deletion, preserved projects and history, name reuse.',
  );
} finally {
  db.close();
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
}
