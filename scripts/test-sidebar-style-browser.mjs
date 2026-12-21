import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from './preview-studio.mjs';
const dir = await mkdtemp(path.resolve('work/style-test-'));
console.log('Fixture:', dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ channel: process.platform==='win32'?'msedge':undefined, headless: true });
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

  await p.locator('.studio-site-style > summary').click();
  const swatches = p.locator('.ds-swatch:has([type=color]) input');
  await swatches.first().waitFor();
  assert.equal(await swatches.count(), 8);
  assert.ok(
    await swatches.evaluateAll((nodes) =>
      nodes.every(
        (n) => getComputedStyle(n).backgroundColor === 'rgb(255, 255, 255)',
      ),
    ),
  );
  await shot('colors');
  await tick.first().waitFor();
  const labels = await tick.evaluateAll((nodes) =>
    nodes.map((n) => n.getAttribute('aria-label')),
  );
  const visual = frame.locator('svg#assembly-diagram');
  await visual.locator('g').first().waitFor({ state: 'attached' });
  const drawing = await visual.elementHandle();
  await btn('Sidebar').click();
  await btn('This page').click();
  await btn('Card').click();
  const nav = frame.locator('.wiki-page-index');
  const card = frame.locator('[data-index-style=card]');
  const links = nav.locator('a[data-index-key]');
  const toggle = nav.getByRole('button');
  await card.waitFor();
  await links.first().waitFor();
  await saved();
  await shot('card');
  assert.ok(
    await drawing.evaluate(
      (svg) => svg.isConnected && !!svg.querySelector('g'),
    ),
    'Changing index style preserves animated content',
  );
  assert.deepEqual(
    await links.evaluateAll((nodes) =>
      nodes.map((n) => n.getAttribute('aria-label')),
    ),
    labels,
  );
  assert.equal(await tick.count(), 0);
  assert.equal(await nav.getAttribute('data-collapsed'), 'false');
  assert.equal(
    await nav.evaluate((n) => getComputedStyle(n).backgroundColor),
    'rgb(255, 255, 255)',
  );
  await toggle.click();
  await frame
    .locator('[data-collapsed=true] .wiki-page-index-marker')
    .first()
    .waitFor();
  await links.nth(5).hover();
  await nav.locator('.wiki-page-index-tip').waitFor();
  await shot('compact');
  await toggle.click();
  await p.getByRole('combobox', { name: 'Start with', exact: true }).click();
  await p.getByRole('option', { name: 'Compact', exact: true }).click();
  await frame
    .locator('[data-collapsed=true] .wiki-page-index-marker')
    .first()
    .waitFor();
  await p.getByRole('combobox', { name: 'Position', exact: true }).click();
  await p.getByRole('option', { name: 'Right', exact: true }).click();
  await p.getByText('Customize style', { exact: true }).click();
  await p.getByLabel('Panel heading').fill('Explore this page');
  await p.getByLabel('Show numbers').uncheck();
  await p.getByRole('combobox', { name: 'Markers', exact: true }).click();
  await p.getByRole('option', { name: 'Dots', exact: true }).click();
  await p
    .getByRole('combobox', { name: 'Compact preview', exact: true })
    .click();
  await p.getByRole('option', { name: 'Title only', exact: true }).click();
  await p.getByRole('button', { name: /Sidebar active link:/i }).click();
  const hex = p.getByLabel('Sidebar active link hex code');
  await hex.fill('#165E58');
  await hex.press('Enter');
  await hex.press('Escape');
  await saved();
  await links.nth(2).hover();
  await nav.locator('.wiki-page-index-tip').waitFor();
  assert.equal(await nav.locator('.wiki-page-index-tip span').count(), 0);
  assert.equal(
    await nav.evaluate((n) =>
      getComputedStyle(n)
        .getPropertyValue('--sidebar-active')
        .trim()
        .toLowerCase(),
    ),
    '#165e58',
  );
  await shot('custom');
  await p.reload();
  await card.waitFor();
  await links.first().waitFor();
  assert.equal(await nav.getAttribute('data-collapsed'), 'true');
  assert.equal(await nav.getAttribute('data-markers'), 'dots');
  await btn('Preview').click();
  await toggle.click();
  await nav.getByText('Explore this page', { exact: true }).waitFor();
  assert.equal(
    await nav.locator('.wiki-page-index-number').first().isVisible(),
    false,
  );
  await editPage();
  await btn('Sidebar').click();
  await btn('Minimal').click();
  await frame.locator('[data-index-style=minimal]').waitFor();
  await p.getByRole('combobox', { name: 'Start with', exact: true }).click();
  await p.getByRole('option', { name: 'Expanded', exact: true }).click();
  await saved();
  await shot('minimal');
  assert.equal(
    await nav.evaluate((n) => getComputedStyle(n).backgroundColor),
    'rgba(0, 0, 0, 0)',
  );
  await p.setViewportSize({ width: 390, height: 800 });
  await frame
    .locator('[data-index-mobile=true] [data-collapsed=true]')
    .waitFor();
  await shot('mobile');
  await p.setViewportSize({ width: 1320, height: 820 });
  await btn('Template').click();
  await tick.first().waitFor();
  await saved();
  assert.deepEqual(
    await tick.evaluateAll((nodes) =>
      nodes.map((n) => n.getAttribute('aria-label')),
    ),
    labels,
  );
  assert.equal(await nav.count(), 0);
  // A previously customized page can opt back in without changing its links.
  const scope = btn('Site default');
  assert.equal(await scope.getAttribute('aria-pressed'), 'false');
  await scope.click();
  await saved();
  const publish = async () => {
    await p.locator('.studio-topbar').getByText('Saved', { exact: true }).waitFor();
    await scope.waitFor();
  };
  const navigate = async (name) => {
    await p.locator('.nb-pages').click();
    await p.getByRole('option', { name, exact: true }).click();
    await p.waitForTimeout(600);
    await btn('Sidebar').click();
    await scope.waitFor();
  };
  await p.setViewportSize({ width: 1035, height: 850 });
  await btn('Card').click();
  await card.waitFor();
  await shot('site-draft');
  await publish();
  await shot('site');
  await p.reload();
  await card.waitFor();
  await editPage();
  await navigate('Description');
  await card.waitFor({ state: 'attached' });
  assert.equal(
    await card.isVisible(),
    false,
    'Do not reserve space for a page with no headings',
  );
  await p.getByRole('combobox', { name: 'Add section link' }).click();
  await p
    .getByRole('listbox', { name: 'Add section link' })
    .getByRole('option')
    .first()
    .click();
  await card.waitFor();
  await saved();
  assert.equal(await scope.getAttribute('aria-pressed'), 'true');
  await btn('This page').click();
  await btn('Minimal').click();
  const minimal = frame.locator('[data-index-style=minimal]');
  await minimal.waitFor();
  await saved();
  await btn('Copy style to site default').click();
  await publish();
  assert.equal(await scope.getAttribute('aria-pressed'), 'false');
  const show = p.getByRole('switch', { name: 'Show sidebar on this page' });
  assert.equal(await show.getAttribute('aria-checked'), 'true');
  await show.press('Space');
  assert.equal(await show.getAttribute('aria-checked'), 'false');
  await minimal.waitFor({ state: 'hidden' });
  const settings = p.locator('fieldset.index-settings');
  assert.ok(
    await settings.evaluate(
      (s) =>
        s.inert &&
        [...s.querySelectorAll('button, input, select, textarea')].every((n) =>
          n.matches(':disabled'),
        ),
    ),
  );
  await shot('disabled');
  await saved();
  await show.check();
  await minimal.waitFor();
  await saved();
  await navigate('Home');
  await minimal.waitFor();
  await btn('Card').click();
  await card.waitFor();
  await p.getByRole('combobox', { name: 'Position', exact: true }).click();
  await p.getByRole('option', { name: 'Right', exact: true }).click();
  await publish();
  await navigate('Description');
  await minimal.waitFor();
  assert.equal(await scope.getAttribute('aria-pressed'), 'false');
  await scope.click();
  await frame
    .locator('[data-index-side=right] [data-index-style=card]')
    .waitFor();
  await saved();
  await shot('inherit');
  await btn('This page').click();
  await btn('Template').click();
  await card.waitFor({ state: 'detached' });
  await saved();
  await p.reload();
  await nav.waitFor();
  assert.equal(await nav.getAttribute('data-index-style'), null);
  assert.deepEqual(errors, []);
  console.log(
    'Passed white color controls, card and minimal styles, compact previews, persistent settings, responsive layout, site inheritance, page overrides, disabling and template reset.',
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
