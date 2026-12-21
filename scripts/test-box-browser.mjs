import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from './preview-studio.mjs';
const dir = await mkdtemp(path.resolve('work/box-test-'));
console.log('Fixture:', dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const p = await browser.newPage({ viewport: { width: 1320, height: 900 } });
p.setDefaultTimeout(8500);
const errors = [];
p.on('pageerror', (e) => {
  console.log(e.message.slice(0, 144));
  errors.push(e.message);
});
await p.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());
const btn = (name, root = p) => root.getByRole('button', { name, exact: true });
const shot = (name) => p.screenshot({ path: path.join(dir, name + '.png') });
const frame = p.frameLocator('iframe[title="Website canvas"]');
const field = (name) =>
  p.locator('.identity').getByLabel(name, { exact: true });
const start = async (templateId) => {
  const { id } = await (
    await p.request.post(origin + '/api/projects', {
      headers: { origin },
      data: {
        action: 'create',
        templateId,
        name: 'Box ' + Date.now() + templateId,
      },
    })
  ).json();
  assert.ok(id);
  await p.goto(origin + '/?studio=1&project=' + id);
  await frame.locator('main').first().waitFor();
  await btn('Edit').click();
  await btn('Footer').waitFor();
};
const save = async () => {
  await p.locator('.studio-topbar').getByText('Saved', { exact: true }).waitFor();
  await p.waitForTimeout(420);
};
const pick = async (name) => {
  await p.locator('.nb-pages').click();
  await p
    .getByRole('listbox', { name: 'Pages' })
    .getByRole('option', { name, exact: true })
    .click();
  await p.waitForTimeout(550);
};

const toolbar = p.getByRole('toolbar', { name: 'Canvas formatting' });
const control = (name) => toolbar.getByLabel(name, { exact: true });
const option = (name) =>
  p
    .getByRole('listbox', { name: 'Font family' })
    .getByRole('option', { name, exact: true });
const wait = async () => p.waitForTimeout(300);
const set = async (name, n) => {
  const input = control(name);
  await input.fill(String(n));
  await input.press('Enter');
  await wait();
};
const bounds = async (el) =>
  el.evaluate((n) => n.getBoundingClientRect().toJSON());
const eq = (v, n) =>
  assert.ok(Math.abs(v - n) <= 1.1, 'Expected ' + n + ' got ' + v);
async function gesture(el, dx, dy, cancel = false) {
  const box = await el.boundingBox();
  assert.ok(box);
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await p.mouse.move(x, y);
  await p.keyboard.down('Alt');
  await p.mouse.down();
  await p.mouse.move(x + dx, y + dy, { steps: 7 });
  await wait();
  if (cancel) await p.keyboard.press('Escape');
  await p.mouse.up();
  await p.keyboard.up('Alt');
  await wait();
}
const resize = (edge, dx, dy, cancel = false) =>
  gesture(btn('Resize ' + edge), dx, dy, cancel);
const sizes = async (el, w, h) => {
  const r = await bounds(el);
  eq(r.width, w);
  eq(r.height, h);
};
try {
  await start('regelerate');
  await pick('Judging');
  const h = frame.locator('main h1[data-template-key]').first();
  await h.click();
  await control('Font family').waitFor();
  await wait();
  assert.ok(
    (await control('Font family').innerText()).includes('Libre Caslon Display'),
  );
  assert.ok(
    await control('Font family')
      .locator('span')
      .evaluate((el) => el.clientWidth >= el.scrollWidth),
  );
  await control('Font family').click();
  await option('Libre Caslon Display').waitFor();
  await shot('font');
  await option('Georgia').click();
  await wait();
  assert.ok(
    (await h.evaluate((n) => getComputedStyle(n).fontFamily)).includes(
      'Georgia',
    ),
  );
  await control('Font family').click();
  await option('Template default').click();
  await wait();
  assert.ok(
    (await h.evaluate((n) => getComputedStyle(n).fontFamily)).includes(
      'Libre Caslon Display',
    ),
  );
  const initial = await bounds(h);
  await set('Width', 360);
  await set('Height', 98);
  await sizes(h, 360, 98);
  await set('Horizontal offset', 22);
  await set('Vertical offset', 17);
  const a = await bounds(h);
  console.log('numeric', initial, a);
  await gesture(h, 46, 25);
  const b = await bounds(h);
  console.log('after move', b);
  eq(b.left, a.left + 46);
  eq(b.top, a.top + 25);
  await p.keyboard.press('ArrowRight');
  await wait();
  eq((await bounds(h)).left, b.left + 1);
  await p.keyboard.press('ArrowLeft');
  await wait();
  eq((await bounds(h)).left, b.left);
  await resize('bottom right', 28, 18);
  await sizes(h, 388, 116);
  await resize('top left', 10, 8);
  await sizes(h, 378, 108);
  const c = await bounds(h);
  eq(c.x, b.x + 10);
  eq(c.y, b.y + 8);
  await resize('right', 30, 0, true);
  await sizes(h, 378, 108);
  await btn('Lock proportions').click();
  await resize('right', 35, 0);
  await sizes(h, 413, 118);
  await shot('handles');
  await p.getByRole('button', { name: /^Undo\b/ }).click();
  await wait();
  await sizes(h, 378, 108);
  await h.click();
  await btn('Reset position and size').click();
  await wait();
  await sizes(h, initial.width, initial.height);
  await set('Width', 400);
  await set('Height', 90);
  await set('Horizontal offset', 24);
  await save();
  await p.reload();
  await h.waitFor();
  await sizes(h, 400, 90);
  await btn('Edit').click();
  await wait();
  await p.locator('.nb-size').click();
  await p.getByRole('option', { name: /Phone/ }).click();
  await wait();
  await h.click();
  await wait();
  await set('Width', 250);
  await set('Height', 70);
  await set('Horizontal offset', 8);
  await sizes(h, 250, 70);
  await shot('phone');
  await save();
  await p.locator('.nb-size').click();
  await p.getByRole('option', { name: /Desktop/ }).click();
  await wait();
  await sizes(h, 400, 90);
  await pick('Home');
  const img = frame.locator('main img[data-template-key]').first();
  await img.scrollIntoViewIfNeeded();
  await img.click();
  await wait();
  assert.equal(
    await btn('Lock proportions').getAttribute('aria-pressed'),
    'true',
  );
  await btn('Lock proportions').click();
  await set('Width', 135);
  await set('Height', 66);
  await sizes(img, 135, 66);
  await shot('image');
  await save();
  await start('regelerate');
  await btn('Reusable blocks').click();
  await p.locator('.ds-presets button').first().click();
  const tile = frame.locator('[data-design-block].dt-heading').first();
  await tile.waitFor();
  await tile.click();
  await wait();
  await set('Width', 263);
  await set('Height', 87);
  await set('Vertical offset', 11);
  await sizes(tile, 263, 87);
  await shot('component');
  await save();
  await p.reload();
  await tile.waitFor();
  await sizes(tile, 263, 87);
  assert.deepEqual(errors, []);
  console.log(
    'Passed template font picker, numeric box adjustments, direct drag, corner and side handles, cancel, lock, undo, reset, phone, images and inserted components.',
  );
} catch (err) {
  await shot('failure');
  console.log(await toolbar.allInnerTexts());
  throw err;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
