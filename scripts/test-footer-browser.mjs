import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from './preview-studio.mjs';
const dir = await mkdtemp(path.resolve('work/footer-test-'));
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
const upload = async () => {
  await field('Upload logo').setInputFiles(
    path.resolve('public/templates/swiss/team-mark-black.png'),
  );
  await btn('Restore logo').waitFor();
};
const scope = (name) =>
  p
    .getByRole('group', { name: 'Apply to' })
    .getByRole('button', { name, exact: true });
const toggle = (name) => p.getByRole('switch', { name, exact: true });
const heading = frame.locator('footer .brand-word').first();
const logo = frame.locator('footer .brand-mark img').first();
const showBrand = async () => {
  if (!(await field('Site name').isVisible()))
    await p.getByText('Logo & site name', { exact: true }).click();
};
const color = async (label, value) => {
  await p.getByRole('button', { name: new RegExp('^' + label + ':') }).click();
  const input = p.getByLabel(label + ' hex code');
  await input.fill(value);
  await input.press('Enter');
  await input.press('Escape');
};
try {
  await start('regelerate');
  await btn('Footer').click();
  await field('Show footer').waitFor();
  await heading.scrollIntoViewIfNeeded();
  assert.equal(await field('Link 1 text').inputValue(), 'Back to top ↑');
  await shot('home');
  await logo.click();
  await field('Site name').waitFor();
  assert.equal(await scope('All pages').getAttribute('aria-pressed'), 'true');
  assert.equal(await scope('All except home').count(), 0);
  assert.equal(await field('Site name').inputValue(), 'reGELerate');
  await field('Site name').fill('Our project');
  await field('Tagline').fill('Team wiki');
  await field('Logo size').fill('54');
  await upload();
  await heading.getByText('Team wiki', { exact: true }).waitFor();
  assert.match(await logo.getAttribute('src'), /\/api\/media\//);
  assert.equal(Math.round((await logo.boundingBox()).width), 54);
  await color('Footer background', '#faf1d3');
  await frame.locator('footer[style*="250, 241, 211"]').first().waitFor();
  await shot('logo');
  await save();
  await pick('Judging');
  await heading.getByText('Team wiki', { exact: true }).waitFor();
  await frame.locator('footer a[href="/sponsors"]').first().click();
  await field('Link 2 text').waitFor();
  await p.getByText(/Template saved/).waitFor({ state: 'hidden' });
  await shot('footer');
  await p.setViewportSize({ width: 390, height: 844 });
  await shot('phone');
  await p.setViewportSize({ width: 1320, height: 900 });
  assert.equal(await field('Link 2 text').inputValue(), 'Sponsors');
  await scope('All except home').click();
  await field('Link 2 text').fill('Our partners');
  await choose('Link 2 destination', 'Description');
  await frame
    .locator('footer a[href="/description"]')
    .filter({ hasText: 'Our partners' })
    .waitFor();
  await btn('Edit Link 1').click();
  await choose('Link 1 destination', 'Custom address…');
  await field('Link 1 custom address').fill('https://example.org/');
  await frame.locator('footer a[href="https://example.org/"]').waitFor();
  await save();
  await scope('This page').click();
  await field('Link 2 text').fill('Judging partners');
  await showBrand();
  await field('Site name').fill('Judging footer');
  await heading.filter({ hasText: 'Judging footer' }).waitFor();
  await toggle('Show footer').click();
  await heading.waitFor({ state: 'hidden' });
  assert.ok(await field('Site name').isDisabled());
  await toggle('Show footer').click();
  await heading.waitFor();
  await save();
  await scope('All pages').click();
  await showBrand();
  await field('Tagline').fill('New global tagline');
  await field('Site name').fill('New global name');
  await save();
  await p.reload();
  await heading.getByText('New global tagline', { exact: true }).waitFor();
  await btn('Edit').click();
  await heading.click();
  await field('Site name').waitFor();
  assert.equal(await field('Site name').inputValue(), 'Judging footer');
  assert.equal(await scope('This page').getAttribute('aria-pressed'), 'true');
  assert.equal(await field('Tagline').inputValue(), 'New global tagline');
  await btn('Clear page overrides').click();
  await heading.filter({ hasText: 'New global name' }).waitFor();
  await frame
    .locator('footer a[href="/description"]')
    .filter({ hasText: 'Our partners' })
    .waitFor();
  await save();
  await pick('Home');
  await heading.filter({ hasText: 'New global name' }).waitFor();
  assert.equal(
    await frame.locator('footer a[href="https://example.org/"]').count(),
    0,
  );
  await logo.click();
  await field('Site name').waitFor();
  await btn('Restore logo').click();
  await frame
    .locator('footer img[src*="regelerate-logo.png"]')
    .first()
    .waitFor();
  await save();
  // A page can opt in when the site footer is off, even after a reload.
  await scope('All pages').click();
  await toggle('Show footer').click();
  await heading.waitFor({ state: 'hidden' });
  await save();
  await p.reload();
  await frame.locator('main').first().waitFor();
  await btn('Edit').click();
  await btn('Footer').click();
  assert.equal(
    await toggle('Show footer').getAttribute('aria-checked'),
    'false',
  );
  await scope('This page').click();
  await toggle('Show footer').click();
  await heading.waitFor();
  await save();
  await pick('Description');
  await field('Show footer').waitFor();
  assert.equal(
    await toggle('Show footer').getAttribute('aria-checked'),
    'false',
  );
  await heading.waitFor({ state: 'hidden' });
  await pick('Home');
  await heading.waitFor();
  for (const id of ['swiss', 'notebook-purple', 'notebook-white']) {
    await start(id);
    await logo.click();
    await field('Site name').fill('Example footer');
    await heading.filter({ hasText: 'Example footer' }).waitFor();
    await save();
  }
  await start('luca');
  await btn('Footer').click();
  await field('Team name').waitFor();
  const native = frame
    .locator('[data-layer-id^="luca-footer-brand-"] h2')
    .first();
  await native.scrollIntoViewIfNeeded();
  await shot('native');
  await color('Team text', '#144352');
  await color('Footer background', '#fbfaf9');
  assert.equal(
    await native.evaluate((n) => getComputedStyle(n).color),
    'rgb(20, 67, 82)',
  );
  assert.equal(
    await native.evaluate(
      (n) =>
        getComputedStyle(n.closest('[data-layer-kind="section"]'))
          .backgroundColor,
    ),
    'rgb(251, 250, 249)',
  );
  await field('Team name').fill('Team example');
  await field('Footer text').fill('Example university');
  await field('Contact heading').fill('Contact us');
  await field('Contact details').fill('team@example.org\nBuilding 2');
  await native.filter({ hasText: 'Team example' }).waitFor();
  await frame.getByText('Building 2', { exact: false }).first().waitFor();
  await save();
  await pick('Description');
  await native.filter({ hasText: 'Team example' }).waitFor();
  await native.click();
  await field('Contact details').waitFor();
  assert.equal(
    await field('Contact details').inputValue(),
    'team@example.org\nBuilding 2',
  );
  await scope('This page').click();
  await field('Team name').fill('Description only');
  await save();
  await pick('Home');
  await native.filter({ hasText: 'Team example' }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'Passed footer editing, links, logo, visibility, site scope, page inheritance, clear and persistence across five templates.',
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
