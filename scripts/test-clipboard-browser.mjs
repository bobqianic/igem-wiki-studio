import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from './preview-studio.mjs';
const dir = await mkdtemp(path.resolve('work/clipboard-test-'));
console.log('Fixture:', dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({
  viewport: { width: 1320, height: 900 },
});
const p = await context.newPage();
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
        name: 'Clipboard ' + Date.now() + templateId,
      },
    })
  ).json();
  assert.ok(id);
  await p.goto(origin + '/?studio=1&project=' + id);
  // A blank site's main has no height until the first section is added.
  if (templateId === 'blank')
    await frame.getByRole('button', { name: 'Add a section', exact: true }).waitFor();
  else await frame.locator('main').first().waitFor();
  await btn('Edit').click();
  await p.getByRole('heading', { name: 'Site theme', exact: true }).waitFor();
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
  if (dy === 125) {
    assert.ok((await p.locator('.frame-guide').count()) > 0);
    await shot('growing');
  }
  if (cancel) await p.keyboard.press('Escape');
  await p.mouse.up();
  await p.keyboard.up('Alt');
  await wait();
}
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
const copies = frame.locator('[data-canvas-instance] > [data-canvas-copy]');
const parent = frame.locator('.page-heading').first();
const fits = async (child, box = parent) => {
  const a = await bounds(child),
    b = await bounds(box);
  console.log('containment', flat([a, b]));
  assert.ok(
    a.left >= b.left - 1 &&
      a.top >= b.top - 1 &&
      a.right <= b.right + 1 &&
      a.bottom <= b.bottom + 1,
    'parent should enclose the child',
  );
};
const copied = async (n) => {
  await wait();
  console.log(
    'copies',
    await copies.count(),
    await p.locator('.nb-toast').allInnerTexts(),
  );
  assert.equal(await copies.count(), n);
};
// A running effect must be copied at layout size, not at the sampled frame.
const pageBox = async (locator) =>
  locator.evaluate((el) => {
    const win = el.ownerDocument.defaultView,
      r = el.getBoundingClientRect();
    return {
      x: r.left + win.scrollX,
      y: r.top + win.scrollY,
      width: r.width,
      height: r.height,
    };
  });
const paint = async (locator) =>
  locator.evaluate((el) => {
    const style = el.ownerDocument.defaultView.getComputedStyle(el);
    return Object.fromEntries(
      [
        'font-family',
        'color',
        'font-size',
        'font-weight',
        'font-style',
        'line-height',
        'text-transform',
        'letter-spacing',
        'border-left',
        'border-radius',
        'box-shadow',
        'padding',
        'background-color',
        'background-image',
        'white-space',
        'text-align',
      ].map((k) => [k, style.getPropertyValue(k)]),
    );
  });
const running = async (locator) =>
  locator.evaluate((el) =>
    el
      .getAnimations()
      .some(
        (a) =>
          a.playState === 'running' &&
          a.effect.getTiming().iterations === Infinity,
      ),
  );
const checkArt = async (wrapper) => {
  const art = wrapper
    .frameLocator('iframe.ds-art-frame')
    .locator('svg#assembly-diagram');
  await art.locator('path').first().waitFor({ state: 'attached' });
  assert.equal(await art.locator('.assembly-phase').count(), 1);
  const state = async () =>
    art.evaluate((el) => {
      const scene = el.querySelector(':scope > g');
      return Number(scene.style.opacity) > 0.05
        ? [...scene.querySelectorAll('[data-fibre] > g')]
            .map((node) => node.getAttribute('transform'))
            .join('|')
        : null;
    });
  let first;
  for (let i = 0; i < 25; i++) {
    const frame = await state();
    if (first && frame && first !== frame) return;
    if (frame) first = frame;
    await p.waitForTimeout(200);
  }
  assert.fail('Visible SVG paths must advance in their own frame');
};

try {
  await start('regelerate');
  await pick('Judging');
  await wait();
  const orig = await rectangles(),
    before = await bounds(parent);
  console.log('before', flat([...orig, before]));
  await heading.click();
  await key('Control+d');
  await copied(1);
  await count(1);
  assert.equal(await copies.first().innerText(), await heading.innerText());
  compare([orig[1]], [await bounds(copies.first())], 20, 20);
  await key('Shift+ArrowRight');
  compare([orig[1]], [await bounds(copies.first())], 30, 20);
  await fits(copies.first());
  await key('Delete');
  await copied(0);
  await key('Control+z');
  await copied(1);
  await key('Control+z');
  await key('Control+z');
  await copied(0);
  await heading.click();
  await key('Delete');
  assert.equal(await heading.count(), 0);
  await key('Control+z');
  await heading.waitFor();
  await heading.click();
  await cmd('Object actions');
  await shot('actions');
  await cmd('Copy');
  await key('Control+v');
  await copied(1);
  await key('Control+z');
  await copied(0);
  await caption.click();
  await heading.click({ modifiers: ['Shift'] });
  await status.click({ modifiers: ['Control'] });
  await count(3);
  await key('Control+g');
  await key('Control+c');
  await key('Control+d');
  await copied(3);
  await count(3);
  await btn('Ungroup', toolbar).waitFor();
  await key('ArrowDown');
  compare(orig, await rectangles());
  await key('Delete');
  await copied(0);
  compare(orig, await rectangles());
  await key('Control+z');
  await copied(3);
  await key('Control+z');
  await key('Control+z');
  await copied(0);
  await key('Escape');
  await heading.click();
  await count(3);
  await key('Delete');
  for (const m of members) assert.equal(await m.count(), 0);
  await key('Control+z');
  compare(orig, await rectangles());
  await pick('Home');
  await key('Control+v');
  await copied(3);
  await count(3);
  await btn('Ungroup', toolbar).waitFor();
  compare(
    orig,
    await Promise.all([0, 1, 2].map((i) => pageBox(copies.nth(i)))),
  );
  await shot('across');
  await save();
  await p.reload();
  await btn('Edit').click();
  await btn('Footer').waitFor();
  await copied(3);
  await copies.nth(1).click();
  await count(3);
  await key('Control+Shift+g');
  await key('Escape');
  await copies.nth(1).click();
  await count(1);
  await cmd('Edit text');
  const input = frame.getByLabel('Edit text on canvas');
  await input.fill('A separate title');
  await input.press('Control+a');
  await input.press('Delete');
  assert.equal(await input.textContent(), '');
  await input.fill('Independent title');
  await btn('Done').click();
  await wait();
  assert.equal(await copies.nth(1).innerText(), 'Independent title');
  await save();
  await pick('Judging');
  assert.equal(await heading.innerText(), 'Judging');
  await copied(0);
  await heading.click();
  await count(3);
  await key('Control+Shift+g');
  await key('Escape');
  await status.click();
  await count(1);
  await gesture(status, 8, 125);
  await fits(status);
  await shot('down');
  assert.ok((await bounds(parent)).height > before.height + 40);
  eq((await bounds(status)).top, orig[2].top + 125);
  await key('Control+z');
  compare([...orig, before], [...(await rectangles()), await bounds(parent)]);
  await caption.click();
  await set('Horizontal offset', -30);
  await set('Vertical offset', -90);
  await fits(caption);
  await shot('up');
  eq((await bounds(caption)).left, orig[0].left - 30);
  eq((await bounds(caption)).top, orig[0].top - 90);
  await key('Control+z');
  await key('Control+z');
  compare(orig, await rectangles());
  await status.click();
  await gesture(status, 12, 125);
  await save();
  await p.reload();
  await parent.waitFor();
  await wait();
  await fits(status);
  await start('regelerate');
  const title = frame.locator('main h1[data-template-key]').first();
  await title.click({ position: { x: 20, y: 14 } });
  await key('Control+d');
  await copied(1);
  assert.equal(
    (await copies.first().textContent()).replace(/\s/g, ''),
    (await title.textContent()).replace(/\s/g, ''),
  );
  assert.ok((await copies.first().locator('span').count()) > 0);
  await shot('rich');
  await key('Control+z');
  await copied(0);
  const img = frame.locator('main img[data-template-key]').first();
  await img.scrollIntoViewIfNeeded();
  await img.click();
  await key('Control+d');
  await copied(1);
  const picture = copies.first();
  const newPicture = frame.locator('[data-canvas-instance] img').first();
  assert.equal(
    await newPicture.getAttribute('alt'),
    await img.getAttribute('alt'),
  );
  assert.ok(await newPicture.evaluate((e) => e.naturalWidth > 0));
  await key('Control+z');
  await copied(0);
  await key('Escape');
  const svg = frame.locator('main svg[data-template-key]').first();
  if (await svg.count()) {
    await svg.scrollIntoViewIfNeeded();
    await svg.click({ position: { x: 8, y: 8 } });
    await key('Control+d');
    await copied(1);
    assert.equal(await picture.locator('.ds-art-frame').count(), 1);
    await key('Control+z');
    await copied(0);
  }
  await start('regelerate');
  await btn('Reusable blocks').click();
  await p.locator('.ds-presets button').first().click();
  const row = frame.locator('.dt-stack').first(),
    tile = frame.locator('.dt-heading').first();
  await tile.waitFor();
  await wait();
  await p.locator('summary').filter({ hasText: 'Placements' }).first().click();
  await p
    .getByRole('combobox', { name: 'Show on', exact: true })
    .first()
    .click();
  await p.getByRole('option', { name: 'All pages', exact: true }).click();
  await wait();
  const size = await bounds(row);
  await tile.click();
  await set('Vertical offset', size.height);
  await fits(tile, row);
  await key('Control+z');
  eq((await bounds(row)).height, size.height);
  await key('Control+c');
  await key('Delete');
  assert.equal(await tile.count(), 0);
  await pick('Judging');
  await tile.waitFor();
  await key('Control+v');
  await copied(1);
  await save();
  await p.reload();
  await btn('Edit').click();
  await btn('Footer').waitFor();
  await copied(1);
  await pick('Home');
  assert.equal(await tile.count(), 0);
  await pick('Judging');
  assert.equal(await frame.locator('.dt-heading').count(), 2);
  assert.deepEqual(errors, []);
  console.log(
    'Passed editable image, SVG and component copies and page-local deletion.',
  );

  console.log(
    'Passed clipboard, groups, undo, page switching, independent copies, deletion, native text input, frame growth, persistence.',
  );
  {
    await start('regelerate');
    const sourceURL = p.url();
    const title = frame.locator('main h1[data-template-key]').first(),
      art = frame.locator('svg#assembly-diagram');
    await wait();
    await title.evaluate((el) => {
      const sheet = el.ownerDocument.createElement('style');
      sheet.textContent =
        '.hero h1{border-left:3px dashed #194299;border-radius:6.5px 4px 12px 0;box-shadow:0 2px 11px #0003;padding:4px 8px 12px 3px;background:linear-gradient(135deg,#ebefea,#eadcc4);letter-spacing:-1.25px} .hero h1 em {color: #365467; font-family:Georgia; font-size: 53.5px;}';
      el.ownerDocument.head.append(sheet);
    });
    await wait();
    const source = [await pageBox(title), await pageBox(art)];
    const looks = [await paint(title), await paint(art)];
    const emphasis = await paint(title.locator('em').first());
    await title.click({ position: { x: 20, y: 14 } });
    const panel = p.locator('.nb-properties');
    await panel
      .locator('summary:visible')
      .filter({ hasText: /Advanced settings/ })
      .first()
      .click();
    await panel.getByRole('combobox', { name: 'Effect', exact: true }).click();
    await p.getByRole('option', { name: 'Pulse', exact: true }).click();
    await wait();
    console.log('Ready', source, await running(title));
    assert.ok(await running(title));
    await title.click({ position: { x: 20, y: 14 }, force: true });
    await wait();
    await art.click({ modifiers: ['Shift'], force: true });
    await count(2);
    await key('Control+g');
    await key('Control+c');
    assert.ok(await running(title), 'source effect continues');
    await key('Control+d');
    await copied(2);
    await count(2);
    const clonedTitle = copies.and(frame.locator('.dt-heading')).first();
    const clonedArt = copies.and(frame.locator('.dt-svg')).first();
    const check = async (offset) => {
      await wait();
      console.log(
        'Result',
        await pageBox(clonedTitle),
        await pageBox(clonedArt),
      );
      assert.ok(await running(clonedTitle), 'copy animates');
      const rest = await clonedTitle.evaluate((el) => {
        const anim = el.getAnimations()[0];
        const time = anim.currentTime;
        anim.currentTime = 0;
        const win = el.ownerDocument.defaultView,
          r = el.getBoundingClientRect();
        anim.currentTime = time;
        return {
          x: r.left + win.scrollX,
          y: r.top + win.scrollY,
          width: r.width,
          height: r.height,
        };
      });
      compare(source, [rest, await pageBox(clonedArt)], offset, offset);
      assert.deepEqual(await paint(clonedTitle), looks[0]);
      assert.deepEqual(await paint(clonedArt), looks[1]);
      assert.deepEqual(
        await paint(
          clonedTitle.locator('span').filter({ hasText: 'proteins' }).first(),
        ),
        emphasis,
      );
      assert.ok(
        await clonedArt.evaluate(
          (el) =>
            el.closest('.page-css-root').getBoundingClientRect().bottom >=
            el.getBoundingClientRect().bottom - 1,
        ),
        'A shorter destination should grow around the pasted artwork',
      );
      await checkArt(clonedArt);
    };
    await check(20);
    await key('Control+z');
    await copied(0);
    await pick('Judging');
    await key('Control+v');
    await copied(2);
    await count(2);
    await check(0);
    await shot('projected');
    await key('Control+z');
    await copied(0);
    await key('Control+Shift+z');
    await copied(2);
    await check(0);
    await save();
    await p.reload();
    await clonedTitle.waitFor();
    await check(0);
    assert.deepEqual(errors, []);
    console.log('Passed mixed animated clipboard.');
    // Switching between two Home pages must not resolve the old parent
    // against an unrelated project, even for the exact same template.
    for (const target of ['swiss', 'regelerate', 'blank']) {
      await start(target);
      await wait();
      await key('Control+v');
      await copied(2);
      await count(2);
      await check(0);
      await shot('pasted-' + target);
      await key('Control+z');
      await copied(0);
      await key('Control+Shift+z');
      await copied(2);
      await save();
      await p.reload();
      await clonedTitle.waitFor();
      await check(0);
      console.log('Passed cross-project copy into', target);
    }
    // Paste a different, single object back into the already open editor.
    await btn('Edit').click();
    await p.getByRole('heading', { name: 'Site theme', exact: true }).waitFor();
    const other = await context.newPage();
    await other.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) =>
      route.abort(),
    );
    other.setDefaultTimeout(8500);
    await other.goto(sourceURL);
    await btn('Edit', other).click();
    await btn('Footer', other).waitFor();
    const original = other
      .frameLocator('iframe[title="Website canvas"]')
      .locator('main img[data-template-key]')
      .first();
    await original.scrollIntoViewIfNeeded();
    await original.evaluate((el) => el.decode());
    await original.evaluate((el) => {
      const style = el.ownerDocument.createElement('style');
      style.textContent =
        '@keyframes sourceOnly{from{opacity:.35}to{opacity:.95}}';
      el.ownerDocument.head.append(style);
      el.style.animation = 'sourceOnly 3s ease-in-out infinite alternate';
    });
    await original.click();
    assert.ok(await running(original));
    await wait();
    const originalBox = await pageBox(original);
    const url = await original.getAttribute('src');
    await other.keyboard.press('Control+c');
    await wait();
    await p.bringToFront();
    await key('Control+v');
    await copied(3);
    const imageCopy = frame.locator('[data-canvas-copy].dt-image').first();
    compare([originalBox], [await pageBox(imageCopy)]);
    const img = frame.locator('[data-canvas-instance] img').first();
    assert.equal(await img.getAttribute('src'), url);
    await img.evaluate((el) => el.decode());
    const imageMotion = async () => {
      assert.ok(
        await running(imageCopy),
        'Source-only CSS keyframes should remain active',
      );
      const frames = await imageCopy.evaluate((el) =>
        el
          .getAnimations()[0]
          .effect.getKeyframes()
          .map((v) => Number(v.opacity)),
      );
      assert.deepEqual(frames, [0.35, 0.95]);
    };
    await imageMotion();
    await key('Control+z');
    await copied(2);
    await check(0);
    await other.close();
    await key('Control+Shift+z');
    await copied(3);
    await save();
    await p.reload();
    await imageCopy.waitFor();
    await imageMotion();
    console.log(
      'Passed live cross-tab copy, local CSS keyframes, undo and persistence.',
    );
    assert.deepEqual(errors, []);
  }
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
