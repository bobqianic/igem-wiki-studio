import assert from 'node:assert/strict';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from './preview-studio.mjs';
import { temporaryWorkspace } from './test-scratch.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
const dir = await temporaryWorkspace('luca-drag');
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const { api } = studioFixture(origin);
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  headless: true,
});
try {
  const { teamTemplates } = await api('projects');
  const { id } = await api('projects', {
    action: 'create',
    name: 'Drag check',
    templateId: teamTemplates[0].id,
  });
  const tab = await browser.newPage({ viewport: { width: 1440, height: 930 } });
  tab.setDefaultTimeout(12000);
  await tab.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  const failures = [];
  tab.on('pageerror', (e) => failures.push(e.message));
  for (const slug of ['home', 'description']) {
    const path =
      origin +
      '/' +
      (slug === 'home' ? '' : slug) +
      '?studio=1&design=1&project=' +
      id;
    await tab.goto(path);
    const frame = tab.frameLocator('iframe[title="Website canvas"]');
    await frame.locator('main [data-node-text]').first().waitFor();
    await tab
      .locator('.unified-rail .studio-insert-button:visible')
      .first()
      .waitFor();
    const targets = [
      '[data-layer-kind="text"] [data-node-text="title"]',
      '[data-layer-kind="text"] [data-node-text="body"]',
      '[data-layer-kind="section"] [data-layer-kind="text"] [data-node-text]',
    ];
    if (slug === 'description')
      targets.push(
        '[data-layer-id="custom-content"] > .canvas-children > [data-layer-kind="text"] [data-node-text="title"]',
        '[data-layer-id="custom-content"] > .canvas-children > [data-layer-kind="text"] [data-node-text="body"]',
      );
    for (const selector of targets) {
      const el = frame.locator('main ' + selector + ':visible').first();
      await el.evaluate((n) =>
        n.scrollIntoView({ block: 'center', behavior: 'instant' }),
      );
      await tab.waitForTimeout(400);
      const before = await el.boundingBox();
      const x = before.x + 24,
        y = before.y + Math.min(before.height / 2, 20);
      await tab.mouse.move(x, y);
      await tab.mouse.down();
      await tab.mouse.move(x + 36, y + 21, { steps: 10 });
      await tab.waitForTimeout(90);
      const during = await el.boundingBox();
      await tab.mouse.up();
      await tab.waitForTimeout(1000);
      const after = await el.boundingBox();
      const info = await el.evaluate((n) => {
        const box = n.closest('[data-layer-id]');
        return [
          n.textContent.slice(0, 28),
          box.parentElement.closest('[data-layer-id]')?.dataset.layerId,
          getComputedStyle(box).translate,
        ];
      });
      console.log(
        slug,
        info,
        'drag',
        during.x - before.x,
        'drop',
        after.x - before.x,
      );
      if (Math.abs(after.x - before.x - 36) > 7) failures.push(info);
      await tab.reload();
      await el.waitFor();
      await tab
        .locator('.unified-rail .studio-insert-button:visible')
        .first()
        .waitFor();
      const reloaded = await el.evaluate(
        (n) => getComputedStyle(n.closest('[data-layer-id]')).translate,
      );
      if (reloaded !== info[2] || reloaded === 'none')
        failures.push([info, 'after reload', reloaded]);
    }
    if (slug === 'description') {
      await tab.goto(origin + '/description?project=' + id);
      for (const selector of targets.slice(-2)) {
        const saved = tab.locator('main ' + selector).first();
        const shift = await saved.evaluate(
          (n) => getComputedStyle(n.closest('[data-layer-id]')).translate,
        );
        assert.equal(
          shift,
          '36px 21px',
          'Saved website position for ' + selector,
        );
      }
    }
  }
  assert.deepEqual(failures, []);
  console.log(
    'PASS drag and drop on Luca headings, paragraphs and nested cards',
  );
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
