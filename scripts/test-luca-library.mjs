import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from './preview-studio.mjs';
import { temporaryWorkspace } from './test-scratch.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';

const dir = await temporaryWorkspace('luca-library');
let server = await localEditor(0, dir);
const port = server.address().port;
const origin = 'http://127.0.0.1:' + port;
const { api, link } = studioFixture(origin);
const list = () => api('projects');
const close = () =>
  new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  headless: true,
});
try {
  const initial = await list();
  assert.equal(initial.projects.length, 0);
  assert.equal(initial.teamTemplates.length, 1);
  const luca = initial.teamTemplates[0];
  assert.equal(luca.name, 'Luca');
  assert.equal(luca.pageCount, 15);
  const tab = await browser.newPage();
  tab.setDefaultTimeout(12000);
  await tab.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  const errors = [];
  tab.on('pageerror', (e) => errors.push(e.message));
  const button = (name) => tab.getByRole('button', { name, exact: true });
  const open = async () => {
    await tab.goto(origin + '/workspace');
    await button('Create template').waitFor();
    assert.equal(await tab.locator('.library-header .manage-fonts').count(), 0);
    await tab.locator('.library-project-title .manage-fonts').waitFor();
  };
  await open();
  await button('Manage Luca').waitFor();
  assert.equal(await tab.locator('.library-template').count(), 1);
  for (const width of [1440, 1024, 768, 661, 481, 390, 320]) {
    await tab.setViewportSize({ width, height: 800 });
    const horizontal = await tab.evaluate(() =>
      [
        document.documentElement,
        ...document.querySelectorAll(
          '.library-header,.library-project-title,.library-team-card,.library-start-actions,.library-team-actions',
        ),
      ]
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => [e.className, e.scrollWidth, e.clientWidth]),
    );
    assert.deepEqual(horizontal, [], 'Overflow at ' + width + 'px');
  }
  await button('Manage fonts').click();
  await tab.getByRole('dialog', { name: 'Font library' }).waitFor();
  await button('Close font library').click();
  await button('Create template').click();
  await tab.getByRole('combobox', { name: 'Starting design' }).click();
  const lucaOption = tab.getByRole('option', { name: /Luca/ });
  await lucaOption.waitFor({ state: 'visible' });
  assert.equal(await lucaOption.count(), 1);
  await tab.keyboard.press('Escape');
  await button('Cancel').click();
  const { id: site } = await api('projects', {
    action: 'create',
    name: 'Existing site',
    templateId: luca.id,
  });
  const snapshot = async () => (await api('export', null, site)).values;
  const before = await snapshot();
  assert.equal(
    Object.keys(before).filter((k) => k.startsWith('layout:')).length,
    15,
  );
  const { id: blank } = await api('projects', {
    action: 'create',
    name: 'Other site',
    templateId: 'blank',
  });
  const { call } = await link(blank, 'standard', undefined, true);
  const manage = (operation, fields) =>
    call('manage_team_template', { id: luca.id, operation, ...fields });
  await open();
  await button('Manage Luca').click();
  await tab.screenshot({ path: path.resolve('work/luca-manage-mobile.png') });
  await tab.getByLabel('Template name', { exact: true }).fill('Team design');
  await button('Rename').click();
  await button('Use Team design').waitFor();
  await manage('replace', { revision: 1 });
  assert.equal((await manage('history', {})).versions.length, 2);
  const { id: copy } = await call('manage_project', {
    action: 'create',
    name: 'From updated design',
    templateId: luca.id,
  });
  assert.equal(
    (await api('export', null, copy)).values['site:template'],
    'blank',
  );
  const legacy = await api('projects', {
    action: 'create',
    name: 'Older client',
    templateId: 'luca',
  });
  assert.equal(
    (await api('export', null, legacy.id)).values['site:template'],
    'blank',
  );
  const scoped = await link(blank, 'standard');
  assert(!scoped.schema('create_project').from.enum.includes('luca'));
  await assert.rejects(
    scoped.call('create_project', { from: 'luca', name: 'Scope check' }),
  );
  const workspace = await link(blank, 'standard', undefined, true);
  assert(workspace.schema('create_project').from.enum.includes(luca.id));
  const proposal = await workspace.call('create_project', {
    from: luca.id,
    name: 'From saved template',
  });
  assert.equal(proposal.pages.length, 1);
  await manage('restore', { revision: 2, version: 1 });
  await manage('archive', { revision: 3 });
  assert.equal((await list()).teamTemplates.length, 0);
  await assert.rejects(
    api('projects', { action: 'create', name: 'Archived', templateId: 'luca' }),
    /409/,
  );
  await close();
  server = await localEditor(port, dir);
  assert.equal((await list()).archivedTemplates[0].id, luca.id);
  await open();
  await tab
    .locator('summary')
    .filter({ hasText: 'Archived templates' })
    .click();
  await button('Manage Team design').click();
  await button('Unarchive').click();
  await button('Delete template Team design').click();
  await button('Cancel').click();
  await button('Delete template Team design').click();
  await button('Delete permanently').click();
  await tab.getByRole('dialog').waitFor({ state: 'detached' });
  await close();
  server = await localEditor(port, dir);
  const after = await list();
  assert.deepEqual(after.teamTemplates, []);
  assert.deepEqual(after.archivedTemplates, []);
  assert.deepEqual(after.templates, []);
  await assert.rejects(
    api('projects', { action: 'create', name: 'Deleted', templateId: 'luca' }),
    /409/,
  );
  await assert.rejects(
    api('projects', {
      action: 'team-template',
      operation: 'create',
      starter: 'luca',
      name: 'Deleted',
    }),
    /409/,
  );
  await open();
  assert.equal(await tab.locator('.library-team-card').count(), 0);
  assert.deepEqual(await snapshot(), before);
  assert.deepEqual(errors, []);
  console.log(
    'PASS one Luca card, responsive workspace, UI rename, MCP replace and restore, archive, unarchive, delete, restart and existing site protection.',
  );
  await close();
  // Simulate an older workspace with a custom template already named Luca.
  const db = new DatabaseSync(path.join(dir, 'wiki.sqlite'));
  db.exec('DROP TABLE studio_template_seeds');
  db.prepare(
    'INSERT INTO studio_templates(id,name,template_id,pages,payload,created) VALUES(?,?,?,?,?,?)',
  ).run('old-id', 'Luca', 'blank', 1, '{}', 1);
  db.close();
  server = await localEditor(port, dir);
  const migrated = (await list()).teamTemplates;
  assert.equal(migrated.length, 2);
  assert.equal(migrated.find((t) => t.name === 'Luca').id, 'old-id');
  assert.equal(migrated.find((t) => t.name === 'Luca 2').pageCount, 15);
  await close();
  server = await localEditor(port, dir);
  assert.deepEqual((await list()).teamTemplates, migrated);
  console.log(
    'PASS previous names and unique IDs preserved through one-time migration.',
  );
} finally {
  await browser.close();
  if (server.listening) await close();
}
