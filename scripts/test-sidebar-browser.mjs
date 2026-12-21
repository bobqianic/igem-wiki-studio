import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from './preview-studio.mjs';
const dir = await mkdtemp(path.resolve('work/sidebar-test-'));
console.log('Fixture:', dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const p = await browser.newPage({ viewport: { width: 1320, height: 820 } });
p.setDefaultTimeout(11000);
const errors = [];
p.on('pageerror', (e) => {
  errors.push(e.message);
  console.log('page error', e.message.slice(0, 130));
});
const btn = (name, root = p) => root.getByRole('button', { name, exact: true });
const shot = (name) => p.screenshot({ path: path.join(dir, name + '.png') });
try {
  const { id } = await (
    await p.request.post(origin + '/api/projects', {
      headers: { origin },
      data: { action: 'create', templateId: 'regelerate', name: 'Brief test' },
    })
  ).json();
  assert.ok(id);
  const address = origin + '/?studio=1&project=' + id;
  const frame = p.frameLocator('iframe[title="Website canvas"]');
  const head = frame.locator('h1').first();
  await p.goto(address);
  await head.waitFor();
  await p.waitForTimeout(600);

  const tick = frame.locator('.notebook-section-tick');
  const title = p.getByLabel('Sidebar title', { exact: true });
  const preview = p.locator('.index-form textarea');
  const saved = async () => {
    await p.waitForTimeout(1200);
    await p
      .locator('.studio-topbar button')
      .filter({ hasText: 'Saved' })
      .waitFor();
  };
  const editPage = async () => {
    await btn('Edit').click();
    await p.locator('.unified-design').waitFor();
    await p.waitForTimeout(500);
  };
  await editPage();
  await head.click({ position: { x: 15, y: 11 } });
  await p.locator('.unified-design textarea').first().waitFor();
  await shot('element');
  await p.getByText('Advanced settings', { exact: true }).click();
  await p.locator('details.section-settings > summary').click();
  await p
    .locator('.section-settings [data-design-group="advanced"] > summary')
    .click();
  await p.locator('.section-settings .studio-properties').waitFor();
  await shot('section');
  const layerOrder = p.locator('.section-settings #studio-property-zIndex');
  await layerOrder.fill('3');
  await layerOrder.blur();
  await saved();
  await p
    .locator('.unified-design .ds-scroll textarea')
    .first()
    .fill('Unified inspector test');
  await frame
    .getByText('Unified inspector test', { exact: true })
    .first()
    .waitFor();
  assert.equal(await btn('Review changes').count(), 0);
  await p.locator('.studio-topbar').getByText('Saved', { exact: true }).waitFor();
  await p.reload();
  await frame
    .getByText('Unified inspector test', { exact: true })
    .first()
    .waitFor();
  await editPage();
  await head.click({ position: { x: 15, y: 11 } });
  await p.getByText('Advanced settings', { exact: true }).click();
  await p.locator('details.section-settings > summary').click();
  await p
    .locator('.section-settings [data-design-group="advanced"] > summary')
    .click();
  assert.equal(await layerOrder.inputValue(), '3');
  await tick.nth(1).waitFor();
  const key = await tick.nth(1).getAttribute('data-index-key');
  const original = await tick.nth(1).getAttribute('aria-label');
  const count = await tick.count();
  await tick.nth(1).click();
  await title.waitFor();
  assert.equal(await title.inputValue(), original);
  await title.fill('My sidebar link');
  await preview.fill('A custom preview <safe> & text.');
  const custom = frame.locator(
    '[data-index-key="' + key + '"][aria-label="My sidebar link"]',
  );
  await custom.waitFor();
  await btn('Move entry up').click();
  await saved();
  assert.equal(await tick.first().getAttribute('data-index-key'), key);
  await custom.hover();
  await frame
    .getByText('A custom preview <safe> & text.', { exact: true })
    .waitFor();
  await shot('sidebar');
  await btn('Hide My sidebar link').click();
  await custom.waitFor({ state: 'detached' });
  assert.equal(await tick.count(), count - 1);
  await btn('Show My sidebar link').click();
  await custom.waitFor();
  await p.getByLabel('Show sidebar on this page').uncheck();
  await tick.first().waitFor({ state: 'hidden' });
  await p.getByLabel('Show sidebar on this page').check();
  await custom.waitFor();
  await saved();
  await p.reload();
  await custom.waitFor();
  await btn('Preview').click();
  await custom.waitFor();
  await custom.click();
  await p.waitForTimeout(360);
  assert.equal(await custom.getAttribute('aria-current'), 'location');
  await editPage();
  await btn('Sidebar').click();
  await p
    .locator('.index-row')
    .filter({ hasText: 'My sidebar link' })
    .locator('button')
    .first()
    .click();
  assert.equal(await preview.inputValue(), 'A custom preview <safe> & text.');
  await btn('Use page text').click();
  await btn('Use page order').click();
  await saved();
  assert.equal(await tick.nth(1).getAttribute('aria-label'), original);
  await p.locator('.nb-pages').click();
  await p.getByRole('option', { name: 'Description', exact: true }).click();
  const link = frame.locator('.wiki-page-index a[data-index-key]').first();
  await frame.locator('.wiki-page-index').waitFor();
  await btn('Sidebar').click();
  await p.getByRole('combobox', { name: 'Add section link' }).click();
  await p
    .getByRole('listbox', { name: 'Add section link' })
    .getByRole('option')
    .first()
    .click();
  await link.waitFor();
  await btn('Properties').click();
  await link.click();
  await title.fill('Article index link');
  await preview.fill('Article index hint');
  await frame
    .locator('.wiki-page-index a[aria-label="Article index link"]')
    .waitFor();
  await saved();
  await shot('contents');
  await p.setViewportSize({ width: 390, height: 790 });
  await shot('mobile');
  assert.deepEqual(errors, []);
  console.log(
    'Passed unified controls, sidebar editing, visibility, order, saved previews, navigation and reset.',
  );
} catch (e) {
  await shot('failure');
  console.log((await p.locator('body').innerText()).slice(0, 400));
  throw e;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
