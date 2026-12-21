import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
const dir = await mkdtemp(path.resolve('work/website-files-'));
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const { api, link, project } = studioFixture(origin);
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  headless: true,
});
console.log('Fixture', dir);
try {
  const id = await project('blank');
  const { call } = await link(id, 'standard', undefined, true);
  const doc = await PDFDocument.create();
  doc.addPage().drawText('Website Studio PDF test');
  await doc.attach(randomBytes(1120000), 'example.bin');
  const bytes = await doc.save();
  const res = await fetch(origin + '/api/media?name=portfolio.pdf', {
    method: 'POST',
    headers: {
      origin,
      'X-Prion-Project': id,
      'content-type': 'application/pdf',
    },
    body: bytes,
  });
  assert.equal(res.status, 200);
  const { url } = await res.json();
  const old = (await call('list_media', { kind: 'pdf' })).items.find(
    (x) => x.url === url,
  );
  const renamed = await call('update_media', {
    url,
    name: 'Field notes.pdf',
    folder: 'Press',
    ifVersion: old.version,
  });
  await assert.rejects(
    call('update_media', { url, archived: true, ifVersion: old.version }),
  );
  const archived = await call('update_media', {
    url,
    archived: true,
    ifVersion: renamed.version,
  });
  assert.equal(
    (await call('list_media', { kind: 'pdf', archived: true })).items[0].url,
    url,
  );
  await call('update_media', {
    url,
    archived: false,
    ifVersion: archived.version,
  });
  assert.equal(
    (await api('media-library', null, id)).items.find((x) => x.url === url)
      .folder,
    'Press',
  );
  await call('add_section', {
    kind: 'pdf',
    page: 'home',
    heading: 'Field notes',
    src: url,
  });
  const result = await call('prepare_website_release');
  console.log(
    'Build files',
    result.heavy.map((f) => [f.kind, f.name]),
  );
  assert.equal(result.heavy.filter((f) => f.kind === 'media').length, 1);
  assert(
    result.heavy.some((f) => f.kind === 'runtime' && f.name === 'PDF reader'),
  );
  const tab = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  tab.setDefaultTimeout(20000);
  const errors = [];
  tab.on('pageerror', (e) => errors.push(e.message.slice(0, 120)));
  tab.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.status(), new URL(r.url()).pathname]);
  });
  await tab.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());
  await tab.goto(result.preview);
  await tab.locator('[data-pdf-parts]').scrollIntoViewIfNeeded();
  await tab
    .locator('.pdf-reader-sheet canvas')
    .first()
    .waitFor({ state: 'visible' });
  for (const asset of [
    'standard_fonts/LiberationSans-Regular.ttf',
    'cmaps/Adobe-Japan1-UCS2.bcmap',
  ]) {
    assert.equal(
      (await fetch(result.preview + 'assets/pdfjs/' + asset)).status,
      200,
    );
  }
  assert.deepEqual(errors, []);
  await tab.goto(origin + '/?studio=1&project=' + id + '&design=1');
  await tab.getByRole('button', { name: 'Site settings', exact: true }).click();
  const panel = tab.locator('.wp-panel');
  await panel.getByRole('button', { name: 'Hosting', exact: true }).click();
  await panel.getByRole('button', { name: 'Run checks only' }).click();
  await panel.locator('summary').filter({ hasText: 'Large media' }).click();
  await panel.getByText('Field notes.pdf', { exact: true }).waitFor();
  await panel
    .locator('summary')
    .filter({ hasText: 'Website resources' })
    .click();
  await panel.getByText('PDF reader', { exact: true }).waitFor();
  await panel
    .locator('.wp-details')
    .evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await tab.screenshot({ path: path.join(dir, 'media.png') });
  await panel.getByRole('button', { name: 'Review', exact: true }).click();
  const library = tab.getByRole('dialog', { name: 'Media library' });
  await library.getByLabel('File name', { exact: true }).waitFor();
  assert.equal(
    await library.getByLabel('File name', { exact: true }).inputValue(),
    'Field notes.pdf',
  );
  console.log(
    'PASS real PDF rendering, decoder resources, file and runtime separation, review deep-link, MCP versioning, archive and restore.',
  );
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
