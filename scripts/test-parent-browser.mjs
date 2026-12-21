import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from './preview-studio.mjs';
const dir = await mkdtemp(path.resolve('work/parent-test-'));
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
        name: 'Parent ' + Date.now() + templateId,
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

const bound = frame.locator('[data-quick-bound]');
const highlight = p.locator('.canvas-drop-target');
const target = frame.locator('.pending-content').first();
const moved = frame.locator('[data-canvas-moved]');
const statusKey = async (v) => v.getAttribute('data-template-key');
const dragTo = async (el, to, option = {}) => {
  const a = await el.boundingBox(),
    b = await to.boundingBox();
  const x = a.x + a.width / 2,
    y = a.y + a.height / 2;
  const endX = option.x ?? b.x + b.width / 2,
    endY = option.y ?? b.y + b.height / 2;
  await p.mouse.move(x, y);
  if (option.alt) await p.keyboard.down('Alt');
  await p.mouse.down();
  await p.mouse.move(endX, endY, { steps: 10 });
  await wait();
  if (option.alt || option.skip) assert.equal(await highlight.count(), 0);
  else {
    await highlight.waitFor();
    const shape = await highlight.boundingBox();
    console.log('drop', await highlight.innerText(), flat([shape, b]));
    eq(shape.x, b.x);
    eq(shape.y, b.y);
    eq(shape.width, b.width);
    eq(shape.height, b.height);
    if (option.shot) await shot(option.shot);
  }
  if (option.cancel) await p.keyboard.press('Escape');
  await p.mouse.up();
  if (option.alt) await p.keyboard.up('Alt');
  await wait();
  assert.equal(await highlight.count(), 0);
};
try {
  await start('regelerate');
  await pick('Judging');
  await heading.click();
  await cmd('Select parent');
  assert.equal(await statusKey(bound), 'import-main-0:0');
  await cmd('Select top parent');
  assert.equal(await bound.getAttribute('data-layer-id'), 'import-main-0');
  await shot('top');
  // Drag a frame by the child that covers it, then undo the frame move.
  const outerY = (await bounds(bound)).top;
  const middle = await heading.boundingBox();
  await p.mouse.move(middle.x + 90, middle.y + 20);
  await p.mouse.down();
  await p.mouse.move(middle.x + 90, middle.y + 40, { steps: 5 });
  await p.mouse.up();
  await wait();
  eq((await bounds(bound)).top, outerY + 20);
  assert.equal(await bound.getAttribute('data-layer-id'), 'import-main-0');
  await key('Control+z');
  await heading.click();
  assert.equal(await statusKey(bound), await statusKey(heading));
  await key('Alt+ArrowUp');
  assert.equal(await statusKey(bound), 'import-main-0:0');
  await key('Alt+Shift+ArrowUp');
  assert.equal(await bound.getAttribute('data-layer-id'), 'import-main-0');
  await key('Escape');
  // A duplicate starts life in a display:contents placement wrapper.
  // It can move independently of the original, even with identical bounds.
  await heading.click();
  await key('Control+d');
  const duplicate = frame.locator('[data-canvas-copy]').first();
  await duplicate.waitFor();
  const duplicateBox = await bounds(duplicate);
  await cmd('Detach from parent');
  eq((await bounds(duplicate)).x, duplicateBox.x);
  eq((await bounds(duplicate)).y, duplicateBox.y);
  assert.equal(
    await frame
      .locator('.page-css-root > [data-canvas-instance] > [data-canvas-moved]')
      .count(),
    1,
  );
  await dragTo(duplicate, target);
  assert.equal(await target.locator('[data-canvas-copy]').count(), 1);
  assert.equal(await heading.count(), 1);
  await cmd('Select top parent');
  assert.equal(await bound.getAttribute('data-layer-id'), 'import-main-1');
  await key('Escape');
  await duplicate.click({ position: { x: 12, y: 16 } });
  await key('Delete');
  assert.equal(await duplicate.count(), 0);
  await save();
  await start('regelerate');
  await pick('Judging');
  const initial = await bounds(status);
  await status.click();
  await cmd('Detach from parent');
  await count(1);
  eq((await bounds(moved)).x, initial.x);
  eq((await bounds(moved)).y, initial.y);
  assert.equal(await frame.locator('.page-css-root > .page-status').count(), 1);
  await key('Control+z');
  await status.waitFor();
  await key('Escape');
  await dragTo(status, target, { cancel: true });
  assert.equal(await moved.count(), 0);
  await dragTo(status, target, { alt: true, cancel: true });
  await dragTo(status, target, { shot: 'highlight' });
  await wait();
  await count(1);
  assert.equal(await target.locator('.page-status').count(), 1);
  const incoming = await bounds(moved),
    dest = await bounds(target);
  eq(incoming.x + incoming.width / 2, dest.x + dest.width / 2);
  eq(incoming.y + incoming.height / 2, dest.y + dest.height / 2);
  await cmd('Select parent');
  assert.equal(await statusKey(bound), await statusKey(target));
  await shot('parent');
  await key('Control+z');
  assert.equal(await moved.count(), 0);
  await key('Control+y');
  await moved.waitFor();
  await key('Escape');
  await moved.click();
  await cmd('Detach from parent');
  eq((await bounds(moved)).x, incoming.x);
  eq((await bounds(moved)).y, incoming.y);
  await key('Control+z');
  await key('Control+z');
  await key('Escape');
  await start('regelerate');
  await pick('Judging');
  await btn('Reusable blocks').click();
  await p.locator('.ds-presets button').nth(2).click();
  await wait();
  const left = frame.locator('.dt-stack').first(),
    right = frame.locator('.dt-stack').nth(1);
  const first = left.locator('.dt-heading'),
    text = left.locator('.dt-text');
  await first.click();
  await text.click({ modifiers: ['Shift'] });
  await cmd('Group');
  // Focusing the group can scroll the iframe. Measure the destination in
  // the same viewport that dragTo will use.
  const orig = await bounds(first),
    r = await bounds(right);
  await dragTo(first, right, {
    y: (await right.boundingBox()).y + orig.height / 2,
    shot: 'group',
  });
  await count(2);
  assert.equal(await right.locator('[data-canvas-moved]').count(), 2);
  await shot('group-moved');
  const placed = await bounds(right.locator('[data-canvas-moved]').first());
  eq(placed.x, r.x);
  eq(placed.y, r.y);
  await cmd('Detach from parent');
  await count(2);
  eq((await bounds(moved.first())).x, r.x);
  assert.equal(await right.locator('[data-canvas-moved]').count(), 0);
  await key('Control+z');
  assert.equal(await right.locator('[data-canvas-moved]').count(), 2);
  await key('Control+z');
  assert.equal(await left.locator('[data-design-block]').count(), 2);
  await key('Control+y');
  await key('Escape');
  await dragTo(status, right);
  assert.equal(await right.locator('.page-status').count(), 1);
  await cmd('Select parent');
  assert.equal(
    await bound.getAttribute('data-design-block'),
    await right.getAttribute('data-design-block'),
  );
  await key('Escape');
  await save();
  await p.reload();
  await btn('Edit').click();
  await btn('Footer', p.getByRole('group', { name: 'Shared layout' })).waitFor();
  await moved.first().waitFor();
  assert.equal(await right.locator('[data-canvas-moved]').count(), 3);
  await right
    .locator('[data-canvas-moved].dt-heading')
    .click({ position: { x: 25, y: 10 } });
  await count(2);
  await pick('Home');
  assert.equal(await moved.count(), 0);
  // Reach containers beyond the initial viewport, and cancel without editing.
  const title = frame.locator('main h1[data-template-key]').first();
  const pos = await title.boundingBox(),
    view = await p.locator('iframe[title="Website canvas"]').boundingBox();
  await p.mouse.move(pos.x + 20, pos.y + 14);
  await p.mouse.down();
  await p.mouse.move(pos.x + 22, view.y + view.height - 10, { steps: 10 });
  await p.waitForTimeout(450);
  assert.ok(
    await title.evaluate((n) => n.ownerDocument.defaultView.scrollY > 30),
  );
  await p.keyboard.press('Escape');
  await p.mouse.up();
  await wait();
  assert.equal(await moved.count(), 0);
  assert.equal(await highlight.count(), 0);

  const inspect = async (el) =>
    el.evaluate((n) => {
      const css = n.ownerDocument.defaultView.getComputedStyle(n);
      return Object.fromEntries(
        [
          'color',
          'background-color',
          'font-family',
          'font-size',
          'font-weight',
          'letter-spacing',
          'text-transform',
          'line-height',
          'border-top',
          'border-radius',
          'box-shadow',
          'text-align',
          'padding-top',
          'padding-left',
          'opacity',
          'text-shadow',
          'font-style',
        ].map((k) => [k, css.getPropertyValue(k)]),
      );
    });
  async function checkLooks(el, original, position) {
    const box = await bounds(el);

    assert.deepEqual(await inspect(el), original);
    for (const key of ['width', 'height', 'x', 'y'])
      eq(box[key], position[key]);
  }
  // Stress both loss of source styling and conflicting destination rules.
  for (const template of ['regelerate', 'swiss']) {
    await start(template);
    await pick('Judging');
    await wait();
    await frame.locator('body').evaluate((el) => {
      const style = el.ownerDocument.createElement('style');
      style.textContent =
        '.page-heading .eyebrow{font:italic 14px Georgia;letter-spacing:2px;color:#473218;border:2px solid #555;padding:6px;border-radius:9px;box-shadow:0 1px 4px #3333;background:#eedcbb;text-shadow:0 1px 2px #ccc}.pending-content .eyebrow,.pending-content .page-status{background:#e00;color:white;font:600 38px Arial;line-height:2.1;text-transform:lowercase;padding:29px;max-width:30px;min-height:250px;margin:80px;opacity:.3;border:4px dotted red;border-radius:50%;text-align:right}';
      el.ownerDocument.head.appendChild(style);
    });
    await caption.click();
    await status.click({ modifiers: ['Shift'] });
    await cmd('Group');
    await count(2);
    const looks = [await inspect(caption), await inspect(status)];
    const a = await status.boundingBox(),
      b = await target.boundingBox();
    await p.mouse.move(a.x + 30, a.y + a.height / 2);
    await p.mouse.down();
    await p.mouse.move(b.x + b.width / 2, b.y + b.height * 0.65, { steps: 14 });
    await wait();
    console.log(template, 'highlight', await highlight.allInnerTexts());
    await highlight.waitFor();
    const positions = [await bounds(caption), await bounds(status)];
    await p.mouse.up();
    await wait();
    await wait();
    const restored = [
      frame.locator('[data-canvas-moved].eyebrow'),
      frame.locator('[data-canvas-moved].page-status'),
    ];
    await shot('dropped-' + template);
    for (const [i, obj] of restored.entries())
      await checkLooks(obj, looks[i], positions[i]);
    await key('Control+z');
    await status.waitFor();
    await key('Control+y');
    await moved.first().waitFor();
    for (const [i, obj] of restored.entries())
      await checkLooks(obj, looks[i], positions[i]);
    await cmd('Detach from parent');
    for (const [i, obj] of restored.entries())
      await checkLooks(obj, looks[i], positions[i]);
  }

  for (const name of ['notebook-purple', 'notebook-white']) {
    await start(name);
    const drawing = frame.locator('svg#assembly-diagram');
    await drawing.locator('path').first().waitFor({ state: 'attached' });
    await drawing.click({ force: true });
    await wait();
    await cmd('Detach from parent');
    await frame.locator('svg#assembly-diagram[data-canvas-moved]').waitFor();
    await drawing.locator('path').first().waitFor({ state: 'attached' });
    assert.equal(await drawing.locator('.assembly-phase').count(), 1);
    await key('Control+z');
    await drawing.locator('path').first().waitFor({ state: 'attached' });
    assert.equal(await drawing.locator('.assembly-phase').count(), 1);
    assert.equal(await drawing.getAttribute('data-canvas-moved'), null);
  }
  console.log('Passed styled group transfers and animated SVG moves.');
  assert.deepEqual(errors, []);
  console.log(
    'Passed parent selection, drop feedback, cancellation, detaching, groups, undo, redo, reloading and page isolation.',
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
