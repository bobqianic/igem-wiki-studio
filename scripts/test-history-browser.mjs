import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

const dir = await mkdtemp(path.resolve('work/revisions-'));
console.log(dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : 'chromium',
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1366, height: 860 } });
page.setDefaultTimeout(8000);
const errors = [],
  writes = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('request', (r) => {
  if (r.url().includes('/api/template-design') && r.method() === 'POST') {
    const action = r.postDataJSON().action;
    if (action !== 'revision') writes.push(action);
  }
});
const btn = (name, root = page) =>
  root.getByRole('button', { name, exact: true });
try {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  const f = studioFixture(origin);
  const id = await f.project('regelerate');
  const request = (data) => f.api('template-design', data, id);
  const initial = await request();
  const save = (state, color) =>
    request({
      action: 'save',
      version: state.version,
      design: { ...state.design, theme: { accent: color } },
    });
  const a = await save(initial, '#aabbcc');
  const b = await save(a, '#bbccdd');
  await page.goto(origin + '/?studio=1&project=' + id + '&design=1');
  await btn('History').click();
  const row = (v) =>
    page.locator('.ds-revision').filter({ hasText: 'Revision ' + v });

  const dialog = page.getByRole('dialog', { name: 'Version preview' });
  const canvas = page.frameLocator('iframe[title="Website canvas"]');
  const preview = dialog.frameLocator('iframe[title="Template canvas"]');
  const back = btn('Back to history', dialog);
  const expectColor = async (frame, color) => {
    await frame.locator('h1').first().waitFor();
    const root = frame.locator('.page-css-root').first();
    const value = () =>
      root.evaluate((el) =>
        getComputedStyle(el).getPropertyValue('--accent').trim(),
      );
    for (let attempts = 0; attempts < 30; attempts++) {
      if ((await value()) === color) return;
      await page.waitForTimeout(100);
    }
    assert.equal(await value(), color);
  };
  const later = () => page.waitForTimeout(950);
  const shot = (name) =>
    page.screenshot({ path: path.join(dir, name + '.png') });
  await expectColor(canvas, b.design.theme.accent);
  await shot('list');
  for (let i = 0; i < 3; i++) {
    await row(a.version).click();
    await expectColor(preview, a.design.theme.accent);
    await expectColor(canvas, b.design.theme.accent);
    if (i === 0) await shot('preview');
    if (i === 1) {
      await page.setViewportSize({ width: 320, height: 568 });
      await shot('compact');
      assert(
        await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
      await page.setViewportSize({ width: 1366, height: 860 });
    }
    if (i === 2) await page.keyboard.press('Control+z');
    await later();
    if (i === 1) await page.keyboard.press('Escape');
    else await back.click();
    await dialog.waitFor({ state: 'hidden' });
  }
  await btn('Reset to original template').click();
  await back.click();
  await later();
  assert.deepEqual(writes, []);
  assert.deepEqual(await request(), b);
  console.log(
    'Repeated previews, Escape, undo in preview and reset preview left history unchanged.',
  );
  await row(a.version).click();
  await btn('Restore version', dialog).click();
  await later();
  const restored = await request();
  assert.deepEqual(restored.design, a.design);
  assert.equal(restored.version, b.version + 1);
  assert.deepEqual(writes, ['save']);
  await row(a.version).click();
  assert(await btn('Already current', dialog).isDisabled());
  await back.click();
  assert.deepEqual(await save(restored, a.design.theme.accent), restored);
  assert.deepEqual(
    await request({
      action: 'rollback',
      version: restored.version,
      revision: a.version,
    }),
    restored,
  );
  await page.keyboard.press('Control+z');
  await later();
  const undone = await request();
  assert.equal(undone.version, restored.version + 1);
  assert.deepEqual(undone.design, b.design);
  console.log(
    'Restore created exactly one revision, identical saves and rollbacks none. Undo restored the previous design.',
  );
  await row(a.version).click();
  await btn('Restore version', dialog).waitFor();
  const concurrent = await save(undone, '#abcdef');
  await dialog.getByText(/The design changed/).waitFor();
  assert(await btn('Restore version', dialog).isDisabled());
  await back.click();
  await later();
  assert.deepEqual(await request(), concurrent);
  await page.reload();
  await expectColor(canvas, concurrent.design.theme.accent);
  assert.deepEqual(await request(), concurrent);
  console.log('PASS: protected concurrent edits and reload.');

  assert.deepEqual(errors, []);
} catch (e) {
  await page.screenshot({ path: path.join(dir, 'failure.png') });
  console.log(
    errors,
    writes,
    (await page.locator('body').innerText()).slice(-500),
  );
  throw e;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
