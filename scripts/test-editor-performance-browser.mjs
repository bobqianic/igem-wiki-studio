import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';

const baseline = process.argv.includes('--baseline');
const server = await localEditor(
  0,
  await mkdtemp(path.resolve('work/media-scroll-')),
);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const suite = studioFixture(origin);
  const id = await suite.project('blank');
  const owner = await suite.link(id, 'standard');
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
  });
  page.setDefaultTimeout(15000);
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const pictures = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 800;
    const ctx = canvas.getContext('2d');
    return Array.from({ length: 8 }, (_, i) => {
      const fill = ctx.createLinearGradient(0, 0, 1200, 800);
      fill.addColorStop(0, 'hsl(' + i * 40 + 'deg 68% 46%)');
      fill.addColorStop(1, '#dedffc');
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, 1200, 800);
      return canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
    });
  });
  const urls = [];
  for (const base64 of pictures) {
    const asset = await owner.call('upload_media', {
      page: 'home',
      name: 'banner' + urls.length + '.jpg',
      base64,
    });
    urls.push(asset.url);
  }
  const vector = {
    viewBox: '0 0 240 140',
    parts: Array.from({ length: 40 }, (_, i) => ({
      tag: 'circle',
      id: 'ring' + i,
      cx: (i % 8) * 28 + 14,
      cy: Math.floor(i / 8) * 26 + 13,
      r: 9,
      fill: i % 2 ? '#feb' : '#155',
    })),
  };
  const track = {
    desktop: [
      { at: 0, x: -8, rotate: -8 },
      { at: 100, x: 10, rotate: 8 },
    ],
  };
  const elements = [
    {
      key: 'focus',
      kind: 'image',
      props: { name: 'Selected photo', span: 4, src: urls[0], minHeight: 140 },
    },
  ];
  for (let i = 0; i < 48; i++) {
    elements.push(
      {
        key: 'icon' + i,
        kind: 'shape',
        props: { span: 4, shape: 'rectangle', minHeight: 140, vector, track },
      },
      {
        key: 'photo' + i,
        kind: 'image',
        props: {
          span: 4,
          minHeight: 140,
          src: urls[i % 8],
          behavior: 'parallax',
        },
      },
    );
  }
  const { version, designVersion } = await owner.call('get_page', {
    page: 'home',
  });
  const { ids } = await owner.call('insert_canvas_elements', {
    page: 'home',
    ifVersion: version,
    designVersion,
    elements,
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await page.addInitScript(() => {
    window.previewMessages = [];
    window.addEventListener('message', ({ data }) => {
      if (
        data?.type === 'prion-preview-data' ||
        data?.type === 'prion-preview-patch'
      )
        window.previewMessages.push([data.type, JSON.stringify(data).length]);
    });
  });
  await page.goto(origin + '/?studio=1&project=' + id + '&design=1');
  const canvas = page.frameLocator('iframe[title="Website canvas"]');
  const photo = canvas.locator('[data-layer-id="' + ids.focus + '"]');
  await photo.click();
  const selection = page.locator('.nb-frame .object-bounds');
  await selection.waitFor();
  const metrics = async () =>
    Object.fromEntries(
      (await cdp.send('Performance.getMetrics')).metrics.map((m) => [
        m.name,
        m.value,
      ]),
    );
  const inventory = await photo.evaluate(async (el) => {
    const d = el.ownerDocument;
    await d.fonts.ready;
    return {
      shapes: d.querySelectorAll('[data-vector-id]').length,
      images: d.querySelectorAll('img').length,
      tracks: d.querySelectorAll('[data-scroll-track]').length,
    };
  });
  console.log('Canvas', inventory);
  assert.ok(
    inventory.shapes >= 1920 &&
      inventory.images >= 49 &&
      inventory.tracks >= 48,
  );
  const frames = (n) =>
    photo.evaluate(async (el, count) => {
      const w = el.ownerDocument.defaultView;
      for (let i = 0; i < count; i++)
        await new Promise((done) => w.requestAnimationFrame(done));
    }, n);
  await frames(12);
  const run = async (label, work) => {
    const a = await metrics();
    await work();
    const b = await metrics();
    const delta = (k) => b[k] - a[k];
    const ms = (k) => Math.round(1000 * delta(k));
    const result = {
      layout: delta('LayoutCount'),
      styles: delta('RecalcStyleCount'),
      layoutMs: ms('LayoutDuration'),
      styleMs: ms('RecalcStyleDuration'),
      scriptMs: ms('ScriptDuration'),
      taskMs: ms('TaskDuration'),
    };
    console.log(label, result);
    return result;
  };
  const scroll = async (count, step) =>
    photo.evaluate(
      async (el, { count, step }) => {
        const w = el.ownerDocument.defaultView;
        for (let i = 1; i <= count; i++) {
          w.scrollTo({ top: i * step, behavior: 'instant' });
          await new Promise((resolve) => w.requestAnimationFrame(resolve));
        }
      },
      { count, step },
    );
  const pose = () =>
    photo.evaluate((el) => {
      const animation = el.ownerDocument.querySelector('[data-scroll-track]');
      return getComputedStyle(animation).transform;
    });
  const initial = await pose();
  const selected = await run('Selected scroll', () => scroll(30, 3));
  const distant = await run('Long scroll', () => scroll(30, 130));
  await frames(2);
  assert.notEqual(await pose(), initial, 'scroll tracks keep moving');
  await photo.evaluate((el) =>
    el.ownerDocument.defaultView.scrollTo({ top: 0, behavior: 'instant' }),
  );
  await selection.waitFor();
  await frames(5);
  assert.equal(
    await pose(),
    initial,
    'returning to the same scroll position restores the pose',
  );
  const r = await photo.boundingBox();
  const x = r.x + r.width / 2,
    y = r.y + r.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 8, y + 4);
  await frames(3);
  await photo.evaluate((el) => {
    const doc = el.ownerDocument;
    const win = doc.defaultView;
    win.dragSheets = 0;
    const observer = new MutationObserver((records) => {
      for (const record of records)
        if (record.target.textContent.includes('[data-studio-drag='))
          win.dragSheets++;
    });
    observer.observe(doc.head, { subtree: true, childList: true });
    win.stopCounting = () => observer.disconnect();
  });
  const drag = await run('Move', async () => {
    await page.mouse.move(x + 81, y + 52, { steps: 30 });
    await frames(2);
  });
  const moved = await photo.boundingBox(),
    outline = await selection.boundingBox();
  const rebuilt = await photo.evaluate((el) => {
    const win = el.ownerDocument.defaultView;
    win.stopCounting();
    return win.dragSheets;
  });
  console.log('Drag stylesheet rewrites:', rebuilt);
  assert.ok(
    moved.x - r.x > 55 &&
      Math.abs(moved.x - outline.x) < 1.5 &&
      Math.abs(moved.y - outline.y) < 1.5,
    'drag follows pointer',
  );
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await frames(3);
  assert.ok(
    Math.abs((await photo.boundingBox()).x - r.x) < 1.5,
    'cancelled move',
  );
  await photo.click();
  await selection.waitFor();
  await page.keyboard.press('ArrowRight');
  await frames(15);
  const messages = await photo.evaluate(
    (el) => el.ownerDocument.defaultView.previewMessages,
  );
  const first = messages.find((m) => m[0] === 'prion-preview-data');
  const last = messages.at(-1);
  console.log('Preview bytes (initial, nudge):', first[1], last[1]);
  assert.ok(
    Math.abs((await photo.boundingBox()).x - r.x - 1) < 0.6,
    'nudge reaches preview',
  );
  if (!baseline) {
    // Count rendering work, not elapsed time, so slow test machines pass.
    for (const sample of [selected, distant])
      assert.ok(
        sample.layout < 300 && sample.styles < 450,
        'layout work should be batched',
      );
    assert.ok(
      drag.layout < 150 && rebuilt <= 1,
      'drag reuses its preview sheet',
    );
    assert.equal(last[0], 'prion-preview-patch');
    assert.ok(
      last[1] < first[1] / 2,
      'a nudge should not resend the media-heavy layout',
    );
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
}
