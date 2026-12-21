import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { localEditor, openLegacyArtboard } from '../scripts/preview-studio.mjs';
await mkdir('work', { recursive: true });
const dir = await mkdtemp(path.resolve('work/crop-'));
console.log('Fixture:', dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ channel: process.platform==='win32'?'msedge':undefined, headless: true });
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
  const canvas = p.locator('iframe[title="Website canvas"]');
  const view = await canvas.boundingBox();
  const x = Math.round(view.x + view.width * 0.67),
    y = Math.round(view.y + view.height * 0.46);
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

  const alt = await files(
    'Portrait.png',
    Buffer.from(
      await p.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = 200;
        c.height = 320;
        const g = c.getContext('2d');
        g.fillStyle = '#4056a1';
        g.fillRect(0, 0, 200, 320);
        g.fillStyle = '#f7cf7a';
        g.beginPath();
        g.arc(98, 172, 55, 0, 7);
        g.fill();
        return c.toDataURL().split(',')[1];
      }),
      'base64',
    ),
  );
  const crop = role('dialog', 'Crop image');
  const cropBtn = btn('Crop image');
  const pixels = image.locator('.media-image-frame img').first();
  const cropCSS = (el) =>
    el.evaluate((e) => getComputedStyle(e).getPropertyValue('object-view-box'));
  const gesture = async (el, dx, dy) => {
    await el.waitFor();
    const box = await el.boundingBox();
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + dx, y + dy, { steps: 7 });
    await wait(130);
    await p.mouse.up();
    await wait(450);
  };
  const sameRatio = (before, after) => {
    console.log(
      'size',
      before.width,
      before.height,
      '=>',
      after.width,
      after.height,
    );
    assert.ok(after.width > before.width + 5);
    assert.ok(
      Math.abs(after.width / after.height - before.width / before.height) <
        0.025,
    );
  };
  let replaceCount = 0;
  const replace = async (img, source = alt) => {
    const r = await img.boundingBox();
    const tx = r.x + r.width * 0.58,
      ty = r.y + r.height * 0.41;
    const before = await img.getAttribute('src');
    await drag('dragEnter', [source], tx, ty);
    await drag('dragOver', [source], tx, ty);
    await p
      .locator('.studio-insert-drag[data-replace]')
      .waitFor({ timeout: 2500 });
    await snap(replaceCount++ ? 'replace-' + replaceCount : 'replace');
    await drag('drop', [source], tx, ty);
    for (let i = 0; i < 35 && (await img.getAttribute('src')) === before; i++)
      await wait(120);
    assert.notEqual(await img.getAttribute('src'), before, 'new source');
    await wait(470);
    checkRect(await img.boundingBox(), r);
  };
  const scenario = process.argv[2];
  if (!scenario || scenario === 'layout') {
    await over([png]);
    await drag('drop', [png]);
    await pixels.waitFor();
    await saved();
    const src = await pixels.getAttribute('src'),
      initial = await image.boundingBox();
    await pixels.click();
    await wait();
    assert.equal(
      await btn('Lock proportions').getAttribute('aria-pressed'),
      'true',
    );
    await snap('selected');
    await cropBtn.click();
    await crop.waitFor();
    await gesture(btn('Crop right'), -66, 0);
    await gesture(btn('Crop top left'), 32, 26);
    await gesture(crop.locator('.crop-window'), 12, 0);
    await snap('crop');
    await btn('Done', crop).click();
    await saved();
    console.log('Cropped', await cropCSS(pixels));
    assert.match(await cropCSS(pixels), /inset/);
    checkRect(await image.boundingBox(), initial);
    await snap('cropped');
    const rule = await cropCSS(pixels);
    await pixels.dblclick();
    await crop.waitFor();
    await btn('Reset', crop).click();
    await p.keyboard.press('Escape');
    await crop.waitFor({ state: 'hidden' });
    assert.equal(await cropCSS(pixels), rule);
    await replace(pixels);
    await saved();
    assert.equal(await image.count(), 1);
    assert.equal(await cropCSS(pixels), rule);
    const next = await pixels.getAttribute('src');
    await p.keyboard.press('Control+z');
    await wait(600);
    assert.equal(await pixels.getAttribute('src'), src);
    await p.keyboard.press('Control+Shift+z');
    await wait(600);
    assert.equal(await pixels.getAttribute('src'), next);
    await saved();
    await p.reload();
    await pixels.waitFor();
    if (!(await btn('Insert element').isVisible())) await btn('Edit').click();
    await wait(600);
    assert.equal(await cropCSS(pixels), rule);
    assert.equal(await pixels.getAttribute('src'), next);
    checkRect(await image.boundingBox(), initial);
    await pixels.click();
    await wait();
    await cropBtn.click();
    await btn('Reset', crop).click();
    await btn('Done', crop).click();
    await saved();
    assert.doesNotMatch(await cropCSS(pixels), /inset/);
    await pixels.click();
    await wait();
    await gesture(btn('Resize bottom right'), 65, 4);
    await snap('resize');
    sameRatio(initial, await image.boundingBox());
    await btn('Layers').click();
    await wait();
    assert.equal(
      await p.getByText('Return to unsaved template changes').count(),
      0,
    );
    assert.equal(await btn('Review changes').count(), 0);
    await snap('footer');
    await p.locator('.studio-topbar').getByText('Saved', { exact: true }).waitFor();
    await wait(600);
    await replace(pixels, png);
    await saved();
    console.log('Layout image passed');
  }
  if (!scenario || scenario === 'template') {
    if (!scenario) await start();
    await wait(550);
    const template = frame.locator('main img[data-template-key]').first();
    await template.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await wait(600);
    await template.click();
    await wait();
    console.log(
      'Template image',
      await template.boundingBox(),
      await template.getAttribute('src'),
    );
    await cropBtn.click();
    await crop.waitFor();
    await gesture(btn('Crop left'), 40, 0);
    await btn('Done', crop).click();
    await wait(500);
    assert.match(await cropCSS(template), /inset/);
    await replace(template);
    await p.locator('.studio-topbar').getByText('Saved', { exact: true }).waitFor();
    await wait(550);
    await p.reload();
    await template.waitFor();
    await wait(600);
    assert.match(await cropCSS(template), /inset/);
    assert.match(await template.getAttribute('src'), /api\/media/);
    console.log('Template image passed');
  }
  if (!scenario || scenario === 'zoom') {
    if (!scenario) await start();
    await wait(550);
    await over([png]);
    await drag('drop', [png]);
    await pixels.waitFor();
    await saved();
    await openLegacyArtboard(p);
    await wait(700);
    const art = p.locator(
      '.studio-artboard [data-layer-kind=image][data-positioned]',
    );
    await art.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await wait();
    const artImg = art.locator('img').first();
    await artImg.click();
    await wait();
    const size = await artImg.boundingBox();
    await gesture(btn('Resize selected image from corner'), 35, 6);
    await saved();
    sameRatio(size, await artImg.boundingBox());
    await cropBtn.click();
    await crop.waitFor();
    await gesture(btn('Crop bottom'), 0, -55);
    await btn('Done', crop).click();
    await saved();
    assert.match(await cropCSS(artImg), /inset/);
    await replace(artImg);
    await saved();
    assert.equal(await art.count(), 1);
  }
  assert.deepEqual(errors, []);
  console.log(
    scenario
      ? 'PASS: ' + scenario
      : 'PASS: crop, cancel, reset, keyboard undo and redo, proportional handles, image replacement, template drafts, reload and zoom.',
  );
} catch (e) {
  console.error(e);
  await p.screenshot({ path: path.join(dir, 'failure.png') });
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
