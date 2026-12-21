import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
import { temporaryWorkspace } from './test-scratch.mjs';

const dir = await temporaryWorkspace('tutorial');
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const { api } = studioFixture(origin);
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  headless: true,
});
const tab = await browser.newPage({ viewport: { width: 1280, height: 850 } });
tab.setDefaultTimeout(9000);
await tab.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
const button = (name) => tab.getByRole('button', { name, exact: true });
async function openTour(name = 'Tutorial') {
  await button(name).click();
  await tab.locator('.tutorial-tour').click();
}
const guide = tab.locator('dialog.studio-tutorial:has(.tutorial-card)');
const title = guide.locator('h2');
const errors = [];
tab.on('pageerror', (e) => errors.push(e.message));
const shot = (id) =>
  tab.screenshot({
    path: path.resolve('work/tutorial-' + id + '.png'),
    animations: 'disabled',
  });
const dimensions = async (width, height) =>
  tab.setViewportSize({ width, height });
async function checkStep(n, selector) {
  await guide.waitFor();
  await tab.waitForTimeout(100);
  const info = await guide.evaluate((root, selector) => {
    const target = [...document.querySelectorAll(selector)].find(
      (e) => e.offsetWidth && e.offsetHeight,
    );
    const r = root.querySelector('.tutorial-spot');
    const c = root.querySelector('.tutorial-card');
    const b = c.getBoundingClientRect();
    const s = r.getBoundingClientRect();
    const t = target?.getBoundingClientRect();
    return {
      title: c.querySelector('h2').innerText,
      fits:
        b.left >= 0 &&
        b.top >= 0 &&
        b.right <= innerWidth &&
        b.bottom <= innerHeight &&
        c.scrollWidth <= c.clientWidth + 1,
      matches:
        t &&
        !r.hidden &&
        t.left >= s.left - 6 &&
        t.right <= s.right + 6 &&
        t.top >= s.top - 6 &&
        t.bottom <= s.bottom + 6,
      overlap:
        b.right > s.left &&
        b.left < s.right &&
        b.top < s.bottom &&
        b.bottom > s.top,
    };
  }, selector);
  console.log(n, JSON.stringify(info));
  assert(info.fits && info.matches && !info.overlap);
}
try {
  await tab.goto(origin + '/workspace');
  await openTour();
  await shot('welcome');
  await checkStep(1, '.library-start-actions');
  await tab.keyboard.press('ArrowRight');
  await checkStep(2, '.library-team-card');
  await tab.keyboard.press('Escape');
  await guide.waitFor({ state: 'detached' });
  await tab.reload();
  await openTour('Resume tutorial');
  await checkStep(2, '.library-team-card');
  await button('Back').click();
  await button('All steps').click();
  await guide.getByRole('button', { name: /Save a reusable/ }).click();
  await checkStep(3, '.library-team-heading button');
  await button('Next').click();
  await checkStep(4, '.library-project-title .manage-fonts');
  await button('Next').click();
  await checkStep(5, '.library-start-actions');
  await button('Continue').click();
  await tab.locator('.tutorial-handoff').waitFor();
  assert.equal((await api('projects')).projects.length, 0);
  await button('Use Luca').click();
  await tab.locator('#library-project-name').fill('Guided example');
  await button('Create & open editor').click();
  await tab.waitForURL(/studio=1&project=/);
  const id = new URL(tab.url()).searchParams.get('project');
  await guide.waitFor();
  assert(!new URL(tab.url()).searchParams.has('tutorial'));
  const snapshot = async () => (await api('export', null, id)).values;
  const initial = await snapshot();
  await tab
    .locator('.unified-rail .studio-insert-button')
    .waitFor({ state: 'visible' });
  const selectors = [
    '.nb-switch [aria-label="Edit"]',
    '.unified-rail .studio-insert-button',
    '.unified-rail .library-open',
    '.studio-tool-tabs [aria-label="Layers"]',
    '.studio-tool-tabs [aria-label="Pages"]',
    '.studio-tool-tabs [aria-label="Properties"]',
    '.nb-bar .nb-move',
    '.nb-switch [aria-label="Annotate"]',
    '.nb-switch [aria-label="Annotate"]',
    '.nb-bar .nb-size',
    '.nb-bar .wiki-trigger',
  ];
  for (let i = 0; i < selectors.length; i++) {
    if (i === 1) await shot('insert');
    await checkStep(i + 1, selectors[i]);
    await button(i === selectors.length - 1 ? 'Finish' : 'Next').click();
  }
  await guide.waitFor({ state: 'detached' });
  assert.deepEqual(await snapshot(), initial);
  await button('Tutorial').click();
  const [sample] = await Promise.all([
    tab.waitForEvent('popup'),
    tab.getByRole('link', { name: 'Open practice site' }).click(),
  ]);
  await sample
    .locator('.practice-strip[data-task="title"]')
    .waitFor({ timeout: 9500 });
  await sample.close();
  assert.equal(new URL(tab.url()).searchParams.get('project'), id);
  assert.deepEqual(await snapshot(), initial);
  await openTour();
  await button('All steps').click();
  await shot('steps');
  await button('Start over').click();
  await button('Skip tutorial').click();
  await button('Annotate').click();
  await openTour();
  await button('Next').click();
  await button('Show edit tools').click();
  await tab.locator('.unified-rail .studio-insert-button').waitFor();
  await checkStep(2, selectors[1]);
  await button('Pause tutorial').click();
  await tab.reload();
  await openTour('Resume tutorial');
  await dimensions(390, 844);
  await shot('phone');
  await checkStep(2, selectors[1]);
  await tab.keyboard.press('ArrowLeft');
  for (let i = 0; i < selectors.length; i++) {
    await checkStep(i + 1, selectors[i]);
    if (i + 1 < selectors.length) await tab.keyboard.press('ArrowRight');
  }
  await button('All steps').click();
  await guide.getByRole('button', { name: /Publish when/ }).click();
  await checkStep(selectors.length, selectors.at(-1));
  await button('Finish').click();
  await tab.goto(origin + '/workspace');
  for (const width of [390, 320]) {
    await dimensions(width, 700);
    await openTour();
    await checkStep(1, '.library-start-actions');
    await button('Next').click();
    await shot('template-' + width);
    await checkStep(2, '.library-team-card');
    await button('Next').click();
    await checkStep(3, '.library-team-heading button');
    await button('Next').click();
    await checkStep(4, '.library-project-title .manage-fonts');
    await button('Next').click();
    await checkStep(5, '.library-project-actions .studio-primary');
    await button('All steps').click();
    await button('End tutorial').click();
    assert(
      await tab.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  // Simulate a team that removed all starter designs.
  await tab.route('**/api/projects', async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    await route.fulfill({ response, json: { ...json, teamTemplates: [] } });
  });
  await dimensions(1280, 800);
  await tab.goto(origin + '/workspace');
  await openTour();
  await button('Next').click();
  await checkStep(2, '.library-team-heading button');
  await button('All steps').click();
  await guide.getByRole('button', { name: /Continue in the editor/ }).click();
  await button('Continue').click();
  const openStudio = tab.getByRole('link', { name: 'Open Studio' });
  assert.match(await openStudio.getAttribute('href'), /tutorial=1/);
  await button('Cancel').click();
  assert.doesNotMatch(await openStudio.getAttribute('href'), /tutorial=1/);
  await tab.unroute('**/api/projects');
  await tab.goto(origin + '/?project=' + id);
  await tab.locator('main').first().waitFor({ state: 'attached' });
  assert.equal(
    await tab.locator('.tutorial-launch, .studio-tutorial').count(),
    0,
  );
  assert.deepEqual(await snapshot(), initial);
  assert.deepEqual(errors, []);
  console.log(
    'PASS workspace and editor tutorial, resume, replay, desktop and phone, unchanged user content and public page.',
  );
} catch (e) {
  await shot('error');
  console.error(
    'Failure at',
    await title.textContent({ timeout: 500 }).catch(() => tab.url()),
  );
  throw e;
} finally {
  await browser.close();
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
}
