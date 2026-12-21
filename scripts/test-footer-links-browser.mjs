import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from './preview-studio.mjs';
const dir = await mkdtemp(path.resolve('work/links-test-'));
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
      data: { action: 'create', templateId, name: 'Footer test ' + templateId },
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
  await field('Show footer').waitFor();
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
const footer = frame.locator('footer').first();
const labels = () => footer.locator('a:not(.wiki-brand)').allTextContents();
const option = (name) =>
  p
    .getByRole('group', { name: 'Footer layout' })
    .getByRole('button', { name, exact: true });
const openLink = async (i) => {
  const b = btn('Edit Link ' + i);
  if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click();
};
const add = async (i, label, dest) => {
  await btn('Add link').click();
  await field('Link ' + i + ' text').fill(label);
  await choose('Link ' + i + ' destination', dest);
};
const layout = async (mode, display, selector = footer) => {
  await option(mode).click();
  for (
    let i = 0;
    i < 25 &&
    (await selector.evaluate((n) => getComputedStyle(n).display)) !== display;
    i++
  )
    await p.waitForTimeout(100);
  assert.equal(
    await selector.evaluate((n) => getComputedStyle(n).display),
    display,
  );
};
try {
  await start('regelerate');
  await pick('Judging');
  await btn('Pages').click();
  await btn('Loading animation').waitFor();
  await btn('Header & logo').waitFor();
  await shot('settings');
  await btn('Header & logo').click();
  await field('Site name').waitFor();
  await btn('Pages').click();
  await btn('Footer').click();
  await field('Show footer').waitFor();
  await footer.scrollIntoViewIfNeeded();
  await shot('initial');
  await layout('Row', 'flex');
  await btn('Align center').click();
  await p.getByText('Spacing', { exact: true }).first().click();
  await field('Footer gap').fill('32');
  await field('Footer padding').fill('22');
  await add(3, 'Our work', 'Description');
  const added = footer.locator('a[data-footer-link]').first();
  await added.waitFor();
  assert.equal(await added.getAttribute('href'), '/description');
  assert.equal(await footer.evaluate((n) => getComputedStyle(n).gap), '32px');
  assert.equal(
    await footer.evaluate((n) => getComputedStyle(n).paddingTop),
    '22px',
  );
  assert.equal(
    await footer.evaluate((n) => getComputedStyle(n).justifyContent),
    'center',
  );
  await btn('Move Link 3 up').click();
  await p.waitForTimeout(300);
  assert.deepEqual(await labels(), [
    'Back to the homepage ↑',
    'Our work',
    'Sponsors',
  ]);
  await btn('Edit Link 2').dragTo(btn('Edit Link 1'));
  await p.waitForTimeout(310);
  assert.deepEqual(await labels(), [
    'Our work',
    'Back to the homepage ↑',
    'Sponsors',
  ]);
  await btn('Remove Link 3').click();
  await p.waitForTimeout(240);
  assert.deepEqual(await labels(), ['Our work', 'Back to the homepage ↑']);
  await btn('Restore Sponsors').click();
  await footer.locator('a[href="/sponsors"]').waitFor();
  await add(4, 'Contact', 'Custom address…');
  await field('Link 4 custom address').fill('mailto:team@example.org');
  await footer.locator('a[href="mailto:team@example.org"]').waitFor();
  await layout('Stack', 'flex');
  assert.equal(
    await footer.evaluate((n) => getComputedStyle(n).flexDirection),
    'column',
  );
  await layout('Grid', 'grid');
  await footer.scrollIntoViewIfNeeded();
  await p.mouse.move(800, 180);
  const visibleGrid = footer.locator('[data-footer-grid]');
  await visibleGrid.waitFor();
  assert.equal(
    await visibleGrid.evaluate(
      (n) =>
        getComputedStyle(n)
          .gridTemplateColumns.split(' ')
          .filter((px) => parseFloat(px) > 0).length,
    ),
    4,
  );
  await shot('grid');
  await save();
  await p.reload();
  await footer.locator('a[data-footer-link]').first().waitFor();
  await btn('Edit').click();
  await added.click();
  await field('Link 1 text').waitFor();
  assert.equal(await field('Link 1 text').inputValue(), 'Our work');
  assert.deepEqual(await labels(), [
    'Our work',
    'Back to the homepage ↑',
    'Sponsors',
    'Contact',
  ]);
  await scope('This page').click();
  await openLink(1);
  await field('Link 1 text').fill('Judging criteria');
  await btn('Remove Link 4').click();
  await btn('Remove Link 2').click();
  await layout('Stack', 'flex');
  await btn('Align left').click();
  await save();
  await pick('Description');
  await footer.locator('a[href="mailto:team@example.org"]').waitFor();
  assert.deepEqual(await labels(), [
    'Our work',
    'Back to the homepage ↑',
    'Sponsors',
    'Contact',
  ]);
  await added.click();
  await openLink(1);
  await choose('Link 1 destination', 'Results');
  await save();
  await pick('Judging');
  await footer.locator('a[href="/results"]').waitFor();
  assert.deepEqual(await labels(), ['Judging criteria', 'Sponsors']);
  assert.equal(
    await footer.evaluate((n) => getComputedStyle(n).flexDirection),
    'column',
  );
  await btn('Clear page overrides').click();
  await footer.locator('a[href="mailto:team@example.org"]').waitFor();
  assert.deepEqual(await labels(), [
    'Our work',
    'Back to the homepage ↑',
    'Sponsors',
    'Contact',
  ]);
  await save();
  await btn('Remove Link 4').click();
  await footer
    .locator('a[href="mailto:team@example.org"]')
    .waitFor({ state: 'hidden' });
  await save();
  await pick('Home');
  await footer.locator('a[href="/results"]').waitFor();
  assert.deepEqual(await labels(), ['Our work', 'Back to top ↑']);
  await p.setViewportSize({ width: 390, height: 844 });
  await footer.scrollIntoViewIfNeeded();
  assert.ok(await footer.evaluate((n) => n.scrollWidth <= n.clientWidth + 1));
  await shot('phone');
  await p.setViewportSize({ width: 1320, height: 900 });
  for (const id of ['swiss', 'notebook-white', 'notebook-purple']) {
    await start(id);
    await btn('Footer').click();
    await add(2, 'Read more', 'Description');
    await layout('Grid', 'grid');
    const second = footer.locator('[data-footer-grid] a[data-footer-link]');
    await second.waitFor();
    await btn('Edit Link 1').click();
    await second.click();
    await field('Link 2 text').waitFor();
    await field('Show link 2').click();
    await second.waitFor({ state: 'hidden' });
    await field('Show link 2').click();
    await second.waitFor();
    assert.equal(await second.getAttribute('href'), '/description');
    await save();
    await p.setViewportSize({ width: 390, height: 844 });
    await second.waitFor();
    assert.ok(await footer.evaluate((n) => n.scrollWidth <= n.clientWidth + 1));
    await p.setViewportSize({ width: 1320, height: 900 });
  }
  await start('luca');
  await btn('Footer').click();
  await add(1, 'Learn more', 'Description');
  const native = frame
    .locator(
      '[data-layer-kind="section"][data-layer-id^="luca-footer-"] > .canvas-children',
    )
    .first();
  await native.locator('a[data-footer-link]').waitFor();
  await layout('Stack', 'flex', native);
  await btn('Align center').click();
  await native.scrollIntoViewIfNeeded();
  await shot('native');
  await save();
  await pick('Description');
  await native.locator('a[href="/description"]').waitFor();
  assert.equal(
    await native.evaluate((n) => getComputedStyle(n).flexDirection),
    'column',
  );
  assert.deepEqual(errors, []);
  console.log(
    'Passed footer add, remove, restore, reorder, layout, inheritance, phone, Pages shortcuts and native links.',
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
