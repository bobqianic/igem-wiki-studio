import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';

const server = await localEditor(
  0,
  await mkdtemp(path.resolve('work/tracking-')),
);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const suite = studioFixture(origin);
  const id = await suite.project('blank');
  const owner = await suite.link(id, 'standard');
  const { version, designVersion } = await owner.call('get_page', {
    page: 'home',
  });
  const { ids } = await owner.call('insert_canvas_elements', {
    page: 'home',
    ifVersion: version,
    designVersion,
    elements: [
      {
        key: 'card',
        kind: 'section',
        props: {
          name: 'Awards',
          layoutMode: 'flow',
          padding: 32,
          minHeight: 240,
        },
      },
      {
        key: 'badge',
        parent: 'card',
        kind: 'shape',
        props: {
          name: 'Blue badge',
          shape: 'rectangle',
          span: 5,
          minHeight: 108,
          background: '#3763bd',
        },
      },
      {
        key: 'other',
        parent: 'card',
        kind: 'shape',
        props: {
          name: 'Green badge',
          shape: 'rectangle',
          span: 5,
          minHeight: 108,
          background: '#128855',
        },
      },
      {
        key: 'tail',
        kind: 'section',
        props: { title: 'Next section', minHeight: 1200 },
      },
    ],
  });
  const page = await browser.newPage({
    viewport: { width: 1460, height: 1000 },
  });
  page.setDefaultTimeout(10000);
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(origin + '/?studio=1&project=' + id + '&design=1');
  const canvas = page.frameLocator('iframe[title="Website canvas"]');
  const shape = (key) =>
    canvas.locator('[data-layer-id="' + ids[key] + '"]').first();
  const badge = shape('badge');
  const outline = page.locator('.nb-frame .object-bounds');
  await badge.click();
  await outline.waitFor();
  // Compare in host viewport coordinates, including the iframe offset.
  async function aligned(label, members = [badge]) {
    const boxes = await Promise.all(members.map((m) => m.boundingBox()));
    const r = await outline.boundingBox();
    assert.ok(r && boxes.every(Boolean), label + ' missing selection');
    const x = Math.min(...boxes.map((v) => v.x)),
      y = Math.min(...boxes.map((v) => v.y));
    const expected = {
      x,
      y,
      width: Math.max(...boxes.map((v) => v.x + v.width)) - x,
      height: Math.max(...boxes.map((v) => v.y + v.height)) - y,
    };
    for (const k of Object.keys(expected))
      assert.ok(
        Math.abs(expected[k] - r[k]) < 1.5,
        label + ' ' + k + ' expected ' + expected[k] + ' got ' + r[k],
      );
  }
  const frames = (n = 3) =>
    badge.evaluate(async (el, n) => {
      for (let i = 0; i < n; i++)
        await new Promise((resolve) =>
          el.ownerDocument.defaultView.requestAnimationFrame(resolve),
        );
    }, n);
  await frames(12);
  await aligned('initial');
  // A template can move a layer without resizing it, changing child nodes,
  // dispatching scroll, or sending a Studio draft update.
  const shift = (element, y) =>
    element.evaluate(
      (el, y) =>
        el.style.setProperty('translate', '0 ' + y + 'px', 'important'),
      y,
    );
  await shift(badge, 164);
  await frames();
  await aligned('position-only change');
  const drift = await badge.evaluate(async (el) => {
    const win = el.ownerDocument.defaultView;
    const host = win.frameElement;
    const handles = host.parentElement.querySelector('.object-bounds');
    let max = 0;
    for (let i = 0; i < 24; i++) {
      el.style.setProperty(
        'translate',
        '0 ' + (164 - 2 * i) + 'px',
        'important',
      );
      win.scrollTo({ top: 4 * i, behavior: 'instant' });
      await new Promise((resolve) => win.requestAnimationFrame(resolve));
      const y =
        el.getBoundingClientRect().top + host.getBoundingClientRect().top;
      max = Math.max(max, Math.abs(handles.getBoundingClientRect().top - y));
    }
    return max;
  });
  console.log('Max vertical drift in 24 moving frames:', drift, 'CSS px');
  assert.ok(drift < 1.5, 'selection lags during continuous movement');
  await badge.evaluate((el) =>
    el.ownerDocument.defaultView.scrollBy({ top: 80, behavior: 'instant' }),
  );
  await frames();
  await aligned('scrolled');
  await shift(badge, -900);
  await outline.waitFor({ state: 'detached' });
  await badge.evaluate((el) => {
    el.style.removeProperty('translate');
    el.ownerDocument.defaultView.scrollTo({ top: 0, behavior: 'instant' });
  });
  await outline.waitFor();
  await frames();
  await page.setViewportSize({ width: 1260, height: 880 });
  await frames(8);
  await aligned('viewport change');
  const data = await badge.boundingBox();
  const x = data.x + data.width / 2,
    y = data.y + data.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 28, y + 22, { steps: 6 });
  await frames();
  await aligned('drag');
  assert.ok((await outline.boundingBox()).x > data.x + 10, 'drag moved');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await frames();
  assert.ok(
    Math.abs((await badge.boundingBox()).x - data.x) < 1.5,
    'cancel restored',
  );
  // Escape can clear the selection as well as cancelling the drag.
  await badge.click();
  await aligned('reselected after cancel');
  const dragHandle = async (selector, dx, dy) => {
    const handle = await page.locator('.nb-frame ' + selector).boundingBox();
    const cx = handle.x + handle.width / 2,
      cy = handle.y + handle.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + dx, cy + dy, { steps: 4 });
    await frames();
  };
  await dragHandle('[data-edge="se"]', 30, 28);
  await aligned('resizing');
  assert.ok((await badge.boundingBox()).height > data.height + 15, 'resized');
  await page.mouse.up();
  await frames(12);
  await aligned('resize committed');
  assert.ok(
    (await badge.boundingBox()).height > data.height + 15,
    'resize persisted',
  );
  await dragHandle('.canvas-rotation-handle', 51, 22);
  await aligned('rotating');
  assert.notEqual(await outline.evaluate((el) => el.style.rotate), '0deg');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await frames();
  await badge.click();
  await aligned('reselected after rotation');
  // Release between paints after several pointer samples. Use the real
  // captured pointer so Chromium also exercises the iframe/host boundary.
  const edge = outline.locator('[data-edge="e"]');
  const before = await badge.boundingBox();
  await edge.evaluate((button) => {
    button.addEventListener(
      'pointerdown',
      (e) => {
        button.dataset.captured = String(e.pointerId);
      },
      { once: true },
    );
  });
  await edge.hover();
  await page.mouse.down();
  await edge.evaluate((button) => {
    const pointerId = Number(button.dataset.captured);
    if (!button.hasPointerCapture(pointerId))
      throw Error('Missing resize capture');
    const box = button.getBoundingClientRect();
    for (const dx of [5, 11, 16, 24]) {
      button.dispatchEvent(
        new PointerEvent(dx === 24 ? 'pointerup' : 'pointermove', {
          pointerId,
          isPrimary: true,
          bubbles: true,
          buttons: dx === 24 ? 0 : 1,
          clientX: box.x + box.width / 2 + dx,
          clientY: box.y + box.height / 2,
        }),
      );
    }
  });
  await page.mouse.up();
  await frames(12);
  await aligned('release between frames');
  assert.ok(
    Math.abs((await badge.boundingBox()).width - before.width - 24) < 1.5,
    'final pointer position wins over queued moves',
  );
  const other = shape('other');
  await other.click({ modifiers: ['Shift'] });
  await page.locator('.nb-frame .multi-outline').first().waitFor();
  await shift(other, 65);
  await frames();
  await aligned('group member moved', [badge, other]);
  assert.deepEqual(errors, []);
  console.log(
    'Selection follows position, scroll, viewport, drag, resize, rotation, cancel, fast release and group motion.',
  );
} finally {
  await browser.close();
  server.close();
}
