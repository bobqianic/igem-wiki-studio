import { openProjectDownloads } from './open-project-downloads.mjs';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { extractZip } from '../upload-helper/files.mjs';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from '../scripts/preview-studio.mjs';
await mkdir('work', { recursive: true });
const dir = await mkdtemp(path.resolve('work/fonts-ui-'));
console.log('Fixture:', dir);
let server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const p = await browser.newPage({ viewport: { width: 1320, height: 900 } });
p.setDefaultTimeout(11000);
await p.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
const errors = [];
p.on('pageerror', (e) => {
  console.warn(e.message.slice(0, 180));
  errors.push(e.message);
});
const role = (type, name, root = p) =>
  root.getByRole(type, { name, exact: true });
const btn = (name, root = p) => role('button', name, root);
const panel = p.locator('.nb-properties');
const frame = p.frameLocator('iframe[title="Website canvas"]');
const wait = (ms = 300) => p.waitForTimeout(ms);
const shot = async (name, root = panel) => {
  await p.mouse.move(3, 3);
  await wait();
  await root.screenshot({ path: path.join(dir, name + '.png') });
};
const start = async (templateId = 'regelerate') => {
  const { id } = await (
    await p.request.post(origin + '/api/projects', {
      headers: { origin },
      data: { action: 'create', templateId, name: 'Panel test ' + Date.now() },
    })
  ).json();
  assert.ok(id);
  await p.goto(origin + '/?studio=1&project=' + id);
  await frame.locator('main').first().waitFor();
  await btn('Edit').click();
  await btn('Reusable blocks').waitFor();
  return id;
};
const saveDesign = async () => {
  await p.locator('.studio-topbar').getByText('Saved', { exact: true }).waitFor();
  await wait(500);
};
const bar = p.locator('.quick-input');
const input = frame.getByRole('textbox', { name: 'Edit text on canvas' });
const library = p.getByRole('dialog', { name: 'Font library' });
const face = 'Team headline';
const file = path.resolve('public/templates/fonts/caveat-Caveat-wght.ttf');
try {
  await p.goto(origin + '/workspace');
  await btn('Manage fonts').click();
  await library.waitFor();
  await btn('Hide Arial', library).click();
  await btn('Show Arial', library).waitFor();
  await library.locator('input[type=file]').setInputFiles(file);
  await library.getByLabel('Font name').fill('Team script');
  await btn('Add font', library).click();
  await btn('Rename Team script', library).click();
  await library.getByLabel('Font name').fill(face);
  await btn('Save name', library).click();
  await btn('Pin ' + face, library).click();
  await btn('Unpin ' + face, library).waitFor();
  await btn('All', library).click();
  await shot('library', library);
  await btn('Close font library').click();
  const settings = await (await p.request.get(origin + '/api/fonts')).json();
  const savedFace = settings.find((row) => row.label === face);
  assert.ok(savedFace && savedFace.pinned);
  const invalid = await p.request.post(origin + '/api/fonts?name=Invalid', {
    data: Buffer.from('not a font'),
    headers: { origin },
  });
  assert.equal(invalid.status(), 400);
  const duplicate = await p.request.post(origin + '/api/fonts?name=Duplicate', {
    data: await readFile(file),
    headers: { origin },
  });
  assert.equal(duplicate.status(), 409);
  console.log(
    'Passed upload, rename, pinning, bad file and duplicate rejection.',
  );
  const id = await start();
  const target = frame
    .locator('main p[data-template-key]')
    .filter({ hasText: /Our starting point/ })
    .first();
  await target.scrollIntoViewIfNeeded();
  await target.dblclick({ position: { x: 10, y: 7 } });
  await input.fill('Our team');
  await input.press('Control+a');
  await bar.getByLabel('Font family').click();
  const options = p.getByRole('listbox', { name: 'Font family' });
  await role('option', face, options).waitFor();
  assert.equal(await role('option', 'Arial', options).count(), 0);
  await role('option', face, options).click();
  await btn('Done', bar).click();
  const word = frame
    .locator('p[data-template-key] [data-word-style]')
    .filter({ hasText: 'Our team' })
    .first();
  await word.waitFor();
  const verify = async () => {
    await word.waitFor();
    const actual = await word.evaluate(async (el) => {
      const family =
        el.ownerDocument.defaultView.getComputedStyle(el).fontFamily;
      const faces = await el.ownerDocument.fonts.load('20px ' + family);
      return [family, faces.length];
    });
    assert.ok(
      actual[0].includes(savedFace.id) && actual[1] > 0,
      JSON.stringify(actual),
    );
  };
  await verify();
  await saveDesign();
  await p.goto('about:blank');
  const port = server.address().port;
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
  server = await localEditor(port, dir);
  const restored = await (await p.request.get(origin+'/api/fonts')).json();
  assert.deepEqual(restored, settings);
  console.log('Passed workspace font persistence across server restart.');
  await start('swiss');
  await wait(500);
  await frame
    .locator('main p[data-template-key]')
    .filter({ hasText: /\w{4}/ })
    .first()
    .dblclick({ position: { x: 70, y: 9 } });
  await bar.getByLabel('Font family').click();
  await role('option', face, options).waitFor();
  await p.keyboard.press('Escape');
  await btn('Manage fonts', bar).click();
  await btn('Hide ' + face, library).click();
  await btn('Show ' + face, library).waitFor();
  await btn('Show Arial', library).click();
  await btn('Hide Arial', library).waitFor();
  await btn('Close font library').click();
  await bar.getByLabel('Font family').click();
  await role('option', 'Arial', options).waitFor();
  assert.equal(await role('option', face, options).count(), 0);
  await p.goto(origin + '/?studio=1&project=' + id);
  await frame.locator('main').first().waitFor();
  await verify();
  console.log(
    'Passed across two projects, live hide and restore, original styling after hide.',
  );
  await openProjectDownloads(p, origin, id);
  await btn('Portable website').click();
  const download = p.waitForEvent('download', { timeout: 50000 });
  await btn('Download website ZIP').click();
  const bundle = await download;
  await bundle.saveAs(path.join(dir, 'website.zip'));
  assert.deepEqual(errors, []);
  const site = path.join(dir, 'export');
  await extractZip(path.join(dir, 'website.zip'), site);
  const css = await readFile(path.join(site, 'assets/site-fonts.css'), 'utf8');
  assert.ok(
    css.includes(savedFace.id) &&
      !css.includes('/api/media/') &&
      !css.includes('undefined'),
  );
  const idParts = savedFace.id.split('-');
  const data = await readFile(
    path.join(site, 'assets/media', idParts[1] + '.' + idParts[2]),
  );
  assert.deepEqual(data, await readFile(file));
  console.log('Passed portable font embedding and exact file comparison.');
} catch (e) {
  console.log(
    (
      await p
        .locator('body')
        .innerText()
        .catch(() => '')
    ).slice(-380),
  );
  await p.screenshot({ path: path.join(dir, 'failure.png') });
  throw e;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
