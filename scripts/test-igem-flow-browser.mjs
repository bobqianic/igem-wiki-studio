import { openProjectDownloads } from './open-project-downloads.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, open } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';

const dir = await mkdtemp(path.resolve('work/igem-flow-'));
console.log('Fixture', dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const { project } = studioFixture(origin);
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  headless: true,
});
const tab = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  serviceWorkers: 'block',
});
tab.setDefaultTimeout(12000);
const errors = [];
tab.on('pageerror', (error) => errors.push(error.message));
await tab.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
const panel = tab.getByRole('dialog');
const button = (name) => tab.getByRole('button', { name, exact: true });
const team = panel.getByLabel('Wiki URL or team name');
const prepare = button('Prepare wiki files');
const shot = async (name) => {
  await tab.waitForTimeout(300);
  await tab.screenshot({ path: path.join(dir, name + '.png') });
  assert(
    await panel.evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth + 1 &&
        el.scrollHeight <= el.clientHeight + 1 &&
        el.getBoundingClientRect().bottom <= innerHeight + 1,
    ),
    'dialog fits ' + name,
  );
};
const download = async (el, name) => {
  const [item] = await Promise.all([tab.waitForEvent('download'), el.click()]);
  assert.equal(await item.failure(), null);
  const file = await open(await item.path(), 'r');
  try {
    const h = Buffer.alloc(2);
    await file.read(h, 0, 2, 0);
    assert.equal(h.toString(), 'PK', name);
    console.log('ZIP', name, (await file.stat()).size);
  } finally {
    await file.close();
  }
};
try {
  const second = await project('blank');
  const id = await project('regelerate');
  const targets = [];
  tab.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/export/') || url.pathname === '/api/website')
      targets.push(request.headers()['x-prion-project'] || url.searchParams.get('project'));
  });
  const visits = [];
  tab.on('request', (r) => {
    if (r.url().endsWith('/api/website') && r.method() === 'POST')
      visits.push(r.postDataJSON().name);
  });
  await openProjectDownloads(tab, origin, id, async (item) => {
    await tab.waitForTimeout(250);
    await tab.getByRole('menu').screenshot({ path: path.join(dir, 'menu.png') });
    assert.equal(await item.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true);
  });
  assert.match(await panel.innerText(), /Parity regelerate/);
  await panel.getByText(/of 5 MiB/).waitFor();
  assert.equal(await panel.locator('meter, [role=progressbar]').count(), 0);
  assert.equal(await prepare.isDisabled(), true);
  assert.doesNotMatch(
    await panel.innerText(),
    /\d{4}\.igem\.wiki|Check website|Build preview|No live version/,
  );
  await team.fill('bad team');
  assert.equal(await prepare.isDisabled(), true);
  await team.fill('https://2028.igem.wiki/sample-team/');
  assert.equal(await team.inputValue(), 'sample-team');
  assert.equal(await panel.getByLabel('Year', {exact:true}).inputValue(), '2028');
  await team.blur();
  await shot('wiki');
  await tab.setViewportSize({ width: 390, height: 812 });
  await shot('phone');
  await panel.getByText('Award pages', { exact: false }).first().click();
  await panel.getByLabel('Hardware', { exact: true }).check();
  await prepare.click();
  await panel
    .getByRole('alert')
    .filter({ hasText: '/sample-team/hardware' })
    .waitFor({ timeout: 25000 });
  await tab.setViewportSize({ width: 1440, height: 900 });
  await panel.getByText('Award pages', { exact: false }).first().click();
  await panel.getByLabel('Hardware', { exact: true }).uncheck();
  await panel.getByLabel('Education', { exact: true }).check();
  // Inject a single intermediate event to exercise the count UI even on a fast local server.
  // All ZIP preparation, validation, final status and downloads use the original server.
  await tab.route(
    '**/api/export/jobs/*',
    (r) =>
      r.fulfill({
        json: {
          state: 'preparing',
          message: 'Checking images and documents…',
          completed: 7,
          total: 12,
        },
      }),
    { times: 1 },
  );
  await prepare.click();
  const track = panel.getByRole('progressbar');
  await track.waitFor();
  assert.equal(await track.getAttribute('aria-valuenow'), '7');
  assert.equal(await track.getAttribute('aria-valuemax'), '12');
  await shot('progress');
  await panel
    .getByText('Wiki files ready', { exact: true })
    .waitFor({ timeout: 45000 });
  assert.doesNotMatch(
    await panel.locator('.wiki-bundles').innerText(),
    /[0-9] MB/,
  );
  assert.equal(await panel.locator('a[href="https://gitlab.igem.org/2028/sample-team"]').count(),1);
  await shot('ready');
  await tab.setViewportSize({ width: 390, height: 760 });
  await shot('ready-phone');
  for (const key of ['Website source', 'Images & files']) {
    await download(
      panel.getByRole('link', { name: 'Download ' + key + ' ZIP' }),
      key,
    );
  }
  await download(
    panel.getByRole('link', { name: 'Download upload helper' }),
    'helper',
  );
  assert(
    !visits.includes('prepare_website_release') &&
      !visits.includes('check_website'),
  );
  await tab.keyboard.press('Escape');
  await panel.waitFor({ state: 'hidden' });
  await tab.setViewportSize({ width: 1440, height: 900 });
  await openProjectDownloads(tab, origin, id);
  assert.equal(await team.inputValue(), 'sample-team');
  assert.equal(await panel.getByLabel('Year', {exact:true}).inputValue(), '2028');
  await button('Portable website').click();
  await download(button('Download website ZIP'), 'portable');
  await button('iGEM wiki').click();
  await team.waitFor();
  assert(targets.length >= 6);
  assert(targets.every(target => target === id), 'All downloads use the selected project: ' + targets);
  await tab.keyboard.press('Escape');
  await tab.setViewportSize({ width: 390, height: 820 });
  await openProjectDownloads(tab, origin, second);
  assert.match(await panel.innerText(), /Parity blank/);
  assert.equal(await team.inputValue(), '');
  assert.deepEqual(errors, []);
  console.log(
    'PASS iGEM first, desktop and phone, award errors, progress, project isolation, ZIPs, helper, portable download.',
  );
} catch (error) {
  console.error((await tab.locator('body').innerText()).slice(-620), errors);
  await tab.screenshot({ path: path.join(dir, 'failure.png') });
  throw error;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
