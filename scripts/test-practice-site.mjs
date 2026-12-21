import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
import { temporaryWorkspace } from './test-scratch.mjs';

const dir = await temporaryWorkspace('practice');
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const { api } = studioFixture(origin);
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  headless: true,
});
try {
  const before = await api('projects');
  for (const width of [1360, 390]) {
    const tab = await browser.newPage({ viewport: { width, height: 850 } });
    const errors = [],
      writes = [];
    tab.on('pageerror', (e) => errors.push(e.message));
    tab.setDefaultTimeout(6500);
    await tab.route('**/*', (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (req.method() !== 'GET' || url.pathname === '/api/live') {
        writes.push(req.method() + ' ' + url.pathname);
        return route.abort();
      }
      if (url.protocol.startsWith('http') && url.origin !== origin)
        return route.abort();
      return route.continue();
    });
    const shot = (name) =>
      tab.screenshot({
        path: path.resolve('work/practice-' + width + '-' + name + '.png'),
        animations: 'disabled',
      });
    const click = (name, where = tab) =>
      where.getByRole('button', { name, exact: true }).click();
    const frame = tab.frameLocator('iframe[title="Website canvas"]');
    const headline = frame.locator('main [data-node-text="title"]').first();
    const bar = tab.locator('.practice-strip');
    const step = async (task) => {
      await tab.locator('.practice-strip[data-task="' + task + '"]').waitFor();
      assert(
        await bar.evaluate(
          (node) =>
            node.scrollWidth <= node.clientWidth + 1 &&
            node.getBoundingClientRect().bottom <=
              document.querySelector('.nb-bar').getBoundingClientRect().top + 1,
        ),
      );
      console.log(width, task);
    };
    const visibleTask = () => bar.getAttribute('data-task');
    try {
      await tab.goto(origin + '/workspace');
      await click('Tutorial');
      await shot('welcome');
      await tab.getByRole('link', { name: 'Open practice site' }).click();
      await step('title');
      await headline.waitFor();
      assert.equal(await headline.textContent(), 'reGELerate');
      await tab.waitForTimeout(480);
      await shot('intro');
      assert.equal(await tab.locator('.wiki-trigger').count(), 0);
      await click('Practice checklist');
      await shot('checklist');
      await click('Close checklist');
      await headline.dblclick();
      const input = frame.getByLabel('Edit text on canvas');
      await input.waitFor();
      await tab.keyboard.press('Escape');
      await tab.waitForTimeout(330);
      assert.equal(await visibleTask(), 'title');
      await headline.dblclick();
      await input.fill('Project Tide');
      if (width > 800) await tab.locator('.practice-copy').click();
      else await click('Done', tab.locator('.quick-input'));
      await step('style');
      await tab.waitForTimeout(940);
      if (width > 800) {
        await tab.getByRole('link', { name: 'Exit practice' }).click();
        await click('Tutorial');
        await tab.getByRole('link', { name: 'Resume practice' }).click();
      } else await tab.reload();
      await step('style');
      await headline.waitFor();
      assert.equal(await headline.textContent(), 'Project Tide');
      await headline.click();
      await shot('format');
      await click('Italic', tab.locator('.quick-bar'));
      await step('move');
      await headline.click();
      await tab.keyboard.press('ArrowRight');
      await step('insert');
      if (
        !(await tab.locator('.unified-rail .studio-insert-button').isVisible())
      )
        await click('Toggle panel');
      await click('Insert element');
      await tab.waitForTimeout(360);
      assert.equal(await visibleTask(), 'insert');
      await click('Text', tab.locator('.studio-insert-popover'));
      await step('note');
      await tab.waitForTimeout(1000);
      await click('Annotate');
      assert.equal(await tab.locator('.nb-private').count(), 0);
      await headline.click();
      await tab
        .locator('.nb-compose textarea')
        .fill('Make this heading fit on mobile');
      await tab.waitForTimeout(310);
      assert.equal(await visibleTask(), 'note');
      await click('Add annotation');
      await step('preview');
      await click('Preview');
      await step('phone');
      await tab.locator('.nb-bar .nb-size').click();
      await tab.getByRole('option', { name: /Phone/ }).click();
      await step('finished');
      await shot('done');
      await click('Practice checklist');
      await click('Restart');
      await click('Restart practice');
      await step('title');
      await headline.waitFor();
      assert.equal(await headline.textContent(), 'reGELerate');
      await click('Practice checklist');
      await click('Skip this task');
      await step('style');
      await click('Practice checklist');
      await click('Retry');
      await step('title');
      await tab.getByRole('link', { name: 'Exit practice' }).click();
      await tab
        .getByRole('button', { name: 'Tutorial', exact: true })
        .waitFor();
      assert.deepEqual(writes, []);
      assert.deepEqual(errors, []);
      await tab.close();
    } catch (e) {
      console.log('Browser errors', errors, 'writes', writes);
      console.log('Last step', await visibleTask().catch(() => tab.url()));
      console.log(
        'practice result',
        await tab.evaluate(() =>
          Object.entries(localStorage)
            .filter(([k]) => k.startsWith('studio:practice'))
            .map(([k, v]) => [k, v.slice(0, 650)]),
        ),
      );
      await shot('error');
      throw e;
    }
  }
  assert.deepEqual(await api('projects'), before);
  console.log(
    'PASS seven real editor tasks, auto advance, refresh, reset, no team writes or published changes.',
  );
} finally {
  await browser.close();
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
}
