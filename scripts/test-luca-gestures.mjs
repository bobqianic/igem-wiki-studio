import assert from 'node:assert/strict';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from './preview-studio.mjs';
import { temporaryWorkspace } from './test-scratch.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
const dir = await temporaryWorkspace('luca-gestures');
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
  tab.setDefaultTimeout(9000);
  await tab.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  const failures = [];
  tab.on('pageerror', (e) => failures.push(e.message));

  const frame = tab.frameLocator('iframe[title="Website canvas"]');
  tab.on('response', (r) => {
    if (r.url().startsWith(origin + '/api/') && r.status() >= 400) {
      console.error('API', r.status(), new URL(r.url()).pathname);
      failures.push(new URL(r.url()).pathname);
    }
  });
  const by = (selector) => frame.locator(selector).first();
  const wait = () => tab.waitForTimeout(650);
  async function open(slug) {
    await tab.goto(
      origin +
        '/' +
        (slug === 'home' ? '' : slug) +
        '?studio=1&design=1&project=' +
        id,
    );
    await by('[data-layer-kind=text]').waitFor();
    await tab.locator('.unified-rail .studio-insert-button').first().waitFor();
    await wait();
  }
  const center = async (el) => {
    await el.evaluate((n) => {
      if (!n.closest('[data-site-header]'))
        n.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    await tab.waitForTimeout(250);
  };
  const edit = async (selector, value) => {
    const el = by(selector);
    await center(el);
    await el.dblclick();
    const field = frame.getByLabel('Edit text on canvas');
    await field.fill(value);
    await tab
      .locator('.quick-input')
      .getByRole('button', { name: 'Done', exact: true })
      .click();
    await wait();
    assert.equal((await el.textContent()).trim(), value);
  };
  const drag = async (selector) => {
    const el = by(selector);
    await center(el);
    const b = await el.boundingBox();
    const x = b.x + b.width / 2,
      y = b.y + Math.min(21, b.height / 2);
    await tab.mouse.move(x, y);
    await tab.mouse.down();
    await tab.mouse.move(x + 18, y + 10, { steps: 6 });
    const live = await el.boundingBox();
    await tab.mouse.up();
    await wait();
    const after = await el.boundingBox();
    console.log(
      'moved',
      selector,
      live.x - b.x,
      after.x - b.x,
      await el.evaluate((n) => getComputedStyle(n).translate),
    );
    assert(
      Math.abs(after.x - b.x - 18) < 6,
      'drag distance ' + (after.x - b.x) + ' for ' + selector,
    );
    const selected = by('[data-quick-bound]');
    await selected.waitFor();
    const width = await selected.evaluate((n) => n.offsetWidth);
    const handle = tab
      .locator('.nb-frame [aria-label="Resize bottom right"]')
      .first();
    await handle.waitFor();
    const r = await handle.boundingBox();
    await tab.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await tab.mouse.down();
    await tab.mouse.move(r.x + r.width / 2 - 14, r.y + r.height / 2 + 8, {
      steps: 7,
    });
    await tab.mouse.up();
    await wait();
    const revised = await selected.evaluate((n) => n.offsetWidth);
    assert(
      Math.abs(revised - width) >= 5,
      'resize ' + width + ' to ' + revised + ' for ' + selector,
    );
    console.log('drag + resize', selector, width, revised);
  };
  let slug = '';
  const test = async (page, name, fn) => {
    try {
      if (slug !== page) await open(page);
      slug = page;
      await tab.keyboard.press('Escape');
      await fn();
      console.log('PASS', name);
    } catch (e) {
      slug = '';
      failures.push(name);
      console.error('FAIL', name, String(e).slice(0, 420));
      await tab.screenshot({ path: 'work/luca-' + name + '.png' });
    }
  };
  const footer =
    '[data-layer-id^="luca-footer-brand-"] [data-node-text="title"]';
  const name = '[data-site-header] [data-node-text="linkLabel"]';
  const group = '[data-nav-id="luca-project"] > summary > [data-part-label]';
  const link = '[data-nav-id="description"] [data-part-label]';
  await test('home', 'brand', () => edit(name, 'Studio name'));
  await test('home', 'logo', () =>
    drag('[data-site-header] [data-layer-kind=html]'),
  );
  await test('home', 'group', () => edit(group, 'Our work'));
  await test('home', 'link', async () => {
    if (!(await by(link).isVisible())) await by(group).click();
    await edit(link, 'Overview');
  });
  await test('home', 'sponsor', async () => {
    if (await by(link).isVisible()) await by(group).click();
    await drag('[data-layer-id="luca-home-sponsor-2"]');
  });
  await test('home', 'footer', () => edit(footer, 'Our lab'));
  await test('home', 'footer-position', () => drag(footer));
  await test('home', 'saved', async () => {
    await open('home');
    for (const [selector, label] of [
      [name, 'Studio name'],
      [group, 'Our work'],
      [link, 'Overview'],
      [footer, 'Our lab'],
    ])
      assert.equal((await by(selector).textContent()).trim(), label);
    assert.equal(await frame.locator('.luca-sponsor-copy').count(), 0);
    const clean = await browser.newPage();
    await clean.goto(origin + '/?project=' + id);
    for (const [selector, label] of [
      [name, 'Studio name'],
      [group, 'Our work'],
      [link, 'Overview'],
      [footer, 'Our lab'],
    ])
      assert.equal(
        (await clean.locator(selector).first().textContent()).trim(),
        label,
      );
    await clean.close();
    await tab.getByRole('button', { name: 'Preview', exact: true }).click();
    await by('.luca-sponsor-copy').waitFor({ state: 'attached' });
  });
  await test('description', 'caption', () =>
    edit('[data-canvas-part="caption"]', 'The process'),
  );
  await test('description', 'video', () => drag('[data-layer-kind="video"]'));
  const heading = '[data-layer-kind="accordion"] [data-node-text="title"]';
  const summary = 'summary[data-canvas-part]';
  const body = '[data-canvas-part="body"]';
  await test('human-practices', 'accordion', () =>
    edit(heading, 'My interviews'),
  );
  await test('human-practices', 'summary', () =>
    edit(summary, 'First conversation'),
  );
  await test('human-practices', 'body', async () => {
    if (!(await by(body).isVisible())) await by(summary).click();
    await edit(body, 'A short report');
  });
  await test('human-practices', 'saved-accordion', async () => {
    await open('human-practices');
    for (const [selector, label] of [
      [heading, 'My interviews'],
      [summary, 'First conversation'],
      [body, 'A short report'],
    ])
      assert.equal((await by(selector).textContent()).trim(), label);
    const copy = await browser.newPage();
    await copy.goto(origin + '/human-practices?project=' + id);
    for (const [selector, label] of [
      [heading, 'My interviews'],
      [summary, 'First conversation'],
      [body, 'A short report'],
    ])
      assert.equal(
        (await copy.locator(selector).first().textContent()).trim(),
        label,
      );
    await copy.close();
  });
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
