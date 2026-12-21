import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from '../scripts/preview-studio.mjs';
import { studioFixture } from '../scripts/studio-mcp-fixture.mjs';
import { temporaryWorkspace } from './test-scratch.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const dir = await temporaryWorkspace('size');
console.log(dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
// Change real browser zoom through an extension confined to the disposable
// test profile. Device scale alone does not reflow the editor.
const extension = path.join(dir, 'test-zoom');
await mkdir(extension);
await writeFile(
  path.join(extension, 'manifest.json'),
  JSON.stringify({
    manifest_version: 3,
    name: 'Local zoom tests',
    version: '1.0',
    background: { service_worker: 'zoom.js' },
  }),
);
await writeFile(
  path.join(extension, 'zoom.js'),
  'chrome.runtime.onInstalled.addListener(()=>{});',
);
const context = await chromium.launchPersistentContext(
  path.join(dir, 'profile'),
  {
    headless: true,
    channel: process.platform === 'win32' ? 'msedge' : 'chromium',
    viewport: null,
    args: [
      '--window-size=1440,1000',
      '--disable-extensions-except=' + extension,
      '--load-extension=' + extension,
    ],
  },
);
try {
  const id = await studioFixture(origin).project('regelerate');
  const page = context.pages()[0] || (await context.newPage());
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(10000);
  const wait = async (ms = 150) => page.waitForTimeout(ms);
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  await page.goto(origin + '/?studio=1&project=' + id + '&design=1');
  const bar = page.locator('.nb-bar');
  const btn = (name, inEl = page) =>
    inEl.getByRole('button', { name, exact: true });
  const click = async (name, inEl = page) => {
    await btn(name, inEl).click();
    await wait();
  };
  const shot = async (name) =>
    page.screenshot({
      path: path.join(dir, name + '.png'),
      animations: 'disabled',
      scale: 'device',
    });
  await btn('Publish wiki', bar).waitFor();
  await btn('Header & logo').waitFor();
  await page.evaluate(() => document.fonts.ready);
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent('serviceworker', { timeout: 4000 }));
  const zoom = async (scale) => {
    const actual = await worker.evaluate(async (scale) => {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      await chrome.tabs.setZoom(tab.id, scale);
      return chrome.tabs.getZoom(tab.id);
    }, scale);
    await wait(180);
    assert(Math.abs(actual - scale) < 0.01);
  };

  const rail = page.locator('.unified-rail');
  const failures = new Set();
  const verify = (ok, info) => {
    if (!ok) {
      failures.add(info);
      console.log('FAIL', info);
    }
  };
  const resize = async (w, h) => {
    await page.setViewportSize({ width: w, height: h });
    await wait(155);
  };
  const esc = async () => {
    await page.keyboard.press('Escape');
    await wait();
  };
  const inspect = async (name, locator) => {
    await locator.waitFor({ state: 'visible' });
    const result = await locator.evaluate((root) => {
      const errors = [];
      const size = (el) => el.getBoundingClientRect();
      const rect = size(root);
      const clipped = (r, b) =>
        r.x < b.x - 1 ||
        r.right > b.right + 1 ||
        r.y < b.y - 1 ||
        r.bottom > b.bottom + 1;
      if (clipped(rect, { x: 0, y: 0, right: innerWidth, bottom: innerHeight }))
        errors.push('out of viewport');
      if (
        root.matches('.quick-bar') &&
        clipped(rect, size(document.querySelector('.nb-frame')))
      )
        errors.push('outside canvas');
      for (const n of [root, ...root.querySelectorAll('*')]) {
        if (
          !n.clientWidth ||
          !n.clientHeight ||
          n.matches('svg,svg *,input,textarea,select,option,[hidden]') ||
          n.closest('details:not([open]) > :not(summary)')
        )
          continue;
        const cs = getComputedStyle(n);
        if (cs.position === 'absolute' && n !== root) continue;
        const item = (n.className || n.tagName).toString().slice(0, 40);
        if (
          n.scrollWidth > n.clientWidth + 3 &&
          cs.textOverflow !== 'ellipsis' &&
          cs.overflowX !== 'visible'
        )
          errors.push(
            item + ' overflows horizontally ' + (n.scrollWidth - n.clientWidth),
          );
        if (
          n.scrollHeight > n.clientHeight + 4 &&
          ['clip', 'hidden'].includes(cs.overflowY)
        )
          errors.push(
            item + ' clipped vertically ' + (n.scrollHeight - n.clientHeight),
          );
      }
      if (root.matches('.nb-bar')) {
        const controls = [...root.querySelectorAll('button,output')].filter(
          (el) => el.offsetWidth && !el.closest('.nb-people-list'),
        );
        const boxes = controls.map(size);
        for (const [i, r] of boxes.entries()) {
          // The status output collapses to its 17px glyph. Buttons remain interactive.
          if (
            r.height > 42 ||
            r.width < (controls[i].matches('output') ? 16 : 24) ||
            clipped(r, rect)
          )
            errors.push('button ' + i + ' wraps or escapes');
          for (const b of boxes.slice(0, i))
            if (
              r.x < b.right - 1 &&
              r.right > b.x + 1 &&
              r.y < b.bottom - 1 &&
              r.bottom > b.y + 1
            )
              errors.push('overlapping buttons ' + i);
        }
      }
      if (root.matches('.unified-rail,.nb-panel')) {
        const canvas = size(document.querySelector('.nb-frame'));
        if (canvas.bottom > rect.y + 1 && canvas.right > rect.x + 1)
          errors.push('panel covers canvas');
        for (const e of root.querySelectorAll(
          '.studio-layers,.studio-page-list,.studio-layer-list,.index-editor,.ds-scroll',
        ))
          if (e.getClientRects().length && e.clientHeight < 45)
            errors.push(e.className + ' too short ' + e.clientHeight);
      }
      return {
        viewport: innerWidth + 'x' + innerHeight,
        errors: [...new Set(errors)],
      };
    });
    for (const msg of result.errors)
      verify(false, name + ' ' + result.viewport + ' ' + msg);
  };
  const reachable = async (locator, label) => {
    await locator.scrollIntoViewIfNeeded();
    await wait(80);
    const hit = await locator.evaluate((e) => {
      const r = e.getBoundingClientRect();
      const p = document.elementFromPoint(
        r.left + r.width / 2,
        r.top + r.height / 2,
      );
      return p && (e === p || e.contains(p));
    });
    verify(hit, label + ' hidden after scrolling');
  };
  const testEditor = async (label) => {
    await inspect('toolbar ' + label, bar);
    await inspect('inspector ' + label, rail);
  };
  assert.equal(await btn('Move and resize', bar).count(), 0);
  const initial = await page.evaluate(() => [innerWidth, devicePixelRatio]);
  for (const z of [0.8, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 1]) {
    await zoom(z);
    const [w, h, dpr] = await page.evaluate(() => [
      innerWidth,
      innerHeight,
      devicePixelRatio,
    ]);
    assert(
      Math.abs(w - initial[0] / z) < 3 && Math.abs(dpr / initial[1] - z) < 0.02,
      'Zoom did not take effect',
    );
    await testEditor('zoom ' + z);
    console.log('Zoom', Math.round(100 * z) + '%', w, h);
    if ([1.25, 2].includes(z)) {
      // The screenshot helper crops zoomed pages to their CSS viewport in Edge.
      const session = await context.newCDPSession(page);
      const { data } = await session.send('Page.captureScreenshot', {
        format: 'png',
      });
      await session.detach();
      await writeFile(
        path.join(dir, 'zoom-' + z + '.png'),
        Buffer.from(data, 'base64'),
      );
    }
  }
  await click('Publish wiki', bar);
  const publish = page.locator('.wiki-export-dialog');
  for (const z of [1.5, 2, 2.5, 3, 1]) {
    await zoom(z);
    await inspect('publish zoom ' + z, publish);
    await reachable(btn('Publish to iGEM', publish), 'Publish button');
  }
  await esc();
  const sizes = [
    [1920, 1080],
    [1440, 900],
    [1366, 768],
    [1100, 620],
    [1024, 512],
    [921, 630],
    [820, 1180],
    [768, 640],
    [761, 550],
    [760, 550],
    [844, 390],
    [670, 350],
    [640, 360],
    [568, 320],
    [480, 300],
    [390, 844],
    [360, 640],
    [320, 568],
  ];
  const narrow = [
    [1024, 512],
    [844, 390],
    [670, 350],
    [480, 300],
    [390, 844],
    [320, 568],
  ];
  const sweep = async (name, root, dimensions = narrow) => {
    for (const [w, h] of dimensions) {
      await resize(w, h);
      await inspect(name, root);
      if (w === 320 || w === 844) await shot(name + '-' + w);
    }
    await resize(1320, 800);
  };
  for (const [w, h] of sizes) {
    await resize(w, h);
    await testEditor('resized');
  }
  await resize(1320, 800);
  await resize(320, 568);
  await bar.locator('.nb-size').click();
  await inspect('device menu', page.locator('.studio-picker'));
  await esc();
  await click('Preview', bar);
  await sweep('preview', bar, [
    [390, 844],
    [844, 390],
  ]);
  await click('Edit', bar);
  await click('Toggle panel', bar);
  await rail.waitFor({ state: 'hidden' });
  await click('Toggle panel', bar);
  await rail.waitFor();
  for (const name of ['Header & logo', 'Footer']) {
    await click(name, rail);
    await sweep(name.split(' ')[0], rail, [
      [320, 568],
      [670, 350],
    ]);
    await click('Back to properties', rail);
  }
  const tools = rail.locator('nav[aria-label="Edit tools"]');
  for (const name of ['Pages', 'Layers', 'Sidebar', 'Properties']) {
    await click(name, tools);
    await sweep(name, rail);
    if (name === 'Pages') {
      await resize(320, 568);
      await reachable(
        rail.locator('.studio-page-list [data-page-slug]').last(),
        'Last page',
      );
      await click('New page', rail);
      const create = page
        .locator('.studio-dialog')
        .filter({ hasText: 'Create a page' });
      await sweep('new-page', create);
      await click('Cancel', create);
    }
    if (name === 'Layers') {
      await resize(568, 320);
      await reachable(rail.locator('.studio-layer-name').last(), 'Last layer');
      await resize(1320, 800);
    }
  }
  await click('Insert element', rail);
  const insert = page.locator('.studio-insert-popover');
  await sweep('insert', insert);
  await resize(480, 300);
  await reachable(
    insert.locator('.studio-insert-grid button').last(),
    'Last insert option',
  );
  await esc();
  await resize(1320, 800);
  await click('Media', rail);
  await sweep('media', page.locator('.studio-library'));
  await click('Close media library');
  await click('Site settings', bar);
  const site = page.locator('.wp-panel');
  await sweep('site', site);
  await resize(320, 568);
  const nav = site.locator('nav button');
  for (let t = 0; t < (await nav.count()); t++) {
    await nav.nth(t).click();
    await wait();
    await inspect('site ' + (await nav.nth(t).innerText()), site);
  }
  await click('Close website settings');
  await click('Publish wiki', bar);
  await sweep('publish', publish);
  await esc();
  await bar.locator('.nb-pages').click();
  const picker = page.locator('.studio-picker-pages');
  await sweep('page-picker', picker);
  await resize(320, 568);
  await reachable(picker.getByRole('option').last(), 'Last page picker option');
  await esc();
  await resize(1320, 800);
  await click('Annotate', bar);
  await sweep('annotations', page.locator('.nb-panel'));
  await click('Connect AI via MCP');
  await sweep('mcp', page.locator('dialog.nb-connections'));
  await esc();
  await click('Edit', bar);
  await resize(1280, 800);
  const heading = page
    .frameLocator('iframe[title="Website canvas"]')
    .locator('h1 em')
    .first();
  await heading.click();
  const format = page.getByRole('toolbar', { name: 'Canvas formatting' });
  await format.waitFor();
  for (const [w, h] of [
    [390, 844],
    [844, 390],
    [320, 568],
    [1024, 512],
    [1366, 768],
  ]) {
    await resize(w, h);
    await heading.evaluate((el) => {
      const win = el.ownerDocument.defaultView;
      const rect = el.getBoundingClientRect();
      // The template has a sticky header. Keep the same word in the visible area.
      win.scrollBy({
        top: rect.top - Math.max(86, (win.innerHeight - rect.height) / 2),
        behavior: 'instant',
      });
    });
    await wait(350);
    if (!(await format.isVisible())) await heading.click();
    await wait(240);
    await inspect('format', format);
    await shot('format-' + w);
    await reachable(btn('Order', format), 'Order at ' + w);
  }
  await click('Manage fonts', format);
  await sweep('fonts', page.locator('.font-library'));
  await click('Close font library');

  // A new media slot must be selectable in Edit and absent in visitor views.
  await page.reload();
  await click('Insert element', rail);
  await click('On page', insert);
  await click('Image', insert);
  const slot = page
    .frameLocator('iframe[title="Website canvas"]')
    .locator('[data-layer-kind=image] .media-empty')
    .first();
  await slot.waitFor();
  await rail
    .locator('.studio-topbar')
    .getByText('Saved', { exact: true })
    .waitFor();
  await click('Preview', bar);
  await slot.waitFor({ state: 'detached' });
  await click('Edit', bar);
  await slot.waitFor();

  // Stress the optional collaboration controls without issuing MCP tokens
  // or disconnecting the editor from its fixture server.
  await bar.evaluate((header) => {
    const tools = header.querySelector('.nb-tools');
    tools.querySelector('.nb-pages span').textContent =
      'Human Practices and Outreach';
    tools.insertAdjacentHTML(
      'beforeend',
      '<div class="nb-people"><button><svg></svg>12<span class="nb-live-label">Live</span></button></div>' +
        '<output class="nb-draft"><svg></svg><span>Server unavailable</span></output>',
    );
    header
      .querySelector('.wiki-trigger')
      .insertAdjacentHTML(
        'afterend',
        '<button class="mr-trigger"><svg></svg><span>AI proposals</span><b>12</b></button>',
      );
  });
  for (const [w, h] of sizes) {
    await resize(w, h);
    await inspect('collaboration toolbar', bar);
  }
  assert.deepEqual(errors, []);
  assert.deepEqual([...failures], []);
  console.log(
    'PASS browser zoom, responsive toolbar, canvas, panels, menus and dialogs.',
  );
} finally {
  await context.close();
  server.close();
  server.closeAllConnections();
}
