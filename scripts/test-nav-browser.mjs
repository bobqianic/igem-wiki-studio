import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from './preview-studio.mjs';
const dir = await mkdtemp(path.resolve('work/nav-test-'));
console.log('Fixture:', dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const p = await browser.newPage({ viewport: { width: 1320, height: 900 } });
p.setDefaultTimeout(8500);
const errors = [];
p.on('pageerror', (e) => {
  console.log(e.message.slice(0, 144));
  errors.push(e.message);
});
await p.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());
const btn = (name, root = p) => root.getByRole('button', { name, exact: true });
const shot = (name) => p.screenshot({ path: path.join(dir, name + '.png') });
const frame = p.frameLocator('iframe[title="Website canvas"]');
const field = (name) =>
  p.locator('.identity').getByLabel(name, { exact: true });
const start = async (templateId) => {
  const { id } = await (
    await p.request.post(origin + '/api/projects', {
      headers: { origin },
      data: {
        action: 'create',
        templateId,
        name: 'Header and direct editing ' + templateId,
      },
    })
  ).json();
  assert.ok(id);
  await p.goto(origin + '/?studio=1&project=' + id);
  await frame.locator('main').first().waitFor();
  await btn('Edit').click();
  await btn('Footer').waitFor();
};
const save = async () => {
  await p.locator('.studio-topbar').getByText('Saved', { exact: true }).waitFor();
  await p.waitForTimeout(420);
};
const pick = async (name) => {
  await p.locator('.nb-pages').click();
  await p
    .getByRole('listbox', { name: 'Pages' })
    .getByRole('option', { name, exact: true })
    .click();
  await p.waitForTimeout(550);
};
const choose = async (fieldName, choice) => {
  await field(fieldName).click();
  await p.getByRole('option', { name: choice, exact: true }).click();
};
const scope = (name) =>
  p
    .getByRole('group', { name: 'Apply to' })
    .getByRole('button', { name, exact: true });

const nav = frame.locator('header .wiki-nav').first();
const bar = p.getByRole('toolbar', { name: 'Canvas formatting' });
const quick = (name) => bar.getByLabel(name, { exact: true });
async function header() {
  await btn('Header & logo').click();
  await btn('Add dropdown').waitFor();
}
try {
  await start('regelerate');
  await header();
  const before = await nav.locator(':scope > details').count();
  await shot('header');
  await btn('Add dropdown').click();
  await field('Dropdown name').fill('More');
  await field('Link label').fill('Our project');
  await choose('Destination', 'Description');
  await btn('Add link to dropdown').click();
  await field('Link label').fill('Contact');
  await choose('Destination', 'Custom address\u2026');
  await field('Contact custom address').fill('https://example.org/');
  await btn('Move Contact up').click();
  await nav
    .locator('a[href="https://example.org/"]')
    .first()
    .waitFor({ state: 'attached' });
  assert.equal(await nav.locator(':scope > details').count(), before + 1);
  assert.deepEqual(
    await nav.locator('details').last().locator('a').allTextContents(),
    ['Contact', 'Our project'],
  );
  await shot('dropdown');
  await btn('Remove Our project').click();
  await btn('Add link').click();
  await field('Link label').fill('Read more');
  await choose('Destination', 'Judging');
  await btn('Move Read more up').click();
  await btn('Centered').click();
  await nav
    .locator(':scope > a[href="/attributions"]')
    .waitFor({ state: 'attached' });
  await p.waitForTimeout(400);
  assert.equal(
    await nav.evaluate((el) => getComputedStyle(el).justifyContent),
    'center',
  );
  await shot('centered');
  assert.equal(
    await nav
      .locator('summary')
      .first()
      .evaluate((n) => n.firstChild.textContent.trim()),
    'Project',
  );
  await choose('Move link to menu', 'More');
  assert.equal(await field('Link label').inputValue(), 'Read more');
  await choose('Move link to menu', 'Top level');
  await btn('Move Read more up').click();
  await save();
  await pick('Description');
  await nav
    .locator(':scope > a[href="/attributions"]')
    .waitFor({ state: 'attached' });
  await frame
    .locator('.wiki-header')
    .first()
    .click({ position: { x: 12, y: 11 } });
  await scope('This page').click();
  await btn('Remove Read more').click();
  await btn('Remove More').click();
  await save();
  assert.equal(
    await nav.locator(':scope > a[href="/attributions"]').count(),
    0,
  );
  await pick('Home');
  await nav
    .locator(':scope > a[href="/attributions"]')
    .waitFor({ state: 'attached' });
  await btn('Pages').click();
  await btn('Footer').click();
  await btn('Add image link').click();
  const imgField = p.locator(
    '.identity-action[data-expanded] input[aria-label$=" text"]',
  );
  await imgField.fill('Project badge');
  await field('Footer link image file').setInputFiles(
    path.resolve('public/templates/swiss/team-mark-black.png'),
  );
  const image = frame
    .locator('footer a[data-footer-link] img[alt="Project badge"]')
    .first();
  await image.waitFor({ state: 'attached' });
  await field('Link image width').fill('112');
  await p
    .locator('.identity-action[data-expanded] [aria-label$=" destination"]')
    .first()
    .click();
  await p.getByRole('option', { name: 'Description', exact: true }).click();
  await frame
    .locator('footer a[href="/description"] img[alt="Project badge"]')
    .first()
    .waitFor();
  await image.scrollIntoViewIfNeeded();
  await shot('image');
  await save();
  await p.reload();
  await btn('Edit').click();
  await image.waitFor();
  assert.equal(await image.evaluate((el) => el.width), 112);
  const target = frame
    .locator('main p[data-template-key]')
    .filter({ hasText: /\w{5}/ })
    .first();
  await btn('Header & logo').waitFor();
  await p.waitForTimeout(420);
  await target.scrollIntoViewIfNeeded();
  await target.hover();
  await quick('Edit text').click();
  const input = frame.getByLabel('Edit text on canvas');
  await input.fill('A new sentence typed on the canvas.');
  await btn('Done', p.locator('.quick-input')).click();
  const sentence = frame
    .getByText('A new sentence typed on the canvas.', { exact: true })
    .first();
  await sentence.waitFor();
  await sentence.dblclick();
  await input.fill('Cancelled');
  await input.press('Escape');
  await sentence.waitFor();
  await sentence.hover();
  await quick('Font family').click();
  await p
    .getByRole('listbox', { name: 'Font family' })
    .getByRole('option', { name: 'Georgia', exact: true })
    .click();
  await quick('Font size').fill('24');
  await quick('Font size').press('Enter');
  await quick('Italic').click();
  await quick('Bold').click();
  await quick('Align center').click();
  await p.waitForTimeout(600);
  console.log(
    'Changed text',
    await sentence.evaluate((n) => getComputedStyle(n).font),
  );
  assert.equal(
    await sentence.evaluate((n) => getComputedStyle(n).fontSize),
    '24px',
  );
  assert.equal(
    await sentence.evaluate((n) => getComputedStyle(n).textAlign),
    'center',
  );
  assert.equal(
    await sentence.evaluate((n) => getComputedStyle(n).fontStyle),
    'italic',
  );
  await shot('formatting');
  await quick('Underline').click();
  await p.waitForTimeout(240);
  assert.equal(
    await sentence.evaluate((el) => getComputedStyle(el).textDecorationLine),
    'underline',
  );
  await btn('Undo design change').click();
  await p.waitForTimeout(240);
  assert.notEqual(
    await sentence.evaluate((el) => getComputedStyle(el).textDecorationLine),
    'underline',
  );
  await sentence.hover();
  await quick('Move element').waitFor();
  const handle = await quick('Move element').boundingBox();
  const x = handle.x + 12,
    y = handle.y + 12;
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + 2, y + 32, { steps: 6 });
  await frame.locator('[data-alignment-guide]:visible').first().waitFor();
  await shot('guides');
  await p.keyboard.down('Alt');
  await p.mouse.move(x + 3, y + 33);
  assert.equal(
    await frame.locator('[data-alignment-guide]:visible').count(),
    0,
  );
  await p.keyboard.up('Alt');
  await p.mouse.move(x + 2, y + 32);
  await p.mouse.up();
  await p.waitForTimeout(390);
  assert.notEqual(
    await sentence.evaluate((n) => getComputedStyle(n).translate),
    'none',
  );
  await save();
  await p.reload();
  await sentence.waitFor();
  assert.equal(
    await sentence.evaluate((n) => getComputedStyle(n).fontSize),
    '24px',
  );
  assert.notEqual(
    await sentence.evaluate((n) => getComputedStyle(n).translate),
    'none',
  );
  for (const id of ['swiss', 'notebook-white', 'notebook-purple', 'luca']) {
    await start(id);
    await header();
    await btn('Add link').click();
    await field('Link label').fill('Go home');
    const visible = frame
      .locator('nav a[data-nav-id]')
      .filter({ hasText: 'Go home' })
      .first();
    await visible.waitFor({ state: 'attached' });
    await btn('Logo right').click();
    await p.waitForTimeout(350);
    console.log(id, await frame.locator('nav [data-nav-id]').count());
    await shot(id);
    await save();
    await btn('Preview').click();
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(420);
    if (id !== 'luca') await frame.locator('.menu-toggle').first().click();
    await visible.waitFor();
    const group = frame.locator('nav details.nav-group').first();
    await group.locator('summary').click();
    await group.locator('a').first().waitFor();
    await shot(id + '-phone');
    if (id === 'luca') {
      await p.setViewportSize({ width: 1320, height: 900 });
      await btn('Edit').click();
      const native = frame
        .locator('main [data-node-text="title"]')
        .filter({ hasText: 'reGELerate' })
        .first();
      await native.dblclick();
      await input.fill('A new heading');
      await input.press('Control+Enter');
      const changed = frame.getByText('A new heading', { exact: true }).first();
      await changed.waitFor();
      await changed.hover();
      await quick('Font family').click();
      await p
        .getByRole('listbox', { name: 'Font family' })
        .getByRole('option', { name: 'Georgia', exact: true })
        .click();
      await p.waitForTimeout(250);
      assert.ok(
        (
          await changed.evaluate((el) => getComputedStyle(el).fontFamily)
        ).includes('Georgia'),
      );
      await save();
      await p.reload();
      await changed.waitFor();
    }
    assert.ok(
      await visible.evaluate(
        (n) =>
          n.ownerDocument.documentElement.scrollWidth <=
          n.ownerDocument.documentElement.clientWidth + 1,
      ),
    );
    await p.setViewportSize({ width: 1320, height: 900 });
  }
  assert.deepEqual(errors, []);
  console.log(
    'Passed navigation lists, dropdown editing, page overrides, image upload, inline text, alignment, saving and template coverage.',
  );
} catch (e) {
  await shot('failure');
  console.log(
    (
      await p
        .locator('.nb-properties')
        .innerText()
        .catch(() => '')
    ).slice(0, 700),
  );
  throw e;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
