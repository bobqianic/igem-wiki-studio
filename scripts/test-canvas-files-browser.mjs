import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { localEditor, openLegacyArtboard } from '../scripts/preview-studio.mjs';
await mkdir('work', { recursive: true });
const dir = await mkdtemp(path.resolve('work/media-drop-'));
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
  await start();
  await wait(500);
  await shot('properties');
  assert.equal(await btn('Add a block').count(), 0);
  await btn('Reusable blocks').waitFor();
  const parent = heading.locator('xpath=ancestor::*[@data-layer-id][1]');
  const parentId = await parent.getAttribute('data-layer-id');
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
  const doc = await files('Article.pdf', await p.pdf());
  const bad = await files('data.txt', 'Not a media file');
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
  const video = frame.locator('[data-positioned][data-layer-kind=video]');
  const pdf = frame.locator('[data-positioned][data-layer-kind=pdf]');
  await over([png]);
  await drag('dragCancel', [png]);
  await marker.waitFor({ state: 'hidden', timeout: 3000 });
  assert.equal(await image.count(), 0);
  const box = await over([png]);
  await snap('hover');
  await drag('drop', [png]);
  await image.waitFor();
  await saved();
  await snap('placed');
  checkRect(await image.boundingBox(), box);
  assert.equal(
    await image.evaluate(
      (el) => el.parentElement.closest('[data-layer-id]').dataset.layerId,
    ),
    parentId,
  );
  assert.ok(
    await image
      .locator('img')
      .first()
      .evaluate((el) => el.complete && el.naturalWidth === 520),
  );
  await drag('dragEnter', [bad]);
  await drag('drop', [bad]);
  await wait(350);
  assert.equal(await image.count(), 1);
  await p.getByRole('alert').filter({ hasText: 'Use PNG' }).waitFor();
  await snap('unsupported');
  console.log('Single file positioned and loaded');
  const movie = await p.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 80;
    const context = canvas.getContext('2d');
    const stream = canvas.captureStream(10);
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
    const clip = new Promise(
      (resolve) =>
        (recorder.ondataavailable = async (evt) =>
          resolve(Array.from(new Uint8Array(await evt.data.arrayBuffer())))),
    );
    recorder.start();
    for (let i = 0; i < 5; i++) {
      context.fillStyle = '#295454';
      context.fillRect(i * 12, 10, 10, 50);
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    recorder.stop();
    stream.getTracks().forEach((track) => track.stop());
    return clip;
  });
  const webm = await files('Clip.webm', Buffer.from(movie));
  const batch = [webm, doc];
  await over(batch, x - 250, y + 100);
  await drag('drop', batch, x - 250, y + 100);
  await video.waitFor();
  await pdf.waitFor();
  await saved();
  await snap('batch');
  assert.equal(await image.count(), 1);
  await p.keyboard.press('Control+z');
  await pdf.waitFor({ state: 'detached' });
  assert.equal(await video.count(), 0);
  await saved();
  console.log('Video + PDF in one undo step');
  const paste = async (target) =>
    target.evaluate((el, base64) => {
      const win = el.ownerDocument.defaultView;
      const data = new win.DataTransfer();
      data.items.add(
        new win.File(
          [Uint8Array.from(win.atob(base64), (c) => c.charCodeAt(0))],
          'image',
          { type: 'image/png' },
        ),
      );
      const init = {
        key: 'v',
        code: 'KeyV',
        ctrlKey: true,
        cancelable: true,
        bubbles: true,
      };
      const allowed = el.dispatchEvent(new win.KeyboardEvent('keydown', init));
      const native =
        allowed &&
        el.dispatchEvent(
          new win.ClipboardEvent('paste', {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          }),
        );
      el.dispatchEvent(new win.KeyboardEvent('keyup', init));
      return { allowed, native };
    }, pixel);
  await heading.click();
  await wait();
  await p.keyboard.press('Control+c');
  const tx = Math.round(view.width * 0.33),
    ty = y + 110;
  await p.mouse.move(tx, ty, { steps: 5 });
  await wait();
  // Send a real Ctrl+V and substitute a PNG for the system clipboard data
  // in this tab, without putting a screenshot on the user's clipboard.
  await frame.locator('body').evaluate((el, base64) => {
    const w = el.ownerDocument.defaultView;
    const data = new w.DataTransfer();
    data.items.add(
      new w.File(
        [Uint8Array.from(w.atob(base64), (c) => c.charCodeAt(0))],
        'image',
        { type: 'image/png' },
      ),
    );
    w.addEventListener(
      'paste',
      (event) => Object.defineProperty(event, 'clipboardData', { value: data }),
      { capture: true, once: true },
    );
    w.focus();
  }, pixel);
  await p.keyboard.press('Control+v');
  await image.nth(1).waitFor();
  await saved();
  await snap('paste');
  assert.equal(await image.count(), 2);
  const bbox = await image.nth(1).boundingBox();
  assert.ok(
    Math.abs(bbox.x + bbox.width / 2 - tx) < 4 &&
      Math.abs(bbox.y + bbox.height / 2 - ty) < 4,
    JSON.stringify(bbox),
  );
  assert.equal(await frame.locator('[data-design-instance]').count(), 0);
  const text = panel
    .locator(
      'input[type=text]:visible, textarea:visible, input:not([type]):visible',
    )
    .first();
  await text.focus();
  assert.deepEqual(await paste(text), { allowed: true, native: true });
  await wait();
  assert.equal(await image.count(), 2);
  await p.reload();
  await image.nth(1).waitFor();
  if (!(await btn('Insert element').isVisible())) await btn('Edit').click();
  await wait(550);
  await openLegacyArtboard(p);
  await wait(700);
  const stage = p.locator('.studio-stage');
  const stageLayer = p
    .locator('.studio-artboard [data-layer-id="' + parentId + '"]')
    .first();
  await stageLayer.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await wait();
  const area = await stage.boundingBox(),
    target = await stageLayer.boundingBox();
  const sx = target.x + target.width * 0.28,
    sy = Math.min(area.y + area.height - 110, target.y + target.height * 0.54);
  const scaled = await over([webm], sx, sy);
  await snap('scaled');
  await drag('drop', [webm], sx, sy);
  const placed = p
    .locator('.studio-artboard [data-positioned][data-layer-kind=video]')
    .first();
  await placed.waitFor();
  await saved();
  checkRect(await placed.boundingBox(), scaled);
  await p.mouse.move(sx + 65, sy - 20);
  assert.deepEqual(await paste(stage), { allowed: true, native: false });
  await p
    .locator('.studio-artboard [data-positioned][data-layer-kind=image]')
    .nth(2)
    .waitFor();
  await saved();
  assert.deepEqual(errors, []);
  console.log(
    'PASS: file drag, cancel, placement, video and PDF batch, undo, paste, field isolation, reload and zoom.',
  );
} catch (e) {
  console.error(e);
  await p.screenshot({ path: path.join(dir, 'failure.png') });
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
