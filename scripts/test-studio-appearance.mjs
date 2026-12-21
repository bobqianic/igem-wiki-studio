import assert from 'node:assert/strict';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from './preview-studio.mjs';
import { temporaryWorkspace } from './test-scratch.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';

const dir = await temporaryWorkspace('studio-appearance');
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const { api, project } = studioFixture(origin);
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  headless: true,
});
try {
  const viewport = { width: 1366, height: 810 };
  const ctx = await browser.newContext({ viewport, colorScheme: 'light' });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  const tab = await ctx.newPage();
  const errors = [];
  tab.on('pageerror', (e) => errors.push(e.message));
  tab.setDefaultTimeout(14000);
  const button = (name) => tab.getByRole('button', { name, exact: true });
  const open = () => button('Studio appearance').click();
  const close = () => button('Close appearance').click();
  const checkMode = async (mode, page = tab) =>
    page.waitForFunction(
      (mode) => document.documentElement.dataset.studioMode === mode,
      mode,
      { timeout: 4000 },
    );
  const hex = tab.getByLabel('Accent hex code');
  const enter = async (value) => {
    await hex.fill(value);
    await hex.press('Enter');
  };
  const pressed = async (name) =>
    assert.equal(await button(name).getAttribute('aria-pressed'), 'true');
  await tab.goto(origin + '/workspace');
  await open();
  await pressed('Light');
  await pressed('Blue');
  await button('System').click();
  await checkMode('light');
  await tab.emulateMedia({ colorScheme: 'dark' });
  await checkMode('dark');
  await button('Dark').click();
  await tab.emulateMedia({ colorScheme: 'light' });
  await checkMode('dark');
  await button('Orange').click();
  await pressed('Orange');
  await enter('bad input');
  assert.equal(await hex.getAttribute('aria-invalid'), 'true');
  await pressed('Orange');
  await enter('#f90');
  assert.equal(await hex.inputValue(), '#FF9900');
  const panel = tab.locator('.studio-look');
  const phone = { width: 320, height: 540 };
  // Measure during resize, before a short CSS transition can hide an overflow
  // while Playwright is waiting for the next browser round trip.
  await panel.evaluate((el) => {
    window.addEventListener(
      'resize',
      () => {
        window.appearanceWidthAtResize = el.offsetWidth;
      },
      { once: true },
    );
  });
  await tab.setViewportSize(phone);
  await panel.waitFor();
  const measurement = await tab.waitForFunction(
    () => window.appearanceWidthAtResize,
  );
  const firstWidth = await measurement.jsonValue();
  assert.ok(
    firstWidth <= phone.width,
    `Appearance panel was ${firstWidth}px on resize to ${phone.width}px`,
  );
  const { width, content, visible } = await panel.evaluate((el) => ({
    width: el.offsetWidth,
    content: el.scrollWidth,
    visible: el.clientWidth,
  }));
  assert.ok(
    width <= phone.width,
    `Panel width ${width}px exceeds ${phone.width}px`,
  );
  assert.ok(
    content <= visible,
    `Panel content ${content}px exceeds ${visible}px`,
  );
  await tab.setViewportSize(viewport);
  await tab.reload();
  await checkMode('dark');
  await open();
  assert.equal(await hex.inputValue(), '#FF9900');
  await close();

  const workspace = await ctx.newPage();
  await workspace.goto(origin + '/workspace');
  await checkMode('dark', workspace);
  const { teamTemplates } = await api('projects');
  const id = await project(teamTemplates.find((t) => t.name === 'Luca').id);
  const saved = async () => (await api('export', undefined, id)).values;
  const before = await saved();
  // A normal visitor page in the same browser must never inherit Studio
  // preferences, even with the editor open in another tab.
  const visitor = await ctx.newPage();
  await visitor.goto(origin + '/?project=' + id);
  await visitor.locator('main').first().waitFor({ state: 'attached' });
  const checkPublic = async () => {
    assert.equal(
      await visitor.locator('[data-studio-mode], .studio-look-trigger').count(),
      0,
    );
  };
  await checkPublic();
  await tab.goto(origin + '/?studio=1&design=1&project=' + id);
  const frame = tab.frameLocator('iframe[title="Website canvas"]');
  const heading = frame
    .locator('main [data-layer-kind="text"] [data-node-text="title"]')
    .first();
  const site = async () =>
    heading.evaluate(async (e) => {
      const doc = e.ownerDocument;
      await doc.fonts.ready;
      const style = doc.defaultView.getComputedStyle(e);
      return [
        e.textContent,
        style.color,
        style.fontFamily,
        style.backgroundColor,
        doc.defaultView.getComputedStyle(doc.body).backgroundColor,
        style.getPropertyValue('--studio-accent'),
        doc.documentElement.dataset.studioMode ?? null,
      ];
    });
  await heading.waitFor();
  await checkMode('dark');
  const original = await site();
  assert.equal(original.at(-1), null);
  await open();
  assert.equal(await hex.inputValue(), '#FF9900');
  await button('Light').click();
  await checkMode('light', workspace);
  await button('Rose').click();
  await close();
  assert.deepEqual(await site(), original);
  await heading.click();
  await tab.locator('.object-bounds').first().waitFor();
  await open();
  await button('Dark').click();
  await enter('#000000');
  await close();
  await checkPublic();
  assert.deepEqual(await site(), original);
  await tab.keyboard.press('Escape');
  await button('Preview').click();
  await pressed('Preview');
  await frame.locator('html:not([data-studio-layout])').waitFor();
  const preview = await site();
  assert.equal(preview.at(-1), null);
  await open();
  await enter('#ffffff');
  await close();
  assert.deepEqual(await site(), preview);
  await open();
  await button('Reset').click();
  await pressed('Light');
  await pressed('Blue');
  await close();
  await checkMode('light', workspace);
  assert.deepEqual(await site(), preview);
  assert.deepEqual(
    await saved(),
    before,
    'Appearance must not edit the site export',
  );
  assert.deepEqual(errors, []);
  console.log(
    'Studio appearance passed. System theme, custom colors, reload, tab sync, reset, canvas, preview and saved export checked.',
  );
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
