import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { temporaryWorkspace } from './test-scratch.mjs';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';

const dir = await temporaryWorkspace('empty-workspace');
let server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const { api } = studioFixture(origin);
const closeServer = () =>
  new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
const button = (root, name) => root.getByRole('button', { name, exact: true });
let browser;
try {
  browser = await chromium.launch({
    channel: process.platform === 'win32' ? 'msedge' : undefined,
    headless: true,
  });
  const errors = [];
  async function openLibrary(route, width = 1280) {
    // Each visit uses a clean browser cache, including after the last deletion.
    const tab = await browser.newPage({ viewport: { width, height: 860 } });
    tab.setDefaultTimeout(12000);
    await tab.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
    tab.on('pageerror', (e) => errors.push(e.message));
    tab.on('response', (r) => {
      const url = new URL(r.url());
      if (
        url.origin === origin &&
        r.status() >= 400 &&
        /^\/(assets|templates)\//.test(url.pathname)
      )
        errors.push(url.pathname);
    });
    await tab.goto(origin + route);
    await button(tab, 'Create template').waitFor();
    await tab
      .getByRole('button', { name: 'Use Luca', exact: true })
      .locator('img')
      .evaluate((img) => img.decode());
    assert(
      await tab.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    return tab;
  }
  async function makeTemplate(tab, base, name, pages = []) {
    await button(tab, 'Create template').click();
    const dialog = tab.getByRole('dialog');
    await dialog.getByLabel('Template name', { exact: true }).fill(name);
    const start = dialog.getByRole('combobox', { name: 'Starting design' });
    assert.equal(await start.innerText(), 'New design');
    if (base !== 'New design') {
      await start.click();
      await tab.getByRole('option').filter({ hasText: base }).click();
    }
    for (const [i, title] of pages.entries()) {
      await button(dialog, 'Add page').click();
      await dialog.getByLabel('Page ' + (i + 2) + ' title').fill(title);
    }
    await tab.screenshot({
      path: path.resolve('work/workspace-template-' + base + '.png'),
    });
    await button(dialog, 'Create template').click();
    await dialog.waitFor({ state: 'detached' });
    await button(tab, 'Use ' + name).waitFor();
  }
  const read = () => api('projects');
  const blank = await openLibrary('/workspace');
  await blank.screenshot({ path: path.resolve('work/workspace-clean.png') });
  await makeTemplate(blank, 'New design', 'My reusable layout');
  await makeTemplate(blank, 'Luca', 'Team wiki');
  let listing = await read();
  assert.equal(listing.projects.length, 0);
  assert.equal(
    listing.teamTemplates.find((t) => t.name === 'Team wiki').pageCount,
    15,
  );
  assert.equal(
    listing.teamTemplates.find((t) => t.name === 'My reusable layout')
      .pageCount,
    1,
  );
  const save = (fields) =>
    api('projects', {
      action: 'team-template',
      operation: 'create',
      ...fields,
    });
  await assert.rejects(save({ name: 'team wiki', starter: 'blank' }), /409/);
  await assert.rejects(save({ name: 'Unsupported', starter: 'swiss' }), /400/);
  await button(blank, 'Use Team wiki').click();
  await blank.locator('#library-project-name').fill('Template example');
  await button(blank, 'Create & open editor').click();
  await blank.waitForURL(/studio=1&project=/);
  const id = new URL(blank.url()).searchParams.get('project');
  await blank
    .frameLocator('iframe[title="Website canvas"]')
    .locator('main')
    .first()
    .waitFor();
  assert(
    (await read()).projects.some((p) => p.id === id && p.templateId === 'luca'),
  );
  await blank.close();
  const desktop = await openLibrary('/workspace');
  await makeTemplate(desktop, 'Template example', 'Reusable example');
  listing = await read();
  assert.equal(
    listing.teamTemplates.find((t) => t.name === 'Reusable example').pageCount,
    15,
  );
  assert.equal(listing.projects.length, 1);
  await assert.rejects(
    save({ name: 'Ambiguous', starter: 'blank', projectId: id }),
    /400/,
  );
  await desktop.close();
  console.log(
    'PASS template creation from Blank, Luca and a project, independent creation, invalid and duplicate rejection.',
  );
  const trash = await api('projects', { action: 'delete', id });
  assert.equal(trash.projects.length, 0);
  const phone = await openLibrary('/', 390);
  await phone.screenshot({
    path: path.resolve('work/workspace-templates-mobile.png'),
    fullPage: true,
  });
  await phone.locator('.library-trash summary').click();
  await button(phone, 'Restore project Template example').click();
  await phone
    .getByRole('link', { name: 'Template example', exact: true })
    .waitFor();
  await phone.close();
  const { deletedProjects } = await api('projects', { action: 'delete', id });
  await api('projects', { action: 'purge', targets: deletedProjects });
  const port = server.address().port;
  await closeServer();
  server = await localEditor(port, dir);
  const reopened = await openLibrary('/workspace', 360);
  assert.equal((await read()).projects.length, 0);
  assert.equal((await read()).teamTemplates.length, 4);
  await button(reopened, 'Use My reusable layout').waitFor();
  await button(reopened, 'Create template').click();
  const dialog = reopened.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Starting design' }).click();
  assert.equal(
    await reopened
      .getByRole('option')
      .filter({ hasText: 'Template example' })
      .count(),
    0,
  );
  await reopened.getByRole('option', { name: /Luca/ }).click();
  assert(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
  await button(dialog, 'Cancel').click();
  await makeTemplate(reopened, 'Team wiki', 'Independent copy');
  await makeTemplate(reopened, 'New design', 'My structure', [
    'Our team',
    'Research',
  ]);
  const custom = (await read()).teamTemplates;
  assert.equal(custom.find((t) => t.name === 'Independent copy').pageCount, 15);
  assert.equal(custom.find((t) => t.name === 'My structure').pageCount, 3);
  assert.equal((await read()).projects.length, 0);
  await button(reopened, 'Delete template Team wiki').click();
  await button(dialog, 'Cancel').click();
  await button(reopened, 'Delete template Team wiki').click();
  assert(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
  await button(dialog, 'Delete permanently').click();
  await dialog.waitFor({ state: 'detached' });
  assert.equal(await button(reopened, 'Use Team wiki').count(), 0);
  await button(reopened, 'Use Independent copy').waitFor();
  await button(reopened, 'Manage My structure').click();
  await button(dialog, 'Archive').click();
  await dialog.waitFor({ state: 'detached' });
  await reopened
    .locator('summary')
    .filter({ hasText: 'Archived templates' })
    .click();
  await button(reopened, 'Delete template My structure').click();
  await button(dialog, 'Delete permanently').click();
  await dialog.waitFor({ state: 'detached' });
  assert.equal((await read()).archivedTemplates.length, 0);
  console.log(
    'PASS mobile custom pages, independent template copies, cancelled, active and archived deletion without projects.',
  );
  const resources = await reopened.evaluate(() =>
    [...document.querySelectorAll('script[src],link[href]')].map(
      (e) => e.src || e.href,
    ),
  );
  for (const url of resources.filter(
    (s) =>
      s.startsWith(origin + '/assets/') || s.startsWith(origin + '/templates/'),
  )) {
    assert.equal((await fetch(url, { method: 'HEAD' })).status, 200, url);
  }
  assert.equal(
    (
      await fetch(origin + '/api/content', {
        headers: { 'x-prion-project': id },
      })
    ).status,
    404,
  );
  assert.equal(
    (await fetch(origin + '/assets/missing-test-file.js')).status,
    404,
  );
  assert.deepEqual(errors, []);
  console.log(
    'PASS clean cache at / and /workspace, last project in Trash, mobile restore, purge, restart, stale project rejection.',
  );
} finally {
  await browser?.close();
  await closeServer();
}
