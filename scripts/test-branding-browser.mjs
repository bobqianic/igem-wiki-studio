import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from './preview-studio.mjs';
const dir = await mkdtemp(path.resolve('work/header-test-'));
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
      data: { action: 'create', templateId, name: 'Header test ' + templateId },
    })
  ).json();
  assert.ok(id);
  await p.goto(origin + '/?studio=1&project=' + id);
  await frame.locator('main').first().waitFor();
  await btn('Edit').click();
  await btn('Header & logo').waitFor();
};
const save = async () => {
  await p.locator('.studio-topbar').getByText('Saved', { exact: true }).waitFor();
  await field('Site name').waitFor();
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
const upload = async () => {
  await field('Upload logo').setInputFiles(
    path.resolve('public/templates/swiss/team-mark-black.png'),
  );
  await btn('Restore logo').waitFor();
};
try {
  await start('regelerate');
  const logo = frame
    .locator('.wiki-header .wiki-brand .brand-mark img')
    .first();
  const title = frame.locator('.wiki-header .wiki-brand .brand-word').first();
  await logo.click();
  await field('Site name').waitFor();
  await shot('logo');
  assert.equal(await field('Site name').inputValue(), 'reGELerate');
  assert.equal(await field('Tagline').inputValue(), 'iGEM · PROJECT WIKI');
  assert.equal(await btn('All pages').getAttribute('aria-pressed'), 'true');
  await frame
    .locator('.wiki-header')
    .first()
    .click({ position: { x: 10, y: 12 } });
  await field('Site name').waitFor();
  await p.getByText('Advanced', { exact: true }).first().click();
  await btn('Browse elements').waitFor();
  await p.getByText('Advanced', { exact: true }).first().click();
  await field('Site name').fill('Studio example');
  await title.getByText('iGEM · PROJECT WIKI', { exact: true }).waitFor();
  await field('Tagline').fill('PROJECT JOURNAL');
  await choose('Logo and name link', 'Custom address…');
  await field('Custom address').fill('https://example.org/');
  await frame
    .locator('.wiki-header .wiki-brand[href="https://example.org/"]')
    .first()
    .waitFor();
  await choose('Logo and name link', 'Description');
  await field('Logo size').fill('52');
  await upload();
  await field('Name size').fill('24');
  for (const [label, value] of [
    ['Header background', '#fff8ea'],
    ['Name color', '#234153'],
  ]) {
    await p
      .getByRole('button', { name: new RegExp('^' + label + ':') })
      .click();
    const hex = p.getByLabel(label + ' hex code');
    await hex.fill(value);
    await hex.press('Enter');
    await hex.press('Escape');
  }
  await frame.locator('.wiki-header[style*="255, 248, 234"]').first().waitFor();
  assert.equal(
    await title.evaluate((n) => getComputedStyle(n).color),
    'rgb(35, 65, 83)',
  );
  assert.equal(
    await title.evaluate((n) => getComputedStyle(n).fontSize),
    '24px',
  );
  await p.getByText('Image details', { exact: true }).click();
  await field('Logo description').fill('New studio logo');
  await frame
    .locator('.wiki-header .wiki-brand img[alt="New studio logo"]')
    .first()
    .waitFor();
  assert.equal(
    await frame
      .locator('.wiki-header .wiki-brand')
      .first()
      .getAttribute('href'),
    '/description',
  );
  assert.match(await logo.getAttribute('src'), /\/api\/media\//);
  assert.equal(Math.round((await logo.boundingBox()).width), 52);
  await field('Show logo').uncheck();
  await logo.waitFor({ state: 'hidden' });
  assert.ok(await field('Logo size').isDisabled());
  await field('Show logo').check();
  await logo.waitFor();
  await shot('edited');
  await p.setViewportSize({ width: 390, height: 844 });
  await shot('phone');
  await p.setViewportSize({ width: 1320, height: 900 });
  await save();
  await p.reload();
  await frame.getByText('PROJECT JOURNAL', { exact: true }).first().waitFor();
  await btn('Edit').click();
  await pick('Judging');
  await frame.getByText('PROJECT JOURNAL', { exact: true }).first().waitFor();
  await title.click();
  await field('Site name').waitFor();
  await btn('This page').click();
  await field('Site name').fill('Judging only');
  await save();
  await pick('Home');
  await title.getByText('PROJECT JOURNAL', { exact: true }).waitFor();
  assert.ok((await title.innerText()).includes('Studio example'));
  await logo.click();
  await btn('Restore logo').click();
  await frame
    .locator('.wiki-header .wiki-brand img[src*="regelerate-logo.png"]')
    .first()
    .waitFor();
  await save();
  await btn('Add dropdown').scrollIntoViewIfNeeded();
  await btn('Add link').waitFor();
  await shot('menu');
  for (const t of ['notebook-white', 'notebook-purple', 'swiss']) {
    await start(t);
    await logo.click();
    await field('Site name').waitFor();
    assert.equal(await field('Site name').inputValue(), 'reGELerate');
    await field('Site name').fill('Team name');
    await title.filter({ hasText: 'Team name' }).waitFor();
    await save();
  }
  await start('luca');
  await btn('Header & logo').click();
  await field('Site name').waitFor();
  await shot('native');
  await field('Site name').fill('Native name');
  await upload();
  await field('Logo size').fill('44');
  await frame
    .locator('[data-site-header] img.studio-brand-replacement')
    .first()
    .waitFor();
  await frame.getByText('Native name', { exact: true }).first().waitFor();
  await save();
  await pick('Description');
  await frame
    .locator('[data-site-header] img.studio-brand-replacement')
    .first()
    .waitFor();
  await frame.getByText('Native name', { exact: true }).first().waitFor();
  await shot('native-page');
  assert.deepEqual(errors, []);
  console.log(
    'Passed header selection, logo upload and restore, resizing, name and tagline, navigation, scope, persistence and native headers.',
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
