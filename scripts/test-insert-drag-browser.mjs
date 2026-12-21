import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor, openLegacyArtboard } from '../scripts/preview-studio.mjs';
await mkdir('work', { recursive: true });
const dir = await mkdtemp(path.resolve('work/drop-ui-'));
console.log('Fixture:', dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const p = await browser.newPage({ viewport: { width: 1320, height: 900 } });
p.setDefaultTimeout(11000);
await p.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
const errors = [];
p.on('pageerror', (e) => {
  console.warn(e.message.slice(0, 180));
  errors.push(e.message);
});
const role = (type, name, root = p) =>
  root.getByRole(type, { name, exact: true });
const btn = (name, root = p) => role('button', name, root);
const panel = p.locator('.nb-properties');
const frame = p.frameLocator('iframe[title="Website canvas"]');
const wait = (ms = 300) => p.waitForTimeout(ms);
const shot = async (name, root = panel) => {
  await p.mouse.move(3, 3);
  await wait();
  await root.screenshot({ path: path.join(dir, name + '.png') });
};
const start = async (templateId = 'regelerate') => {
  const { id } = await (
    await p.request.post(origin + '/api/projects', {
      headers: { origin },
      data: { action: 'create', templateId, name: 'Panel test ' + Date.now() },
    })
  ).json();
  assert.ok(id);
  await p.goto(origin + '/?studio=1&project=' + id);
  await frame.locator('main').first().waitFor();
  await btn('Edit').click();
  await btn('Reusable blocks').waitFor();
  return id;
};
const heading = frame.locator('main h1[data-template-key]').first();
const saved = async () => {
  await p
    .locator('.studio-topbar')
    .getByText('Saved', { exact: true })
    .waitFor();
  await wait();
};
try {
  await p.addInitScript(() => {
    window.showOpenFilePicker = async (opts) => {
      window.testFilters = opts.types;
      throw new DOMException('cancelled', 'AbortError');
    };
  });
  await start();
  await wait(550);
  const menu = p.locator('.studio-insert-popover');
  const marker = p.locator('.studio-insert-parent');
  const ghost = p.locator('.studio-insert-box');
  const dropped = frame.locator('[data-positioned]');
  const canvas = p.locator('iframe[title="Website canvas"]');
  const view = await canvas.boundingBox();
  const section = heading.locator('xpath=ancestor::*[@data-layer-id][1]');
  const parentId = await section.getAttribute('data-layer-id');
  const parent = await section.boundingBox();
  const near = (a, b, message) =>
    assert.ok(Math.abs(a - b) < 4, message + ' ' + a + ' vs ' + b);
  const snap = async (name) => {
    await wait(140);
    await p.screenshot({ path: path.join(dir, name + '.png') });
  };
  async function drag(what, x, y) {
    await btn('Insert element').click();
    const tool = btn(what, menu);
    await tool.waitFor();
    await wait(250);
    await tool.hover();
    await p.mouse.down();
    await p.mouse.move(x, y, { steps: 15 });
    await wait(180);
    console.log('Dragging', what, 'to', x, y, await marker.allTextContents());
  }
  const x = Math.round(view.x + view.width * 0.65),
    y = Math.round(view.y + view.height * 0.46);
  console.log('View', view, 'parent', parentId, parent);
  await drag('Shape', x, y);
  await snap('hover');
  await marker.waitFor({ timeout: 2300 });
  assert.equal(await dropped.count(), 0);
  await p.keyboard.press('Escape');
  await p.mouse.up();
  await wait();
  assert.equal(await dropped.count(), 0);
  assert.equal(await marker.count(), 0);
  await drag('Image', view.x + view.width + 60, y);
  await p.mouse.up();
  await wait();
  assert.equal(await dropped.count(), 0);
  await drag('Frame', x, y);
  const expected = await ghost.boundingBox();
  assert.ok(expected);
  await p.mouse.up();
  const newFrame = dropped.first();
  await newFrame.waitFor();
  await saved();
  await snap('frame');
  let rect = await newFrame.boundingBox();
  console.log('Placement', expected, rect);
  near(rect.x, expected.x, 'X');
  near(rect.y, expected.y, 'Y');
  near(rect.width, expected.width, 'Width');
  near(rect.height, expected.height, 'Frame height');
  assert.equal(
    await newFrame.evaluate((el) => el.parentElement.dataset.layerId),
    parentId,
  );
  await drag(
    'Text',
    Math.round(rect.x + rect.width * 0.5),
    Math.round(rect.y + rect.height * 0.4),
  );
  await marker.waitFor();
  await snap('inside');
  near((await marker.boundingBox()).width, rect.width, 'Parent outline');
  const textBox = await ghost.boundingBox();
  await p.mouse.up();
  const body = role('textbox', 'Body', panel);
  await body.waitFor();
  await body.fill('Dropped into a frame');
  await body.blur();
  await saved();
  const nested = frame.locator('[data-positioned] [data-positioned]');
  await nested.waitFor();
  const textRect = await nested.boundingBox();
  near(textRect.x, textBox.x, 'Nested X');
  near(textRect.y, textBox.y, 'Nested Y');
  await snap('nested');
  const appearance = panel
    .locator('summary:visible')
    .filter({ hasText: 'Appearance' })
    .first();
  await appearance.hover();
  await wait();
  assert.equal(
    await appearance.evaluate((el) => getComputedStyle(el).backgroundColor),
    'rgba(0, 0, 0, 0)',
  );
  await panel.screenshot({ path: path.join(dir, 'settings.png') });
  await p.reload();
  await frame
    .getByText('Dropped into a frame', { exact: true })
    .first()
    .waitFor();
  if (!(await btn('Insert element').isVisible())) await btn('Edit').click();
  await wait(700);
  await nested.first().waitFor();
  near((await nested.first().boundingBox()).x, textRect.x, 'Saved X');
  near((await nested.first().boundingBox()).y, textRect.y, 'Saved Y');
  await openLegacyArtboard(p);
  await wait(700);
  const stage = p.locator('.studio-stage');
  const stageLayer = p.locator(
    '.studio-artboard [data-layer-id="' + parentId + '"]',
  );
  await stageLayer
    .first()
    .evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await wait();
  const area = await stage.boundingBox(),
    target = await stageLayer.first().boundingBox();
  console.log('Stage', area, target);
  await drag(
    'Image',
    target.x + target.width * 0.24,
    Math.min(area.y + area.height - 80, target.y + target.height * 0.6),
  );
  await snap('zoom');
  const resized = await ghost.boundingBox();
  assert.ok(resized);
  await p.mouse.up();
  const image = p
    .locator('.studio-artboard [data-positioned][data-layer-kind="image"]')
    .first();
  await image.waitFor({ state: 'attached' });
  await saved();
  const imageRect = await image.boundingBox();
  console.log('Zoomed image', imageRect, resized);
  near(imageRect.x, resized.x, 'Scaled X');
  near(imageRect.y, resized.y, 'Scaled Y');
  near(imageRect.width, resized.width, 'Scaled width');
  near(imageRect.height, resized.height, 'Scaled height');
  await btn('Edit').click();
  await wait(500);
  const file = panel
    .locator('[data-design-group="media"] input[type=file]')
    .first();
  assert.equal(await file.getAttribute('accept'), '.png,.jpg,.jpeg,.webp,.gif');
  await panel
    .locator('[data-design-group="media"] .studio-upload')
    .first()
    .click();
  assert.deepEqual(
    await p.evaluate(() => window.testFilters?.map((t) => t.description)),
    ['Images', 'Videos', 'Audio files', 'PDF documents', '3D models'],
  );
  await shot('filters');
  for (const [name, accept] of [
    ['Video', '.mp4,.webm'],
    ['Audio', '.mp3,.wav,.ogg'],
    ['PDF', '.pdf'],
    ['3D model', '.glb'],
  ]) {
    await btn('Insert element').click();
    await btn('On page', menu).click();
    await btn(name, menu).click();
    await saved();
    assert.equal(await file.getAttribute('accept'), accept);
  }
  assert.deepEqual(errors, []);
  console.log(
    'PASS: drag preview, cancel, nested drop, persistence, zoom, hover, picker filters.',
  );
} catch (e) {
  console.error(e);
  await p.screenshot({ path: path.join(dir, 'failure.png') });
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
