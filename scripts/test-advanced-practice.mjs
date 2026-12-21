import assert from 'node:assert/strict';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from './preview-studio.mjs';
import { temporaryWorkspace } from './test-scratch.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';

const dir = await temporaryWorkspace('advanced-practice');
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const { api } = studioFixture(origin);
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  headless: true,
});
const tab = await browser.newPage({ viewport: { width: 1440, height: 940 } });
tab.setDefaultTimeout(12000);
const failures = [];
tab.on('pageerror', (e) => failures.push(String(e)));
await tab.route('**/*', (r) => {
  const req = r.request();
  const url = new URL(req.url());
  if (req.method() !== 'GET' || url.pathname === '/api/live') {
    failures.push(req.method() + ' ' + url.pathname);
    return r.abort();
  }
  if (url.protocol.startsWith('http') && url.origin !== origin)
    return r.abort();
  return r.continue();
});
const button = (name, where = tab) =>
  where.getByRole('button', { name, exact: true });
const click = (name, where) => button(name, where).click();
const title = tab
  .frameLocator('iframe[title="Website canvas"]')
  .locator('main [data-node-text="title"]')
  .first();
const step = async (name) => {
  await tab.locator('.practice-strip[data-task="' + name + '"]').waitFor();
  console.log(name);
};
const shot = (name) =>
  tab.screenshot({
    path: 'work/advanced-' + name + '.png',
    animations: 'disabled',
  });
async function open(name) {
  await tab.goto(origin + '/workspace');
  await click('Tutorial');
  await tab.getByRole('link', { name, exact: true }).click();
  await title.waitFor();
  await tab.locator('.practice-strip').waitFor();
}
async function panel() {
  if ((await button('Toggle panel').getAttribute('aria-pressed')) === 'false')
    await click('Toggle panel');
  await tab.locator('.studio-tool-tabs:visible').first().waitFor();
}
async function test(name, run) {
  try {
    await open(name);
    await run();
    await step('finished');
    console.log('PASS', name);
  } catch (e) {
    console.error('FAILED', name, String(e).slice(0, 380));
    failures.push(name);
    console.log(
      (
        await tab
          .locator('.nb-studio')
          .innerText({ timeout: 600 })
          .catch(() => tab.url())
      ).slice(0, 650),
    );
    await shot('error-' + name.split(' ')[0]);
  }
}
try {
  const initial = await api('projects');
  await tab.goto(origin + '/workspace');
  await click('Tutorial');
  await shot('start');
  await test('Pages & navigation', async () => {
    await step('create');
    await panel();
    await click('Pages', tab.locator('.studio-tool-tabs:visible'));
    await click('New page');
    await tab.getByLabel('Page title', { exact: true }).fill('Our mission');
    await click('Create page');
    await step('rename');
    await tab.locator('.nb-pages[aria-label="Page, Our mission"]').waitFor();
    await tab.reload();
    await step('rename');
    await panel();
    await click('Pages', tab.locator('.studio-tool-tabs:visible'));
    await tab.locator('.studio-menu-label:visible').first().dblclick();
    const group = tab.getByLabel('Menu group name');
    await group.fill('Our project');
    await group.press('Enter');
    await step('navigate');
    await click('Preview');
    await tab.locator('.nb-pages').click();
    await tab.getByRole('option', { name: 'Home', exact: true }).click();
  });
  await test('Media library', async () => {
    await step('describe');
    await panel();
    await click('Media', tab.locator('.unified-rail:visible'));
    const modal = tab.locator('dialog.studio-library');
    await modal.getByLabel('Alt text').fill('A model of a folded protein');
    await click('Save details', modal);
    await step('place');
    await click('Insert on page', modal);
    await step('imageSize');
    const img = tab
      .frameLocator('iframe[title="Website canvas"]')
      .locator('main [data-layer-kind=image] img[src*="prion-hero"]')
      .first();
    await img.waitFor();
    await img.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await tab.waitForTimeout(300);
    await img.click();
    await shot('resize');
    const handle = tab
      .locator('.nb-frame [aria-label="Resize bottom right"]')
      .first();
    await handle.waitFor();
    const r = await handle.boundingBox();
    await tab.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await tab.mouse.down();
    await tab.mouse.move(r.x - 50, r.y - 35, { steps: 12 });
    await tab.mouse.up();
  });
  await test('Create an animation', async () => {
    await step('effect');
    await title.click();
    const rail = tab.locator('.unified-rail:visible');
    await rail
      .getByText('Animation timeline', { exact: false })
      .first()
      .click();
    await click('Rise', rail);
    await step('trigger');
    await click('Page load', rail);
    await step('timing');
    const duration = rail.getByLabel('Duration in seconds');
    await duration.fill('1.5');
    await duration.press('Enter');
    await step('play');
    await click('Preview');
  });
  for (const width of [1260, 390]) {
    await tab.setViewportSize({ width, height: 820 });
    async function restartOnPhone() {
      if (width !== 390) return;
      await step('finished');
      await click('Practice checklist');
      await click('Restart');
      await click('Restart practice');
    }
    await test('Connect AI through MCP', async () => {
      await restartOnPhone();
      await step('annotate');
      await click('Annotate');
      await step('link');
      await click('Connect AI via MCP');
      const dialog = tab.locator('dialog.practice-simulation');
      await shot('mcp-' + width);
      await dialog.getByRole('radio', { name: 'Read only' }).check();
      await dialog.getByLabel('Connection name').fill('Reviewer');
      await click('Create practice link');
      await step('connect');
      if (width === 1260) {
        await tab.reload();
        await step('connect');
        await click('Annotate');
        await click('Connect AI via MCP');
      }
      const link = await dialog.locator('code').textContent();
      assert.equal(new URL(link).hostname, 'studio.invalid');
      const input = dialog.getByLabel(/MCP server URL/);
      await input.fill('invalid');
      assert(await button('Test practice connection').isDisabled());
      await input.fill(link);
      await click('Test practice connection');
      await click('Done');
    });
    await test('Publish to iGEM', async () => {
      await restartOnPhone();
      await step('inspect');
      await click('Preview');
      await tab.locator('.nb-size').click();
      await tab.getByRole('option', { name: /Phone/ }).click();
      await step('destination');
      await click('Publish wiki');
      const dialog = tab.locator('.practice-simulation');
      const url = await dialog.locator('code').textContent();
      await dialog.getByLabel('Wiki URL or team name').fill(url);
      await dialog.getByLabel('Team ID').fill('1234');
      await step('review');
      if (width === 1260) {
        await tab.reload();
        await step('review');
        await click('Publish wiki');
        assert.equal(await dialog.getByLabel('Team ID').inputValue(), '1234');
      }
      await shot('publish-' + width);
      assert(await button('Simulate publish').isDisabled());
      await dialog.getByRole('switch').click();
      await click('Simulate publish');
      await click('Done');
    });
  }
  await open('Pages & navigation');
  await step('finished');
  assert.deepEqual(await api('projects'), initial);
  assert.deepEqual(failures, []);
  console.log(
    'PASS 5 advanced lessons with writes blocked, no changes to projects',
  );
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
