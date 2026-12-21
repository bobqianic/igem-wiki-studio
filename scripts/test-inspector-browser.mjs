import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from './preview-studio.mjs';
const dir = await mkdtemp(path.resolve('work/inspector-test-'));
console.log('Fixture:', dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const p = await browser.newPage({ viewport: { width: 1320, height: 900 } });
p.setDefaultTimeout(11000);
p.on('dialog', (d) => d.accept());
const errors = [];
p.on('pageerror', (e) => {
  console.log(e.message.slice(0, 144));
  errors.push(e.message);
});
await p.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());
const btn = (name, root = p) => root.getByRole('button', { name, exact: true });
const shot = (name) => p.screenshot({ path: path.join(dir, name + '.png') });
const frame = p.frameLocator('iframe[title="Website canvas"]');
const start = async (templateId) => {
  const { id } = await (
    await p.request.post(origin + '/api/projects', {
      headers: { origin },
      data: {
        action: 'create',
        templateId,
        name: 'Inspector ' + Date.now() + templateId,
      },
    })
  ).json();
  assert.ok(id);
  await p.goto(origin + '/?studio=1&project=' + id);
  await frame.locator('main').first().waitFor();
  await btn('Edit').click();
  await btn('Footer').waitFor();
};

const field = (name) => p.getByRole('combobox', { name, exact: true });
const option = (name) => p.getByRole('option', { name, exact: true });
const popup = (name) => p.getByRole('dialog', { name, exact: true });
const right = { button: 'right' };
const wait = () => p.waitForTimeout(290);
const esc = async () => {
  await p.keyboard.press('Escape');
  await wait();
};
const heading = frame.locator('main h1[data-template-key]').first();
const area = p.locator('.nb-properties');
const panelShot = (name) =>
  area.screenshot({ path: path.join(dir, name + '.png') });
const open = async (name, n) => {
  const c = field(name);
  await c.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await c.click();
  const list = p.getByRole('listbox', { name, exact: true });
  await list.waitFor();
  await wait();
  assert.equal(await list.getByRole('option').count(), n);
  const box = await list.boundingBox(),
    viewport = p.viewportSize();
  assert.ok(
    box.y >= 0 &&
      box.x >= 0 &&
      box.y + box.height <= viewport.height + 1 &&
      box.x + box.width <= viewport.width + 1,
    'Menu inside viewport',
  );
  assert.equal(
    await list.evaluate((el) => el.scrollWidth > el.clientWidth + 1),
    false,
  );
};
const choose = async (name, value, n) => {
  await open(name, n);
  await option(value).click();
  await wait();
  assert.equal(await field(name).innerText(), value);
};
const testContext = (el) =>
  el.evaluate(
    (n) =>
      !n.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 3,
          clientY: 3,
        }),
      ),
  );
try {
  await start('regelerate');
  await wait();
  const sections = area.locator('.ds-scroll[data-theme-tools]');
  assert.deepEqual(await sections.locator('h2').allTextContents(), [
    'Site theme',
    'More tools',
  ]);
  assert.equal(
    await area.getByRole('navigation', { name: 'Template tools' }).count(),
    0,
  );
  for (const [name, labels] of [
    ['Shared layout', ['Header & logo', 'Footer']],
    [
      'More tools',
      ['Reusable blocks', 'Animate', 'Edit SVG', 'Add JavaScript', 'History'],
    ],
  ]) {
    const actions = sections
      .getByRole('group', { name, exact: true })
      .getByRole('button');
    assert.deepEqual(
      (await actions.allTextContents()).map((label) => label.trim()),
      labels,
    );
    const boxes = await actions.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().toJSON()),
    );
    assert.ok(
      boxes.every(
        (b, i) =>
          Math.abs(
            b.width - (i === 4 ? boxes[1].right - boxes[0].x : boxes[0].width),
          ) < 1 &&
          b.height === boxes[0].height &&
          b.x === boxes[i % 2].x,
      ),
    );
  }
  await panelShot('shortcuts');
  await p.getByText('Page layout', { exact: true }).click();
  await p.getByLabel('Section gap (px)').waitFor();
  await p.getByText('Page layout', { exact: true }).click();
  await heading.click({ position: { x: 15, y: 12 } });
  await area
    .locator('.ds-group > summary')
    .filter({ hasText: 'Typography' })
    .last()
    .click();
  await open('Font', 6);
  await panelShot('fonts');
  await option('Georgia').click();
  await wait();
  assert.equal(await field('Font').innerText(), 'Georgia');
  await open('Align', 5);
  await panelShot('align');
  await p.keyboard.press('End');
  await p.keyboard.press('Enter');
  await wait();
  assert.equal(await field('Align').innerText(), 'Justified');
  await choose('Align', 'Original', 5);
  await choose('Font', 'Original', 6);
  await p.setViewportSize({ width: 960, height: 585 });
  await open('Font', 6);
  await esc();
  await p.setViewportSize({ width: 1320, height: 900 });
  assert.equal(await field('Font').getAttribute('aria-expanded'), 'false');
  assert.equal(
    await testContext(
      area.getByRole('spinbutton', { name: 'Text size', exact: true }),
    ),
    false,
  );
  console.log('Typography settings, keyboard and quick actions passed');
  await start('regelerate');
  await btn('Pages').click();
  await btn('Loading animation').click();
  await open('Show animation', 3);
  await panelShot('frequency');
  await option('First visit, then after expiry').click();
  await p.locator('#loading-expiry').waitFor();
  await choose('Show animation', 'Every page visit', 3);
  assert.equal(await p.locator('#loading-expiry').count(), 0);
  await open('Animation style', 5);
  await panelShot('animation');
  await option('HTML / SVG / JavaScript animation').click();
  await p.getByLabel('Animation JavaScript').waitFor();
  await choose('Animation style', 'Custom CSS animation', 5);
  await p.getByLabel('Custom animation CSS').waitFor();
  await choose('Animation style', 'Spin', 5);
  await btn('Save animation').click();
  await wait();
  await p.reload();
  await heading.waitFor();
  await btn('Edit').click();
  await btn('Pages').click();
  await btn('Loading animation').click();
  await field('Animation style').waitFor();
  assert.equal(await field('Animation style').innerText(), 'Spin');
  assert.equal(await field('Show animation').innerText(), 'Every page visit');
  console.log('Loading options and persistence passed');
  await start('regelerate');
  const menu = popup('Layer order'),
    pageMenu = popup('Page actions');
  await heading.click({ ...right, position: { x: 18, y: 10 } });
  await menu.waitFor();
  await wait();
  await shot('context');
  await btn('Copy', menu).click();
  await menu.waitFor({ state: 'hidden' });
  await p.locator('.object-bounds button[data-edge="nw"]').click(right);
  await btn('Duplicate', menu).waitFor();
  await esc();
  const logo = frame.locator('.wiki-header .wiki-brand').first();
  await logo.click(right);
  await btn('Edit header & logo', pageMenu).click();
  await p.getByLabel('Site name', { exact: true }).waitFor();
  await logo.click(right);
  await btn('Page settings', pageMenu).click();
  await btn('Reusable blocks').waitFor();
  const tick = frame.locator('.notebook-section-tick').nth(1);
  await tick.click(right);
  await btn('Edit sidebar', pageMenu).click();
  await p.getByLabel('Sidebar title', { exact: true }).waitFor();
  const footer = frame.locator('footer .brand-word').first();
  await footer.scrollIntoViewIfNeeded();
  await wait();
  await footer.click(right);
  await btn('Edit footer', pageMenu).click();
  await p.getByLabel('Show footer', { exact: true }).waitFor();
  await footer.click(right);
  await btn('Paste', pageMenu).click();
  await frame.locator('[data-canvas-copy]').first().waitFor();
  console.log(
    'Right-click on a target, handles, header, sidebar, and footer passed',
  );
  await start('regelerate');
  await btn('Annotate').click();
  await heading.click(right);
  await popup('Annotation actions').waitFor();
  await esc();
  assert.equal(await popup('Annotation actions').count(), 0);
  await heading.click({ ...right, position: { x: 10, y: 16 } });
  const notes = popup('Annotation actions');
  await notes.waitFor();
  await shot('annotate');
  await btn('Annotate here', notes).click();
  await p.getByLabel('Request', { exact: true }).waitFor();
  await btn('Cancel').click();
  await heading.click(right);
  await btn('Annotate whole page', notes).click();
  await p.getByLabel('Request', { exact: true }).waitFor();
  await btn('Cancel').click();
  await btn('Preview').click();
  await wait();
  assert.equal(await testContext(frame.locator('main h1').first()), false);
  console.log('Annotation and native preview menus passed');
  assert.deepEqual(errors, []);
} catch (e) {
  await shot('failure');
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
