import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from './preview-studio.mjs';
const dir = await mkdtemp(path.resolve('work/multi-test-'));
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
const start = async (templateId) => {
  const { id } = await (
    await p.request.post(origin + '/api/projects', {
      headers: { origin },
      data: {
        action: 'create',
        templateId,
        name: 'Multi ' + Date.now() + templateId,
      },
    })
  ).json();
  assert.ok(id);
  await p.goto(origin + '/?studio=1&project=' + id);
  await frame.locator('main').first().waitFor();
  await btn('Edit').click();
  await btn('Footer', p.getByRole('group', { name: 'Shared layout' })).waitFor();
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
const wait = async () => p.waitForTimeout(300);
const set = async (name, n) => {
  const input = control(name);
  if (!(await input.isVisible())) await btn('Size and position', toolbar).click();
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
const heading = frame.locator('.page-heading h1[data-template-key]').first(),
  caption = frame.locator('.page-heading .eyebrow[data-template-key]').first(),
  status = frame
    .locator('.page-heading .page-status[data-template-key]')
    .first();
const members = [caption, heading, status];
const rectangles = () => Promise.all(members.map(bounds));
const key = async (k) => {
  await p.keyboard.press(k);
  await wait();
};
const cmd = async (name) => {
  await btn(name, toolbar).click();
  await wait();
};
const count = async (n) => {
  await wait();
  assert.equal(await p.locator('.multi-outline').count(), n > 1 ? n : 0);
  assert.equal(await p.locator('.object-bounds').count(), n ? 1 : 0);
};
const compare = (before, after, x = 0, y = 0) =>
  before.forEach((r, i) => {
    eq(after[i].x, r.x + x);
    eq(after[i].y, r.y + y);
    eq(after[i].width, r.width);
    eq(after[i].height, r.height);
  });
const flat = (rs) =>
  rs.map(({ x, y, width, height }) => [x, y, width, height].map(Math.round));
try {
  await start('regelerate');
  await pick('Judging');
  await wait();
  let original = await rectangles();
  console.log('initial', flat(original));
  await heading.click();
  await key('ArrowRight');
  eq((await bounds(heading)).left, original[1].left + 1);
  await key('Control+z');
  compare(original, await rectangles());
  await key('Control+Shift+z');
  eq((await bounds(heading)).left, original[1].left + 1);
  await key('Control+z');
  compare(original, await rectangles());
  await key('Control+y');
  eq((await bounds(heading)).left, original[1].left + 1);
  await key('Control+z');
  compare(original, await rectangles());
  await key('Escape');
  await caption.click();
  await key('Shift+ArrowUp');
  original = await rectangles();
  await heading.click({ modifiers: ['Shift'] });
  await count(2);
  assert.ok(await btn('Distribute vertically', toolbar).isDisabled());
  await cmd('Group');
  await status.click({ modifiers: ['Control'] });
  await count(3);
  // A group plus an object are two units. Align the outer edges and
  // verify the first two members keep their relative positions.
  assert.ok(await btn('Distribute vertically', toolbar).isDisabled());
  await p
    .locator('.multi-align')
    .getByRole('button', { name: 'Right' })
    .click();
  await wait();
  const pair = await rectangles();
  compare(original.slice(0, 2), pair);
  eq(pair[2].right, original[0].right);
  await key('Control+z');
  compare(original, await rectangles());
  await key('Control+z');
  assert.ok(await btn('Distribute vertically', toolbar).isEnabled());
  await shot('selected');
  await status.click({ modifiers: ['Control'] });
  await count(2);
  await status.click({ modifiers: ['Shift'] });
  await count(3);
  await key('Control+g');
  await btn('Ungroup', toolbar).waitFor();
  await shot('group');
  await key('Control+z');
  await btn('Group', toolbar).waitFor();
  await key('Control+y');
  await btn('Ungroup', toolbar).waitFor();
  await key('Escape');
  await count(0);
  await heading.click();
  await count(3);
  await gesture(heading, 19, 32);
  compare(original, await rectangles(), 19, 32);
  await key('Control+z');
  compare(original, await rectangles());
  await key('Control+Shift+z');
  compare(original, await rectangles(), 19, 32);
  await key('Control+z');
  await set('Horizontal offset', 24);
  compare(original, await rectangles(), 24, 0);
  await key('Control+z');
  compare(original, await rectangles());
  await resize('bottom right', -95, 46, true);
  compare(original, await rectangles());
  await count(3);
  await resize('bottom right', -95, 46);
  const resized = await rectangles();
  console.log('resize', flat(resized));
  const ux = Math.min(...original.map((v) => v.x)),
    uy = Math.min(...original.map((v) => v.y));
  const fx = 1 - 95 / (Math.max(...original.map((v) => v.right)) - ux),
    fy = 1 + 46 / (Math.max(...original.map((v) => v.bottom)) - uy);
  resized.forEach((v, i) => {
    eq(v.width, original[i].width * fx);
    eq(v.height, original[i].height * fy);
    eq(v.x, ux + (original[i].x - ux) * fx);
    eq(v.y, uy + (original[i].y - uy) * fy);
  });
  await key('Control+z');
  compare(original, await rectangles());
  await cmd('Align center');
  const centered = await rectangles();
  centered.forEach((v) =>
    eq(v.left + v.width / 2, centered[0].left + centered[0].width / 2),
  );
  await cmd('Distribute vertically');
  const spaced = await rectangles();
  assert.ok(Math.abs(spaced[1].top - centered[1].top) > 3);
  eq(spaced[1].top - spaced[0].bottom, spaced[2].top - spaced[1].bottom);
  await shot('spaced');
  await key('Control+z');
  compare(centered, await rectangles());
  await key('Control+z');
  compare(original, await rectangles());
  await save();
  await p.reload();
  await btn('Edit').click();
  await btn('Footer', p.getByRole('group', { name: 'Shared layout' })).waitFor();
  await wait();
  await heading.click();
  await count(3);
  await btn('Ungroup', toolbar).waitFor();
  await key('Control+Shift+g');
  await btn('Group', toolbar).waitFor();
  await key('Escape');
  await heading.click();
  await count(1);
  await key('Control+z');
  await count(3);
  await key('Control+y');
  await btn('Group', toolbar).waitFor();
  await key('Escape');
  const viewport = await p
    .locator('iframe[title="Website canvas"]')
    .boundingBox();
  const rs = await rectangles();
  await p.mouse.move(
    viewport.x + 16,
    viewport.y + Math.min(...rs.map((r) => r.top)) - 20,
  );
  await p.mouse.down();
  await p.mouse.move(
    viewport.x + viewport.width - 26,
    viewport.y + Math.max(...rs.map((r) => r.bottom)) + 12,
    { steps: 10 },
  );
  await shot('marquee');
  await p.mouse.up();
  await count(3);
  await cmd('Group');
  await cmd('Ungroup');
  await key('Escape');
  await save();
  await pick('Home');
  const pictures = frame.locator('main img[data-template-key]');
  const pics = [0, 1, 2].map((i) => pictures.nth(i));
  await pics[0].scrollIntoViewIfNeeded();
  await pics[0].click();
  await pics[1].click({ modifiers: ['Shift'] });
  await pics[2].click({ modifiers: ['Shift'] });
  await count(3);
  await cmd('Align middle');
  await cmd('Distribute horizontally');
  const aligned = (await Promise.all(pics.map(bounds))).sort(
    (a, b) => a.left - b.left,
  );
  assert.equal(
    await pics[1].evaluate((n) => getComputedStyle(n.parentElement).overflow),
    'visible',
  );
  aligned.forEach((v) =>
    eq(v.top + v.height / 2, aligned[0].top + aligned[0].height / 2),
  );
  eq(aligned[1].left - aligned[0].right, aligned[2].left - aligned[1].right);
  await shot('horizontal');
  await cmd('Group');
  await save();
  await p.locator('.nb-size').click();
  await p.getByRole('option', { name: /Phone/ }).click();
  await wait();
  await pics[0].scrollIntoViewIfNeeded();
  await pics[0].click();
  await count(3);
  const phone = await Promise.all(pics.map(bounds));
  await key('ArrowRight');
  compare(phone, await Promise.all(pics.map(bounds)), 1, 0);
  await key('Control+z');
  compare(phone, await Promise.all(pics.map(bounds)));
  await shot('phone');
  assert.deepEqual(errors, []);
  console.log(
    'Passed Ctrl+Z from the iframe, redo to/from clean state, Shift and Ctrl selection, persisted groups, drag, resize, both distribution axes, alignment, marquee, and one-step history.',
  );
} catch (err) {
  await shot('failure');
  console.log('toolbar', await toolbar.allInnerTexts());
  throw err;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
