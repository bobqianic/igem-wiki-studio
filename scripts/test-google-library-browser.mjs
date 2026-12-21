import { openProjectDownloads } from './open-project-downloads.mjs';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { extractZip } from '../upload-helper/files.mjs';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from '../scripts/preview-studio.mjs';
await mkdir('work', { recursive: true });
const dir = await mkdtemp(path.resolve('work/google-ui-'));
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
const face = 'Inter';
const nativeFetch = globalThis.fetch;
try {
  await p.goto(origin + '/workspace');
  await btn('Manage fonts').waitFor();
  await shot('workspace', p);
  await btn('Manage fonts').click();
  await btn('Google Fonts', library).click();
  const google = library.getByLabel('Search Google Fonts');
  await google.fill('Inter');
  await btn('Add Inter', library).waitFor({ timeout: 30000 });
  await btn('Serif', library).click();
  assert.equal(await btn('Add Inter', library).count(), 0);
  await btn('All', library).click();
  await google.fill('');
  await p.waitForFunction(
    () =>
      Array.from(document.fonts).some(
        (f) => f.family === 'Preview-Inter' && f.status === 'loaded',
      ),
    null,
    { timeout: 25000 },
  );
  await shot('google', library);
  await google.fill('Inter');
  await btn('Add Inter', library).click();
  await library
    .getByText('Inter is available in all projects.')
    .waitFor({ timeout: 100000 });
  assert.equal(await btn('Add Inter', library).count(), 0);
  await btn('Workspace fonts', library).click();
  await btn('Google', library).click();
  await btn('Pin Inter', library).click();
  await btn('Unpin Inter', library).waitFor();
  await btn('Close font library').click();
  const denied = await p.request.post(origin + '/api/fonts', {
    headers: { origin },
    data: { action: 'google', family: 'https://example.org/invalid.ttf' },
  });
  assert.equal(denied.status(), 400);
  const duplicate = await p.request.post(origin + '/api/fonts', {
    headers: { origin },
    data: { action: 'google', family: face },
  });
  assert.equal(duplicate.status(), 409);
  const extra = await p.request.post(origin + '/api/fonts', {
    headers: { origin },
    data: { action: 'google', family: 'Lobster' },
    timeout: 90000,
  });
  assert.equal(extra.status(), 200, await extra.text());
  const settings = await (await p.request.get(origin + '/api/fonts')).json();
  const savedFace = settings.find((r) => r.label === face),
    other = settings.find((r) => r.label === 'Lobster');
  assert.ok(savedFace.faces.some((f) => f.style === 'italic'));
  console.log(
    'Passed Google Fonts preview, search, category filtering, install, duplicate check and invalid family rejection.',
    savedFace.faces.map((f) => [f.weight, f.style]),
  );
  globalThis.fetch = async (url, options) => {
    if (!String(url).startsWith('http://127.0.0.1:'))
      throw Error('Unexpected external network request during export');
    return nativeFetch(url, options);
  };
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
  const restored = await (await p.request.get(origin + '/api/fonts')).json();
  assert.deepEqual(restored, settings);
  console.log('Passed workspace font persistence across server restart.');
  await p.goto(origin + '/?studio=1&project=' + id);
  await frame.locator('main').first().waitFor();
  await verify();
  console.log('Passed original styling after server restart.');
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
      !css.includes('fonts.gstatic.com') &&
      !css.includes('fonts.googleapis.com'),
  );
  assert.ok(!css.includes(other.id));
  for (const f of savedFace.faces) {
    const data = await readFile(path.join(site, 'assets/media', f.key));
    assert.deepEqual(data, await readFile(path.join(dir, 'media', f.key)));
  }
  const text = await readFile(
    path.join(site, 'assets/fonts', savedFace.id + '-LICENSE.txt'),
    'utf8',
  );
  assert.match(text, /OPEN FONT LICENSE/);
  const preview = await browser.newPage();
  await preview.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://127.0.0.1:3333') return route.abort();
    const file = path.resolve(site, '.' + url.pathname);
    if (!file.startsWith(site + path.sep)) return route.abort();
    await route.fulfill({ path: file }).catch(() => route.abort());
  });
  await preview.goto('http://127.0.0.1:3333/index.html');
  const actual = await preview
    .locator('[data-word-style]')
    .filter({ hasText: 'Our team' })
    .first()
    .evaluate(async (el) => {
      const family = getComputedStyle(el).fontFamily;
      const faces = await document.fonts.load('italic 700 20px ' + family);
      return [family, faces.map((f) => f.status)];
    });
  assert.ok(actual[0].includes(savedFace.id) && actual[1].includes('loaded'));
  console.log(
    'Passed offline export, browser rendering, license and exact font bytes. Unused Google font excluded.',
  );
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
  globalThis.fetch = nativeFetch;
  await browser.close();
  server.close();
  server.closeAllConnections();
}
