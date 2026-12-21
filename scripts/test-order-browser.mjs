import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from './preview-studio.mjs';
const dir = await mkdtemp(path.resolve('work/order-test-'));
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
        name: 'Order ' + Date.now() + templateId,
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
const wait = async () => p.waitForTimeout(300);
const bounds = async (el) =>
  el.evaluate((n) => n.getBoundingClientRect().toJSON());
const eq = (v, n) =>
  assert.ok(Math.abs(v - n) <= 1.1, 'Expected ' + n + ' got ' + v);
const heading = frame.locator('.page-heading h1[data-template-key]').first(),
  caption = frame.locator('.page-heading .eyebrow[data-template-key]').first(),
  status = frame
    .locator('.page-heading .page-status[data-template-key]')
    .first();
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
const flat = (rs) =>
  rs.map(({ x, y, width, height }) => [x, y, width, height].map(Math.round));

const order = p.getByRole('dialog', { name: 'Layer order' });
const choices = order.locator('.order-list button');
const copies = frame.locator('[data-canvas-copy]');
const bound = frame.locator('[data-quick-bound]');
const inspect = async () =>
  bound.evaluateAll((els) =>
    els.map((n) => n.dataset.designBlock || n.dataset.templateKey),
  );
const action = async (name) => {
  await cmd('Order');
  await btn(name, order).click();
  await wait();
};
try {
  await start('regelerate');
  await pick('Judging');
  // A translated template element can be in front despite coming first
  // in the source. Order must follow the pixels on the canvas.
  await caption.click();
  await control('Vertical offset').fill('55');
  await control('Vertical offset').press('Enter');
  await wait();
  const nativePaint = () =>
    caption.evaluate((n) => {
      const r = n.getBoundingClientRect();
      return n.ownerDocument
        .elementsFromPoint(r.left + 40, r.top + 8)
        .filter((el) => el.matches('.page-heading .eyebrow,.page-heading h1'))
        .map((el) => el.localName);
    });
  const native = await nativePaint();
  assert.equal(native.length, 2);
  console.log('Native order', native);
  await action(native[0] === 'p' ? 'Send to back' : 'Bring to front');
  assert.deepEqual(await nativePaint(), [...native].reverse());
  await key('Control+z');
  await key('Control+z');
  await key('Escape');
  await heading.click();
  for (let i = 0; i < 2; i++) {
    await key('Control+d');
    // Make the copies cover the original exactly.
    for (const field of ['Horizontal offset', 'Vertical offset']) {
      await control(field).fill('-20');
      await control(field).press('Enter');
      await wait();
    }
  }
  await count(1);
  assert.equal(await copies.count(), 2);
  const labels = await copies.evaluateAll((els) =>
    els.map((n) => n.dataset.designBlock),
  );
  const [a, b, c] = [
    await heading.getAttribute('data-template-key'),
    ...labels,
  ];
  const rects = () =>
    Promise.all([heading, copies.nth(0), copies.nth(1)].map(bounds));
  const original = await rects();
  console.log('initial', flat(original));
  const x = original[0].x + 110,
    y = original[0].top + 26;
  assert.deepEqual(
    flat(original),
    flat([original[0], original[0], original[0]]),
  );
  const canvas = await p
    .locator('iframe[title="Website canvas"]')
    .boundingBox();
  const at = [x + canvas.x, y + canvas.y];
  const paint = async () =>
    frame
      .locator('main')
      .first()
      .evaluate(
        (n, [x, y]) =>
          n.ownerDocument
            .elementsFromPoint(x, y)
            .filter((e) => e.matches('.page-heading h1,[data-canvas-copy]'))
            .map((e) => e.dataset.designBlock || e.dataset.templateKey),
        [x, y],
      );
  const check = async (expected) => {
    const actual = await paint();
    console.log(
      'front first',
      actual.map((v) => [a, b, c].indexOf(v)),
    );
    assert.deepEqual(actual, expected);
    assert.deepEqual(flat(await rects()), flat(original));
  };
  await check([c, b, a]);
  await cmd('Order');
  assert.ok(await btn('Bring to front', order).isDisabled());
  assert.equal(await choices.filter({ hasText: 'Judging' }).count(), 3);
  await choices.last().hover();
  await p.locator('.order-preview').waitFor();
  await shot('overlap');
  // A group made from the front and back objects must gather both
  // members when moved forward, without inverting their internal order.
  await choices.last().click({ modifiers: ['Shift'] });
  await wait();
  await key('Control+g');
  await action('Bring to front');
  await check([c, a, b]);
  await key('Control+z');
  await key('Control+z');
  await key('Escape');
  await p.mouse.click(...at, { button: 'right' });
  await wait();
  await choices.last().click();
  await wait();
  assert.deepEqual(await inspect(), [a]);
  await action('Bring to front');
  await check([a, c, b]);
  await action('Send backward');
  await check([c, a, b]);
  await action('Send to back');
  await check([c, b, a]);
  await action('Bring forward');
  await check([c, a, b]);
  await key('Control+z');
  await check([c, b, a]);
  await key('Control+y');
  await check([c, a, b]);
  await key('Control+BracketRight');
  await check([a, c, b]);
  await key('Control+Shift+BracketLeft');
  await check([c, b, a]);
  await key('Control+Shift+BracketRight');
  await check([a, c, b]);
  await key('Control+BracketLeft');
  await check([c, a, b]);
  await key('Escape');
  await p.mouse.click(...at, { button: 'right' });
  await wait();
  assert.equal(await choices.count(), 3);
  await shot('right-click');
  await choices.nth(1).click();
  await wait();
  assert.deepEqual(await inspect(), [a]);
  await check([c, a, b]);
  const cycle = async (target) => {
    await p.keyboard.down('Alt');
    await p.mouse.click(...at);
    await p.keyboard.up('Alt');
    await wait();
    assert.deepEqual(await inspect(), [target]);
  };
  await cycle(b);
  await cycle(c);
  await cycle(a);
  // A drag on the covered selection must move that layer, not the top copy.
  await p.mouse.move(...at);
  await p.mouse.down();
  await p.mouse.move(at[0] + 32, at[1], { steps: 6 });
  await p.mouse.up();
  await wait();
  const shifted = await rects();
  // Snap guides can correct the pointer delta by up to five pixels.
  assert.ok(Math.abs(shifted[0].left - original[0].left - 32) <= 5);
  assert.deepEqual(await inspect(), [a]);
  eq(shifted[2].left, original[2].left);
  await key('Control+z');
  await check([c, a, b]);
  await cmd('Order');
  await key('Escape');
  await count(1);
  assert.equal(await order.count(), 0);
  await cmd('Order');
  await choices.last().click({ modifiers: ['Shift'] });
  await wait();
  await count(2);
  await key('Control+g');
  await action('Bring to front');
  await check([a, b, c]);
  await cmd('Order');
  assert.equal(await choices.filter({ hasText: 'Judging' }).count(), 2);
  await shot('group');
  await btn('Send to back', order).click();
  await wait();
  await check([c, a, b]);
  await key('Control+z');
  await check([a, b, c]);
  await key('Control+y');
  await check([c, a, b]);
  await key('Escape');
  await p.mouse.click(...at);
  await wait();
  await count(1);
  await action('Send backward');
  await check([a, b, c]);
  await save();
  await p.reload();
  await btn('Edit').click();
  await btn('Footer').waitFor();
  await heading.waitFor();
  await wait();
  await check([a, b, c]);
  await p.mouse.click(...at);
  await wait();
  await count(2);
  await cmd('Order');
  await choices.filter({ hasText: 'Judging' }).last().click();
  await wait();
  assert.deepEqual(await inspect(), [c]);
  await key('Control+d');
  assert.equal(await copies.count(), 3);
  await key('Delete');
  await check([a, b, c]);
  await key('Escape');
  await btn('Preview').click();
  await wait();
  // Preview closes the properties panel, so the responsive template
  // reflows. Compare the paint order, then check positions back in Edit.
  assert.deepEqual(await paint(), [a, b, c]);
  await btn('Preview').click();
  await wait();
  await check([a, b, c]);
  await pick('Home');
  assert.equal(await copies.count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    'Passed real paint order, keyboard shortcuts, menu picking, Alt cycling, grouping, undo, preview, save and page isolation.',
  );
} catch (e) {
  await shot('failure');
  console.log(
    'toolbar',
    await toolbar.allInnerTexts(),
    await p.locator('.nb-toast').allInnerTexts(),
  );
  throw e;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
