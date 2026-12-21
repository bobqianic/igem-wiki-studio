import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { localEditor, openLegacyArtboard } from '../scripts/preview-studio.mjs';
await mkdir('work', { recursive: true });
const dir = await mkdtemp(path.resolve('work/transform-'));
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
  // A blank project's main element has no content until the first paste.
  await frame.locator('main').first().waitFor({ state: 'attached' });
  await btn('Edit').click();
  await btn('Reusable blocks').waitFor();
  return id;
};
const saved = async () => {
  await p
    .locator('.studio-topbar')
    .getByText('Saved', { exact: true })
    .waitFor();
  await wait();
};
try {
  await start();
  await wait(500);
  await shot('properties');
  assert.equal(await btn('Add a block').count(), 0);
  await btn('Reusable blocks').waitFor();
  const marker = p.locator('.studio-insert-parent');
  const ghost = p.locator('.studio-insert-box');
  const x = 287,
    y = 580;
  const snap = async (name) => {
    await wait(150);
    await p.screenshot({ path: path.join(dir, name + '.png') });
  };
  const checkRect = (r, box) => {
    for (const key of ['x', 'y', 'width', 'height'])
      assert.ok(
        Math.abs(r[key] - box[key]) < 4,
        key + ' expected ' + box[key] + ' but got ' + r[key],
      );
  };
  const cdp = await p.context().newCDPSession(p);
  const pixel = await p.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 520;
    canvas.height = 352;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#16383a';
    ctx.fillRect(0, 0, 520, 352);
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 8; j++) {
        ctx.fillStyle = ['#fcc870', '#6eceaa', '#a7e8e0'][(i + j) % 3];
        ctx.beginPath();
        ctx.arc(
          50 + i * 59,
          65 + j * 33 + Math.cos(i * 0.7 + j * 0.4) * 35,
          5 + Math.sin(i * j) * 4,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    return canvas.toDataURL().split(',')[1];
  });
  const files = async (name, data) => {
    const f = path.join(dir, name);
    await writeFile(f, data);
    return f;
  };
  const png = await files('Sample.png', Buffer.from(pixel, 'base64'));

  const drag = (type, files, x1 = x, y1 = y) =>
    cdp.send('Input.dispatchDragEvent', {
      type,
      x: Math.round(x1),
      y: Math.round(y1),
      data: { files, items: [], dragOperationsMask: 1 },
    });
  const over = async (files, x1 = x, y1 = y) => {
    await drag('dragEnter', files, x1, y1);
    await drag('dragOver', files, x1, y1);
    await marker.waitFor({ timeout: 3000 });
    await wait(120);
    console.log('Parent:', await marker.innerText(), await ghost.boundingBox());
    return ghost.boundingBox();
  };
  const image = frame.locator('[data-positioned][data-layer-kind=image]');

  const menu = p.locator('.studio-insert-popover');
  const toolbar = role('toolbar', 'Canvas formatting');
  async function openSize() {
    const toggle = btn('Size and position', toolbar);
    if ((await toggle.getAttribute('aria-pressed')) !== 'true')
      await toggle.click();
  }
  const handle = btn('Rotate selection');
  const near = (a, b, name) =>
    assert.ok(Math.abs(a - b) < 3, name + ' ' + a + ' vs ' + b);
  async function insert(what, x, y) {
    await btn('Insert element').click();
    const tool = btn(what, menu);
    await tool.waitFor();
    await wait(220);
    await tool.hover();
    await p.mouse.down();
    await p.mouse.move(x, y, { steps: 15 });
    await wait(200);
    await p.mouse.up();
    await wait(1100);
  }
  async function setSize(label, n) {
    await openSize();
    const input = toolbar.getByLabel(label, { exact: true });
    await input.fill(String(n));
    await input.press('Enter');
    await wait();
  }
  const center = async (el) => {
    const r = await el.boundingBox();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  };
  const pose = (el) =>
    el.evaluate((e) => {
      const s = getComputedStyle(e);
      return [s.rotate, s.scale];
    });
  async function rotate(deg, shift = false, cancel = false, stage = false) {
    const c = await center(
      p
        .locator(
          stage
            ? '.studio-artboard [data-positioned][data-layer-kind=image]'
            : '.object-bounds',
        )
        .first(),
    );
    const h = await center(handle);
    const dx = h.x - c.x,
      dy = h.y - c.y,
      a = (deg * Math.PI) / 180;
    await p.mouse.move(h.x, h.y);
    await p.mouse.down();
    if (shift) await p.keyboard.down('Shift');
    await p.mouse.move(
      c.x + dx * Math.cos(a) - dy * Math.sin(a),
      c.y + dx * Math.sin(a) + dy * Math.cos(a),
      { steps: 12 },
    );
    await wait(120);
    console.log('Turning', deg, c, h, await handle.innerText());
    await snap(
      stage ? 'stage-turn' : cancel ? 'cancel' : shift ? 'snapped' : 'turn',
    );
    if (cancel) await p.keyboard.press('Escape');
    await p.mouse.up();
    if (shift) await p.keyboard.up('Shift');
    await wait(450);
  }
  await insert('Image', x, y);
  await image.waitFor();
  await image.click();
  await handle.waitFor();
  await setSize('Width', 122);
  await setSize('Height', 90);
  const placeholder = image.locator('.media-empty');
  const box = await image.boundingBox();
  console.log('Empty', box, await placeholder.boundingBox());
  await snap('empty');
  const empty = await placeholder.boundingBox();
  assert.ok(empty.width <= box.width + 1 && empty.height <= box.height + 1);
  const drop = await center(placeholder);
  await over([png], drop.x, drop.y);
  await drag('drop', [png], drop.x, drop.y);
  await image.locator('img').waitFor();
  await wait(950);
  assert.equal(await image.count(), 1);
  await image.click();
  await wait();
  checkRect(await image.boundingBox(), box);
  await snap('picture');
  await rotate(42, true);
  console.log('Rotation', await pose(image));
  assert.equal((await pose(image))[0], '45deg');
  await openSize();
  await btn('Flip horizontally').click();
  await wait();
  assert.equal((await pose(image))[1], '-1 1');
  await snap('flipped');
  await p.keyboard.press('Control+d');
  await wait(480);
  const duplicate = frame.locator(
    'img[data-design-block],a.dt-image[data-design-block]',
  );
  await duplicate.first().waitFor();
  assert.deepEqual(await pose(duplicate.first()), ['45deg', '-1 1']);
  await p.keyboard.press('Control+z');
  await wait(400);
  await image.click();
  await wait();
  await openSize();
  await btn('Flip vertically').click();
  await wait();
  assert.match((await pose(image))[1], /^-1( -1)?$/);
  await p.keyboard.press('Control+z');
  await wait();
  assert.equal((await pose(image))[1], '-1 1');
  await p.keyboard.press('Control+Shift+z');
  await wait();
  assert.match((await pose(image))[1], /^-1( -1)?$/);
  await rotate(36, false, true);
  assert.equal((await pose(image))[0], '45deg');
  await handle.dblclick();
  await wait();
  assert.match((await pose(image))[0], /^(none|0deg)$/);
  await insert('Shape', 623, 472);
  const shape = frame.locator('[data-positioned][data-layer-kind=shape]');
  await shape.click();
  await image.click({ modifiers: ['Shift'] });
  await wait();
  await p.keyboard.press('Control+g');
  await wait();
  await btn('Ungroup', toolbar).waitFor();
  await snap('group');
  const bounds = p.locator('.object-bounds').first();
  const pivot = await center(bounds);
  const before = [await center(image), await center(shape)];
  console.log('Group', pivot, before);
  await openSize();
  await btn('Flip horizontally').click();
  await wait();
  for (const [i, obj] of [image, shape].entries()) {
    near((await center(obj)).x, 2 * pivot.x - before[i].x, 'flip X');
    near((await center(obj)).y, before[i].y, 'flip Y');
  }
  await p.keyboard.press('Control+z');
  await wait();
  await rotate(90, true);
  await snap('group-rotated');
  for (const [i, obj] of [image, shape].entries()) {
    console.log('Member', await center(obj), await pose(obj));
    near((await center(obj)).x, pivot.x + pivot.y - before[i].y, 'rotate X');
    near((await center(obj)).y, pivot.y - pivot.x + before[i].x, 'rotate Y');
    assert.equal((await pose(obj))[0], '90deg');
  }
  await p.locator('.studio-topbar').getByText('Saved', { exact: true }).waitFor();
  await wait(700);
  await p.reload();
  await image.waitFor();
  await wait(500);
  assert.equal((await pose(image))[0], '90deg');
  assert.equal((await pose(shape))[0], '90deg');
  assert.deepEqual(errors, []);
  console.log(
    'Passed narrow placeholder, replacement, rotation, snap, flips, undo, redo, Escape, reset, mixed groups and reload.',
  );

  await start();
  await wait(500);
  const title = frame
    .locator('main h1 [data-template-key]')
    .filter({ hasText: 'proteins.' })
    .last();
  await title.click();
  await wait();
  await handle.focus();
  await p.keyboard.press('Shift+ArrowLeft');
  await wait();
  assert.equal((await pose(title))[0], '-15deg');
  await snap('text');
  await handle.focus();
  await p.keyboard.press('Home');
  await wait();
  assert.match((await pose(title))[0], /^(none|0deg)$/);
  await start();
  await wait(500);
  await over([png], 515, 500);
  await drag('drop', [png], 515, 500);
  await image.locator('img').waitFor();
  await saved();
  await openLegacyArtboard(p);
  await wait(700);
  const art = p.locator(
    '.studio-artboard [data-layer-kind=image][data-positioned]',
  );
  await art.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await wait();
  await art.locator('img').first().click();
  await wait(500);
  await handle.waitFor();
  await snap('stage-before');
  await rotate(60, true, false, true);
  console.log('Legacy artboard', await pose(art));
  await snap('stage-rotated');
  assert.equal((await pose(art))[0], '60deg');
  await btn('Flip vertically').click();
  await wait(600);
  assert.equal((await pose(art))[1], '1 -1');
  await snap('stage-flipped');
  const corner = p.locator('.stage-oriented-bounds [data-edge=se]');
  const h = await center(corner);
  const getWidth = () => art.evaluate((el) => el.offsetWidth);
  const oldWidth = await getWidth();
  await p.mouse.move(h.x, h.y);
  await p.mouse.down();
  await p.mouse.move(h.x - 3, h.y + 26, { steps: 8 });
  await p.mouse.up();
  await wait(500);
  assert.ok((await getWidth()) > oldWidth + 20, 'zoomed resize after rotating');
  assert.deepEqual(await pose(art), ['60deg', '1 -1']);
  assert.deepEqual(errors, []);
  console.log('Passed zoomable canvas rotation and flip.');

  await start();
  await wait(500);
  await insert('Image', x, y);
  await image.waitFor();
  await image.click();
  await handle.waitFor();
  // Diagram wrap sets full width and a large minimum height on descendant SVGs.
  // Moving the empty slot here must not turn its icon into a second diagram.
  const diagram = frame.locator('.hero-art .diagram-wrap').first();
  const diagramArt = diagram.locator(':scope > svg').first();
  const slot = image.locator('.media-empty');
  const icon = slot.locator('svg');
  const label = slot.locator('span');
  const initialIcon = await icon.boundingBox();
  const originalSVG = await diagramArt.elementHandle();
  async function checkAnimation(sameNode = true) {
    if (sameNode)
      assert.ok(
        await originalSVG.evaluate((n) => n.isConnected),
        'Retain the live SVG node',
      );
    assert.ok(
      (await diagramArt.locator('path').count()) > 0,
      'Animated paths remain visible',
    );
    assert.equal(
      await diagramArt.locator('.assembly-phase').count(),
      1,
      'One animation loop',
    );
  }
  await checkAnimation();
  const initialDiagram = await diagramArt.boundingBox();
  const source = await center(image);
  const destination = await center(diagram);
  await p.mouse.move(source.x, source.y);
  await p.mouse.down();
  await p.mouse.move(destination.x, destination.y, { steps: 14 });
  await p
    .locator('.canvas-drop-target')
    .filter({ hasText: /Move into Diagram wrap/ })
    .waitFor();
  await wait();
  const draggingBox = await image.boundingBox();
  await snap('diagram-drag');
  await p.mouse.up();
  await diagram.locator('[data-canvas-moved] .media-empty').waitFor();
  await wait();
  const checkSlot = async () => {
    const actual = await icon.boundingBox();
    const border = await slot.boundingBox();
    const text = await label.boundingBox();
    console.log('Diagram drop', {
      initialIcon,
      actual,
      border,
      text,
      draggingBox,
      box: await image.boundingBox(),
    });
    checkRect(await image.boundingBox(), draggingBox);
    checkRect(await diagramArt.boundingBox(), initialDiagram);
    near(actual.width, initialIcon.width, 'icon width');
    near(actual.height, initialIcon.height, 'icon height');
    assert.ok(
      actual.x >= border.x &&
        actual.y >= border.y &&
        text.x + text.width <= border.x + border.width,
    );
    near(
      (actual.x + text.x + text.width) / 2,
      border.x + border.width / 2,
      'placeholder center',
    );
  };
  await snap('diagram-dropped');
  await checkAnimation();
  await checkSlot();
  await p.keyboard.press('Control+z');
  await wait();
  assert.equal(await diagram.locator('.media-empty').count(), 0);
  await checkAnimation();
  await p.keyboard.press('Control+Shift+z');
  await wait();
  await checkSlot();
  await checkAnimation();
  await p.locator('.studio-topbar').getByText('Saved', { exact: true }).waitFor();
  await wait(600);
  await p.reload();
  await diagram.locator('[data-canvas-moved] .media-empty').waitFor();
  await btn('Edit').click();
  await wait(550);
  await checkSlot();
  await checkAnimation(false);
  await snap('diagram-saved');
  const emptyFrame = await slot.boundingBox();
  const here = await center(slot);
  await over([png], here.x, here.y);
  await drag('drop', [png], here.x, here.y);
  await image.locator('img').waitFor();
  await wait(900);
  checkRect(await image.boundingBox(), draggingBox);
  assert.equal(await image.count(), 1);
  const picture = image.locator('img');
  checkRect(await picture.boundingBox(), emptyFrame);
  assert.equal(
    await picture.evaluate((el) => getComputedStyle(el).animationName),
    'none',
  );
  const download = await image
    .locator('.media-image-original svg')
    .boundingBox();
  near(download.width, 16, 'image download width');
  near(download.height, 16, 'image download height');
  await checkAnimation(false);
  await snap('diagram-filled');
  console.log('Passed diagram drop, undo, redo, reload and image replacement.');
  assert.deepEqual(errors, []);
  // Copies of native canvas media remain replaceable and editable across pages.
  {
    await start();
    await wait(500);
    const pick = async (name) => {
      await p.locator('.nb-pages').click();
      await p
        .getByRole('listbox', { name: 'Pages' })
        .getByRole('option', { name, exact: true })
        .click();
      await wait(850);
    };
    const key = async (k) => {
      await p.keyboard.press(k);
      await wait(400);
    };
    const copiedImage = frame.locator('[data-canvas-copy].dt-image').first();
    await insert('Image', x, y);
    await image.waitFor();
    await image.click();
    await handle.waitFor();
    const sourceBox = await image.boundingBox(),
      slotBox = await image.locator('.media-empty').boundingBox();
    await key('Control+c');
    await pick('Judging');
    await key('Control+v');
    const duplicateSlot = copiedImage.locator('.media-empty');
    await duplicateSlot.waitFor();
    checkRect(await copiedImage.boundingBox(), sourceBox);
    checkRect(await duplicateSlot.boundingBox(), slotBox);
    const there = await center(duplicateSlot);
    await over([png], there.x, there.y);
    await drag('drop', [png], there.x, there.y);
    await frame.locator('img[data-canvas-copy]').first().waitFor();
    await copiedImage.evaluate((img) => img.decode());
    await marker.waitFor({ state: 'hidden' });
    await wait(950);
    checkRect(await copiedImage.boundingBox(), sourceBox);
    console.log('Passed fill of copied slot', sourceBox);
    await copiedImage.click();
    await handle.waitFor();
    // Refresh server data while the newly filled copy is selected.
    const sync = p.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === '/api/content' &&
        r.request().method() === 'GET',
    );
    await p.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange')),
    );
    await sync;
    await wait(350);
    await rotate(42, true);
    await openSize();
    await btn('Flip horizontally').click();
    await wait();
    assert.deepEqual(await pose(copiedImage), ['45deg', '-1 1']);
    const beforeCopy = await copiedImage.boundingBox();
    const beforePose = await pose(copiedImage);
    await copiedImage.click({ force: true });
    await key('Control+c');
    await pick('Description');
    await key('Control+v');
    await copiedImage.waitFor();
    checkRect(await copiedImage.boundingBox(), beforeCopy);
    assert.deepEqual(await pose(copiedImage), beforePose);
    console.log('Passed rotated image across pages', beforePose);
    await pick('Home');
    await image.locator('.media-empty').waitFor();
    await insert('Shape', 722, 430);
    const shape = frame.locator('[data-layer-kind=shape]').first();
    await shape.waitFor();
    await shape.click();
    const shapeBox = await shape.boundingBox();
    await key('Control+c');
    await pick('Judging');
    await key('Control+v');
    const shapeCopy = frame.locator('[data-canvas-copy].dt-svg').first();
    await shapeCopy.waitFor();
    checkRect(await shapeCopy.boundingBox(), shapeBox);
    await shapeCopy
      .frameLocator('iframe')
      .locator('svg rect, svg ellipse, svg polygon, svg path')
      .first()
      .waitFor({ state: 'attached' });
    console.log('Passed shape across pages', shapeBox);
    await snap('shape-copy');
    await pick('Description');
    await copiedImage.click({ force: true });
    await handle.waitFor();
    const asset = await copiedImage.getAttribute('src');
    assert.match(asset, /^\/api\/media\//);
    await key('Control+c');
    await start('blank');
    await key('Control+v');
    await copiedImage.waitFor();
    await copiedImage.evaluate((el) => el.decode());
    assert.equal(await copiedImage.getAttribute('src'), asset);
    checkRect(await copiedImage.boundingBox(), beforeCopy);
    assert.deepEqual(await pose(copiedImage), beforePose);
    await p.locator('.studio-topbar').getByText('Saved', { exact: true }).waitFor();
    await p.reload();
    await copiedImage.waitFor();
    await copiedImage.evaluate((el) => el.decode());
    assert.equal(await copiedImage.getAttribute('src'), asset);
    assert.deepEqual(await pose(copiedImage), beforePose);
    console.log(
      'Passed independent rotated upload across projects and reload.',
    );
    assert.deepEqual(errors, []);
  }
} catch (e) {
  console.error(e);
  await p.screenshot({ path: path.join(dir, 'failure.png') });
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
