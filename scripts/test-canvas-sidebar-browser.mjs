import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
import {
  newNode,
  emptyLayout,
  sectionAnchor,
  sidebarPlan,
} from '../selfhost-dist/server/shared.mjs';

const dir = await mkdtemp(path.resolve('work/chapter-test-'));
console.log(dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  headless: true,
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 880 },
  reducedMotion: 'reduce',
});
page.setDefaultTimeout(12500);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (e) => {
  if (e.type() === 'error' && !e.text().includes('Failed to load resource'))
    console.log(e.text().slice(0, 120));
});
const shot = (name) => page.screenshot({ path: path.join(dir, name + '.png') });
const btn = (name) => page.getByRole('button', { name, exact: true });
const sample = process.argv[2];
try {
  const studio = studioFixture(origin);
  const id = await studio.project('blank');
  const owner = await studio.link(id, 'standard');
  const get = () => owner.call('get_page', { page: 'home' });
  const set = async (opts) =>
    owner.call('set_page_sidebar', {
      page: 'home',
      ifVersion: (await get()).version,
      enabled: true,
      ...opts,
    });
  const nodes = [
    {
      ...newNode('mainnav', 'section', ''),
      name: 'Main navigation',
      behavior: 'navigation',
    },
    {
      ...newNode('contact', 'button', ''),
      parentId: 'mainnav',
      linkLabel: 'Home',
      linkTo: '/',
    },
    {
      ...newNode('jump', 'section', ''),
      name: 'Chapter list',
      behavior: 'navigation',
    },
  ];
  for (let i = 0; i < 12; i++) {
    nodes.push({
      ...newNode('button' + i, 'button', ''),
      parentId: 'jump',
      linkLabel: 'Chapter ' + i,
      linkTo: '#' + sectionAnchor('block' + i),
    });
    nodes.push({
      ...newNode('block' + i, 'section', ''),
      name: 'Scene ' + i,
      minHeight: 450,
    });
  }
  const layout = {
    ...emptyLayout,
    sidebar: false,
    pageIndex: { visible: false },
    nodes,
    order: nodes.map((n) => n.id),
  };
  assert.equal(sidebarPlan(layout, true).menus.length, 1);
  const mixed = structuredClone(layout);
  mixed.nodes[3].linkTo = '/#section-block0';
  assert.equal(sidebarPlan(mixed, true).menus.length, 1);
  assert.equal(sidebarPlan(mixed, true, undefined, 'results').menus.length, 0);
  mixed.nodes[3].linkTo = '/results/#section-block0';
  assert.equal(sidebarPlan(mixed, true, undefined, 'results').menus.length, 1);
  mixed.nodes[3].linkTo = '/about#section-block0';
  assert.equal(sidebarPlan(mixed, true).menus.length, 0);
  mixed.nodes[3].linkTo = '/contact';
  assert.equal(sidebarPlan(mixed, true).menus.length, 0);
  const data = sample
    ? JSON.parse(await readFile(sample, 'utf8'))
    : { 'layout:home': JSON.stringify(layout) };
  const initial = JSON.parse(data['layout:home']);
  const rows = (await studio.api('content', null, id)).rows;
  const record = rows.find((r) => r.id === 'layout:home');
  await studio.api(
    'content',
    { id: record.id, version: record.version, value: data[record.id] },
    id,
  );
  if (sample) {
    const files = new Set(
      initial.nodes
        .map((n) => n.src?.match(/^\/api\/media\/([\w.-]+)$/)?.[1])
        .filter(Boolean),
    );
    await page.route(/\/(api|mcp)\/media\//, (route) => {
      const filename = path.basename(new URL(route.request().url()).pathname);
      return files.has(filename)
        ? route.fulfill({
            path: path.resolve('work/team-demo-data/media', filename),
          })
        : route.continue();
    });
  }
  const initialPage = await get();
  assert.equal(initialPage.pageIndex.menus.length, 1);
  const menu = initialPage.pageIndex.menus[0];
  const expected = menu.links.map((link) => link.label);
  assert.equal(expected.length, 12);
  console.log(
    'Detected',
    menu.name,
    expected.length,
    initial.nodes.length,
    'nodes',
  );
  await assert.rejects(set({ navigationId: 'not-a-menu' }), /chapter menu/i);
  const editor = origin + '/?studio=1&design=1&project=' + id;
  await page.goto(editor);
  const canvas = page.frameLocator('iframe[title="Website canvas"]');
  const original = canvas.locator('[data-layer-id="' + menu.id + '"]');
  await original.waitFor({ state: 'attached' });
  const width = () =>
    canvas.locator('.page-canvas').evaluate((el) => el.clientWidth);
  const before = await width();
  await btn('Sidebar').click();
  await btn('Customize sidebar').waitFor();
  await shot('found');
  await btn('Customize sidebar').click();
  const index = canvas.locator('.wiki-page-index');
  const labels = (root) =>
    root
      .locator('.wiki-page-index [data-index-key]')
      .evaluateAll((rows) => rows.map((el) => el.getAttribute('aria-label')));
  await index.locator('a').last().waitFor();
  await original.waitFor({ state: 'detached' });
  assert.deepEqual(await labels(canvas), expected);
  assert.equal(await width(), before);
  await shot('bound');
  const choose = async (name, label) => {
    await page.getByRole('combobox', { name, exact: true }).click();
    await page.getByRole('option', { name: label, exact: true }).click();
  };
  await choose('Sidebar links', 'Page sections');
  await index
    .getByRole('link', {
      name: initialPage.pageIndex.sectionLinks[0].label,
      exact: true,
    })
    .waitFor();
  await choose('Sidebar links', menu.name + ' · ' + menu.links.length);
  await index.getByRole('link', { name: expected[0], exact: true }).waitFor();
  await page.getByText('Customize style', { exact: true }).click();
  await choose('Sidebar layout', 'Side column');
  await canvas.locator('[data-index-overlay]').waitFor({ state: 'detached' });
  assert.ok((await width()) < before);
  await choose('Sidebar layout', 'Floating');
  await canvas.locator('[data-index-overlay]').waitFor();
  assert.equal(await width(), before);
  await page.getByText('Customize style', { exact: true }).click();
  await index.getByRole('button').click();
  assert.equal(await width(), before);
  await shot('expanded');
  await page.locator('.index-row button:first-child').nth(1).click();
  await page
    .getByLabel('Sidebar title', { exact: true })
    .fill('Edited chapter');
  await btn('Move entry up').click();
  await canvas
    .locator('[data-index-key][aria-label="Edited chapter"]')
    .waitFor();
  assert.equal((await labels(canvas))[0], 'Edited chapter');
  const show = page.getByRole('switch', { name: 'Show sidebar on this page' });
  await show.click();
  await index.waitFor({ state: 'hidden' });
  assert.equal(await original.count(), 0);
  await show.click();
  await index.waitFor();
  await btn('Restore original menu').click();
  await original.waitFor({ state: 'attached' });
  assert.equal(await index.count(), 0);
  await page.waitForFunction(() =>
    document.querySelector('.studio-topbar')?.innerText.includes('Saved'),
  );
  await page.goto('about:blank');
  const edited = await get();
  assert.equal(edited.pageIndex.settings.items[0].label, 'Edited chapter');
  assert.equal(edited.pageIndex.navigationId, undefined);
  await set({
    source: 'menu',
    items: [],
    order: [],
    appearance: {
      preset: 'card',
      markers: 'hexagons',
      placement: 'overlay',
      start: 'compact',
      side: 'right',
      title: 'Chapters',
      color: '#184637',
      accent: '#ac6409',
      background: '#fffcf4',
    },
  });
  assert.equal((await get()).pageIndex.navigationId, menu.id);
  const url = new URL(
    (await owner.call('get_preview_url', { page: 'home' })).url,
  );
  const preview = async () => {
    await page.goto(origin + url.pathname + url.search);
    await page
      .locator('.wiki-page-index a')
      .last()
      .waitFor({ state: 'attached' });
  };
  await preview();
  assert.deepEqual(await labels(page), expected);
  for (const w of [1440, 820, 390]) {
    await page.setViewportSize({ width: w, height: 850 });
    await page.locator('[data-index-mobile="' + (w < 600) + '"]').waitFor();
    await page.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        ),
    );
    const toggle = page.locator('.wiki-page-index button');
    const panel = page.locator('.wiki-page-index');
    const rect = await panel.boundingBox();
    assert.ok(rect.x >= 0 && rect.x + rect.width <= w + 1);
    assert.ok(
      rect.y > 75 && rect.y + rect.height <= 850,
      'overlay leaves header clear at ' + w,
    );
    const canvasWidth = await page
      .locator('.page-canvas')
      .evaluate((n) => n.clientWidth);
    await shot('preview-' + w);
    if ((await toggle.getAttribute('aria-expanded')) === 'false')
      await toggle.click();
    await shot('open-' + w);
    assert.equal(
      await page.locator('.page-canvas').evaluate((n) => n.clientWidth),
      canvasWidth,
    );
    await panel.locator('a').nth(4).click();
    await page.waitForFunction(
      (key) => location.hash === '#section-' + key,
      menu.links[4].key.slice(8),
    );
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(
      await panel.locator('a[aria-current]').getAttribute('data-index-key'),
      menu.links[4].key,
    );
    const y = await page.evaluate(
      () =>
        document.getElementById(location.hash.slice(1)).getBoundingClientRect()
          .top,
    );
    assert.ok(y > -2 && y < 175, 'jump landed at ' + y);
    await shot('jump-' + w);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  }
  await set({ source: 'sections', order: [], items: [] });
  await preview();
  assert.deepEqual(
    await labels(page),
    (await get()).pageIndex.sectionLinks.map((x) => x.label),
  );
  await set({
    source: 'manual',
    items: [{ key: menu.links[0].key, label: 'Only this chapter' }],
  });
  await preview();
  assert.deepEqual(await labels(page), ['Only this chapter']);
  if (!sample) {
    const download = new URL((await owner.call('export_website')).url);
    const response = await fetch(origin + download.pathname + download.search);
    assert.equal(response.status, 200);
    assert.equal(
      Buffer.from(await response.arrayBuffer())
        .subarray(0, 2)
        .toString(),
      'PK',
    );
  }
  await set({ enabled: false, navigationId: null });
  const final = JSON.parse(
    (await studio.api('content', null, id)).rows.find((r) => r.id === record.id)
      .value,
  );
  assert.deepEqual(final.nodes, initial.nodes);
  assert.equal(final.customCss, initial.customCss);
  assert.deepEqual(errors, []);
  console.log(
    'PASS menu detection, isolated UI editing, original restoration, MCP sources, desktop/tablet/mobile target links and preserved canvas.',
  );
} catch (e) {
  await shot('failure');
  console.log('Page errors', errors.slice(0, 3));
  throw e;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
