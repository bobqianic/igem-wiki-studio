import assert from 'node:assert/strict';
import { temporaryWorkspace } from './test-scratch.mjs';
import { stat, readFile } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
import { unpackHistory } from '../selfhost-dist/server/project-storage.mjs';

const dir = await temporaryWorkspace('trash-test');
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const { api, link } = studioFixture(origin);
const audit = new DatabaseSync(path.join(dir, 'wiki.sqlite'), {
  readOnly: true,
});
const create = async (name, templateId = 'blank') =>
  (await api('projects', { action: 'create', name, templateId })).id;
const bin = async (id) =>
  (await api('projects', { action: 'delete', id })).deletedProjects.find(
    (p) => p.id === id,
  );
const purge = (targets) => api('projects', { action: 'purge', targets });
const pathFor = (url) => path.join(dir, 'media', path.basename(url));
let browser;
try {
  const luca = await create('Live site', 'luca');
  const { call, names } = await link(luca, 'standard', undefined, true);
  assert(names.includes('purge_page') && names.includes('manage_project'));
  assert(!(await link(luca, 'standard')).names.includes('purge_page'));
  assert.deepEqual(
    (await api('projects')).templates.map((t) => t.id),
    ['luca'],
  );
  assert.deepEqual(
    (await call('template_options')).options.map((t) => t.id),
    ['luca'],
  );
  assert.equal((await call('list_pages')).pages.length, 15);
  const slug = 'recycled';
  await call('create_page', { slug, title: 'First page' });
  await api('pages', { action: 'delete', slug }, luca);
  const { pages, canPurge } = await api('pages', { action: 'trash' }, luca);
  assert(canPurge && pages[0].slug === slug);
  const saved = pages[0].saved;
  await call('create_page', { slug, title: 'New page' });
  await assert.rejects(
    call('purge_page', { slug, saved, confirm: false }),
    /confirm/i,
  );
  await call('purge_page', { slug, saved, confirm: true });
  assert.equal((await api('pages', { action: 'trash' }, luca)).pages.length, 0);
  assert((await call('list_pages')).pages.some((p) => p.slug === slug));
  await assert.rejects(
    api('pages', { action: 'purge', slug, saved }, luca),
    /409/,
  );
  console.log('PASS page replacement survives discarding its old copy.');
  const page = 'home',
    body = 'Longer version history. '.repeat(300);
  const section = await call('add_section', {
    page,
    kind: 'text',
    heading: 'Testing',
    body,
  });
  const current = await call('get_page', { page });
  await call('update_section', {
    page,
    id: section.id,
    changes: { body: 'Updated' },
    ifVersion: current.version,
    designVersion: current.designVersion,
  });
  const history = audit
    .prepare(
      "SELECT value FROM layout_history WHERE project_id=? AND typeof(value)='blob'",
    )
    .all(luca);
  assert(history.some((row) => unpackHistory(row.value).includes(body)));
  console.log(
    'PASS historical layouts stored compressed and read back exactly.',
  );
  const scratch = await create('Retired project');
  const remote = await link(scratch, 'standard');
  const base64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXs8AAAAASUVORK5CYII=';
  const png = Buffer.from(base64, 'base64');
  const upload = await fetch(origin + '/api/media?name=sample.png', {
    method: 'POST',
    headers: {
      origin,
      'x-prion-project': scratch,
      'content-type': 'application/octet-stream',
    },
    body: png,
  });
  const one = await upload.json();
  assert(upload.ok, JSON.stringify(one));
  const two = await remote.call('upload_media', {
    page,
    name: 'again.png',
    base64,
  });
  assert.notEqual(one.url, two.url);
  const first = await stat(pathFor(one.url), { bigint: true }),
    second = await stat(pathFor(two.url), { bigint: true });
  assert.equal(first.ino, second.ino);
  assert(first.nlink >= 2n);
  await call('add_section', {
    page,
    kind: 'image',
    heading: 'Shared',
    alt: 'Shared image',
    src: two.url,
  });
  const pending = await remote.call('create_project', {
    name: 'Private copy',
    from: 'current',
  });
  const draftPath = path.join(dir, 'website-proposals', 'draft-' + pending.id);
  assert((await stat(draftPath)).isDirectory());
  const retained = await (
    await link(luca, 'standard')
  ).call('start_website_draft', {});
  const other = await create('Trash A');
  const old = await bin(scratch);
  assert(old.canPurge && old.trashToken);
  await api('projects', { action: 'restore', id: scratch });
  await assert.rejects(purge([old]), /409/);
  const fresh = await bin(scratch),
    a = await bin(other);
  assert.notEqual(old.trashToken, fresh.trashToken);
  await assert.rejects(purge([a, old]), /409/);
  assert.equal((await api('projects')).deletedProjects.length, 2);
  const listed = (await call('list_projects')).deletedProjects.find(
    (p) => p.id === scratch,
  );
  assert.equal(listed.trashToken, fresh.trashToken);
  await call('manage_project', {
    action: 'purge',
    id: scratch,
    confirmName: fresh.name,
    trashToken: listed.trashToken,
  });
  await assert.rejects(stat(pathFor(one.url)), { code: 'ENOENT' });
  await assert.rejects(stat(draftPath), { code: 'ENOENT' });
  assert(
    (
      await stat(path.join(dir, 'website-proposals', 'draft-' + retained.id))
    ).isDirectory(),
  );
  assert.deepEqual(await readFile(pathFor(two.url)), png);
  await assert.rejects(remote.call('list_pages'));
  for (const table of [
    'studio_media',
    'layout_history',
    'mcp_links',
    'project_blocks',
  ]) {
    assert.equal(
      audit
        .prepare('SELECT count(*) n FROM ' + table + ' WHERE project_id=?')
        .get(scratch).n,
      0,
    );
  }
  console.log(
    'PASS duplicate uploads, shared media, stale confirmations, atomic batches and MCP purge.',
  );
  await bin(await create('Trash B'));
  await bin(await create('Trash C'));
  browser = await chromium.launch({
    channel: process.platform === 'win32' ? 'msedge' : undefined,
    headless: true,
  });
  const tab = await browser.newPage({ viewport: { width: 1360, height: 910 } });
  tab.setDefaultTimeout(12000);
  await tab.goto(origin + '/workspace');
  await tab.getByRole('button', { name: 'Use Luca', exact: true }).waitFor();
  assert.equal(await tab.locator('.library-template').count(), 1);
  const trash = tab.locator('.library-trash'),
    summary = trash.locator('summary');
  await summary.click();
  await tab.screenshot({
    path: path.resolve('work/project-library-review.png'),
    fullPage: true,
  });
  const del = tab.getByRole('button', {
    name: 'Delete forever Trash A',
    exact: true,
  });
  const dialog = tab.getByRole('dialog');
  await del.click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await del.click();
  await dialog.getByRole('button', { name: 'Delete forever' }).click();
  await del.waitFor({ state: 'detached' });
  await tab.setViewportSize({ width: 390, height: 844 });
  await tab.screenshot({
    path: path.resolve('work/project-library-mobile.png'),
    fullPage: true,
  });
  assert(
    await tab.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await trash.getByRole('button', { name: 'Empty Trash' }).click();
  assert.equal(await dialog.locator('li').count(), 2);
  await dialog.getByRole('button', { name: 'Delete forever' }).click();
  await trash.waitFor({ state: 'detached' });
  assert.equal((await api('projects')).deletedProjects.length, 0);
  assert((await api('projects')).projects.some((p) => p.id === luca));
  console.log(
    'PASS desktop and mobile Luca, Cancel, Delete forever, Empty Trash and active project preservation.',
  );
  await api('pages', { action: 'delete', slug }, luca);
  await tab.setViewportSize({ width: 1360, height: 910 });
  await tab.goto(origin + '/?studio=1&project=' + luca + '&design=1');
  await tab.getByRole('button', { name: 'Pages', exact: true }).first().click();
  const pagesBin = tab
    .locator('.studio-removed-pages')
    .filter({ hasText: 'Page Trash' });
  await pagesBin.locator('summary').click();
  const discard = pagesBin.getByRole('button', {
    name: /Delete saved page forever/,
  });
  await discard.click();
  await pagesBin.getByRole('button', { name: 'Cancel' }).click();
  await discard.click();
  await pagesBin.getByRole('button', { name: 'Delete forever' }).click();
  await pagesBin.waitFor({ state: 'detached' });
  assert.equal((await api('pages', { action: 'trash' }, luca)).pages.length, 0);
  console.log(
    'PASS Page Trash cancellation and permanent deletion in the editor.',
  );
  await browser.close();
  browser = null;
  const removed = await purge([await bin(luca)]);
  assert.equal(removed.cleanupPending, 0);
  await assert.rejects(stat(pathFor(two.url)), { code: 'ENOENT' });
  console.log(
    'PASS shared uploads reclaimed after the last project and its drafts are purged.',
  );
} finally {
  await browser?.close();
  audit.close();
  server.close();
  server.closeAllConnections();
}
