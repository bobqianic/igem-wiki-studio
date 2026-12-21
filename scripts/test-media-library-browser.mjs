import { openLegacyArtboard } from './preview-studio.mjs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import assert from 'node:assert/strict';
import { temporaryWorkspace } from './test-scratch.mjs';
import path from 'node:path';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { generateKeyPair, SignJWT } from 'jose';
import { createAppServer } from '../selfhost-dist/server/app.mjs';
const dir = await temporaryWorkspace('team-test');
console.log('Fixture:', dir);
const keys = await generateKeyPair('RS256');
const environment = {
  CF_ACCESS_TEAM_DOMAIN: 'https://example.cloudflareaccess.com',
  CF_ACCESS_AUD: 'studio-team-test',
  CF_ACCESS_ORIGIN: 'https://editor.example.com',
};
const server = await createAppServer({
  environment,
  dataDir: dir,
  clientDir: path.resolve('selfhost-dist/client'),
  keyOverride: keys.publicKey,
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = 'http://127.0.0.1:' + server.address().port;
const [serve] = server.listeners('request');
server.off('request', serve);
server.on('request', (req, res) => {
  if (req.headers.origin === origin)
    req.headers.origin = environment.CF_ACCESS_ORIGIN;
  return serve.call(server, req, res);
});
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  headless: true,
});
const errors = [];
async function login(name) {
  const token = await new SignJWT({ email: name + '@example.com' })
    .setProtectedHeader({ alg: 'RS256' })
    .setSubject(name)
    .setIssuer(environment.CF_ACCESS_TEAM_DOMAIN)
    .setAudience(environment.CF_ACCESS_AUD)
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(keys.privateKey);
  const page = await browser.newPage({
    viewport: { width: 1320, height: 820 },
    extraHTTPHeaders: { 'cf-access-jwt-assertion': token },
  });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  page.setDefaultTimeout(14000);
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.log('Error', e.message.slice(0, 160));
  });
  page.on('response', (r) => {
    if (r.url().endsWith('/api/live') && r.status() >= 400)
      console.log('live', r.status());
  });
  return page;
}
const a = await login('ada'),
  b = await login('ben');
const create = async (name) =>
  (
    await (
      await a.request.post(origin + '/api/projects', {
        headers: { origin },
        data: { action: 'create', name, templateId: 'regelerate' },
      })
    ).json()
  ).id;
const btn = (p, name) => p.getByRole('button', { name, exact: true });
const click = (p, name) => btn(p, name).click();
try {
  const project = await create('Media lab'),
    other = await create('Other project');
  const url = origin + '/?studio=1&project=' + project;
  const get = async (p, id) => {
    const r = await p.request.get(origin + '/api/media-library', {
      headers: { 'X-Prion-Project': id },
    });
    assert.equal(r.status(), 200);
    return (await r.json()).items;
  };
  await a.goto(url);
  await btn(a, 'Edit').click();
  const launcher = a
    .locator('.studio-insert-launcher .library-open:visible')
    .first();
  await launcher.click();
  const d = a.locator('dialog.studio-library');
  const field = (name) => d.getByLabel(name, { exact: true });
  const action = (name) => d.getByRole('button', { name, exact: true });
  await d.waitFor();
  await action('Upload').waitFor();
  const pdf = await PDFDocument.create();
  const titleFont = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (let i = 1; i <= 2; i++) {
    const page = pdf.addPage([480, 620]);
    const ink = rgb(0.12, 0.27, 0.29),
      mint = rgb(0.84, 0.94, 0.9);
    page.drawRectangle({ x: 0, y: 480, width: 480, height: 140, color: ink });
    page.drawText('Research notes', {
      x: 36,
      y: 548,
      size: 32,
      font: titleFont,
      color: rgb(1, 1, 1),
    });
    page.drawText('PROJECT REPORT    /    0' + i, {
      x: 36,
      y: 513,
      size: 15,
      color: mint,
    });
    page.drawText(i === 1 ? 'Project overview' : 'Appendix', {
      x: 36,
      y: 420,
      size: 24,
      color: ink,
      font: titleFont,
    });
    for (let j = 0; j < 5; j++)
      page.drawRectangle({
        x: 36,
        y: 380 - j * 20,
        width: j === 4 ? 210 : 397,
        height: 6,
        color: mint,
      });
    for (let j = 0; j < 6; j++)
      page.drawRectangle({
        x: 36 + j * 68,
        y: 80,
        width: 52,
        height: [75, 132, 90, 162, 109, 185][j],
        color: j === 5 ? ink : mint,
      });
  }
  const doc = Buffer.from(await pdf.save());
  const downloads = [];
  a.on('request', (r) => {
    if (r.method() === 'GET' && /\/api\/media\/[^?]+\.pdf/.test(r.url()))
      downloads.push(r.url());
  });
  // Self-contained 320 x 180 VP8 test clip. No browser recording or codec tools needed.
  const clip = Buffer.from(
    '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',
    'base64',
  );
  const png = Buffer.from(
    await a.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 176;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#e2f2eb';
      ctx.fillRect(0, 0, 256, 176);
      for (let i = 0; i < 7; i++) {
        ctx.beginPath();
        ctx.arc(40 + i * 29, 88 + Math.sin(i) * 24, 17, 0, Math.PI * 2);
        ctx.fillStyle = i % 2 === 0 ? '#21605e' : '#e6b54b';
        ctx.fill();
      }
      return c.toDataURL().split(',')[1];
    }),
    'base64',
  );
  // A short silent mono PCM wave and a self-contained triangle GLB.
  const wav = Buffer.alloc(8044, 128);
  wav.write('RIFF');
  wav.writeUInt32LE(8036, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(8000, 40);
  const geometry = Buffer.from(
    new Float32Array([-1, 0, 0, 1, 0, 0, 0, 1, 0]).buffer,
  );
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: 'VEC3',
        min: [-1, 0, 0],
        max: [1, 1, 0],
      },
    ],
  });
  const info = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4, ' '));
  const model = Buffer.alloc(28 + info.length + geometry.length);
  model.write('glTF');
  model.writeUInt32LE(2, 4);
  model.writeUInt32LE(model.length, 8);
  model.writeUInt32LE(info.length, 12);
  model.write('JSON', 16);
  info.copy(model, 20);
  model.writeUInt32LE(geometry.length, 20 + info.length);
  model.write('BIN', 24 + info.length);
  geometry.copy(model, 28 + info.length);
  await field('Choose library files').setInputFiles([
    { name: 'Appendix.pdf', mimeType: 'application/pdf', buffer: doc },
    { name: 'Project report.pdf', mimeType: 'application/pdf', buffer: doc },
    {
      name: 'Movie.webm',
      mimeType: 'video/webm',
      buffer: clip,
    },
    {
      name: 'Interview.wav',
      mimeType: 'audio/wav',
      buffer: wav,
    },
    { name: 'Object.glb', mimeType: 'model/gltf-binary', buffer: model },
    { name: 'Protein A.png', mimeType: 'image/png', buffer: png },
    { name: 'Protein B.png', mimeType: 'image/png', buffer: png },
  ]);
  await d.getByText('Protein B.png', { exact: true }).first().waitFor();
  await field('File name').fill('Protein overview');
  await field('Alt text').fill('A shared diagram');
  await field('Folder').fill('Figures');
  await action('Save details').click();
  await d.getByText('Protein overview', { exact: true }).waitFor();
  const thumbs = d.locator('.ml-thumb .ml-cover img');
  await thumbs.nth(2).waitFor();
  assert.equal(await d.locator('.ml-thumb[data-kind=pdf] img').count(), 2);
  assert.equal(
    await d
      .locator('.ml-thumb[data-kind=video] img')
      .evaluate((el) => el.naturalWidth),
    320,
  );
  assert.equal(await d.locator('.ml-thumb video').count(), 0);
  assert.equal(new Set(downloads).size, 2);
  console.log(
    'Both PDF covers and a real video frame appeared with no click or playback.',
  );
  await a.screenshot({ path: path.join(dir, 'library.png') });
  const items = await get(b, project);
  const img = items.find((x) => x.name === 'Protein overview');
  assert(img && img.folder === 'Figures' && img.alt === 'A shared diagram');
  assert(!(await get(b, other)).some((x) => x.url === img.url));
  const headers = { 'X-Prion-Project': project, origin };
  const stale = await b.request.post(origin + '/api/media-library', {
    headers,
    data: { ...img, version: img.version - 1 },
  });
  assert.equal(stale.status(), 409);
  await d.locator('.ml-actions button').last().click();
  await d
    .getByText('Protein overview', { exact: true })
    .waitFor({ state: 'hidden' });
  await field('Library view').selectOption('Archived files');
  await d.getByText('Protein overview', { exact: true }).click();
  await action('Restore').click();
  await d
    .getByText('Protein overview', { exact: true })
    .waitFor({ state: 'hidden' });
  await field('Library view').selectOption('Uploaded files');
  for (const [label, kind, accept, count] of [
    ['Images', 'image', '.png,.jpg,.jpeg,.webp,.gif', 2],
    ['Videos', 'video', '.mp4,.webm', 1],
    ['Audio', 'audio', '.mp3,.wav,.ogg', 1],
    ['3D models', 'model', '.glb', 1],
    ['PDFs', 'pdf', '.pdf', 2],
  ]) {
    await action(label).click();
    assert.equal(await action(label).getAttribute('aria-pressed'), 'true');
    assert.equal(
      await field('Choose library files').getAttribute('accept'),
      accept,
    );
    assert.deepEqual(
      await d
        .locator('.ml-thumb')
        .evaluateAll((els) => els.map((el) => el.dataset.kind)),
      Array(count).fill(kind),
    );
  }
  const priorRequests = downloads.length;
  await d.getByText('Project report.pdf', { exact: true }).click();
  const report = items.find((x) => x.name === 'Project report.pdf');
  await d.locator('.ml-document img').waitFor();
  assert(
    await d
      .locator('.ml-document img')
      .evaluate((el) => el.naturalHeight > 120),
  );
  assert(
    downloads.length === priorRequests &&
      downloads.some((url) => url.endsWith(report.url)),
  );
  await a.screenshot({ path: path.join(dir, 'pdf.png') });
  await action('Preview PDF').click();
  const reader = d.locator('.ml-reader');
  await reader.locator('.pdf-reader-sheet[data-page="1"] canvas').waitFor();
  await reader.getByRole('button', { name: 'Next page' }).click();
  await reader.locator('.pdf-reader-sheet[data-page="2"] canvas').waitFor();
  assert.equal(await reader.locator('[data-reader-page]').inputValue(), '2');
  await a.screenshot({ path: path.join(dir, 'reader.png') });
  await a.keyboard.press('Escape');
  await action('Preview PDF').waitFor();
  await action('Preview PDF').click();
  await action('Back to files').click();
  await action('PDFs').waitFor();
  await field('Library view').selectOption('Active files');
  await action('Images').click();
  await field('Filter by folder').selectOption('Figures');
  assert.equal(await d.locator('.ml-grid button').count(), 1);
  await field('Filter by folder').selectOption('');
  console.log(
    'Passed five media categories, type-specific upload dialogs, folder filter, lazy PDF cover, page navigation and preview dismissal.',
  );
  await action('All').click();
  await field('Search media').fill('A shared diagram');
  await d.getByText('Protein overview', { exact: true }).click();
  await action('Insert on page').click();
  await d.waitFor({ state: 'hidden' });
  const frame = a.frameLocator('iframe[title="Website canvas"]');
  await frame
    .locator('img[src*="' + img.url.split('/').at(-1) + '"]')
    .first()
    .waitFor({ state: 'attached' });
  console.log(
    'Passed batch upload, metadata, cross-user sharing, project isolation, stale edit, archive/restore, search, and canvas insertion.',
  );
  await a.waitForTimeout(1300);
  await click(a, 'Insert element');
  await a
    .locator('.studio-insert-grid button')
    .filter({ hasText: 'Custom HTML' })
    .click();
  const html = a.locator('#studio-html-source');
  await html.waitFor();
  await html.fill('<main></main>');
  await html.evaluate((e) => {
    e.focus();
    e.setSelectionRange(6, 6);
  });
  await a.locator('.studio-html-editor .library-open').click();
  await d.getByText('Protein overview', { exact: true }).click();
  await action('Insert in HTML').click();
  const markup = await html.inputValue();
  assert(
    markup.startsWith('<main>\n<img') &&
      markup.includes(img.url) &&
      markup.includes('A shared diagram') &&
      markup.endsWith('</main>'),
  );
  console.log(
    'Passed inserting reusable alt text and permanent URL at the HTML caret.',
  );
  await a.waitForTimeout(1600);
  const budget = await a.request.get(origin + '/api/export/pages-size', {
    headers,
  });
  assert.equal(budget.status(), 200, await budget.text());
  const payload = await budget.json();
  assert.equal(payload.limit, 5242880);
  assert(payload.bytes > 0);
  console.log('Size estimate', payload.bytes);
  const download = await a.request.post(origin + '/api/export/website', {
    headers,
    data: { base: '/' },
  });
  assert.equal(download.status(), 200);
  const dest = path.join(dir, 'portable.zip');
  const { writeFile, readFile } = await import('node:fs/promises');
  const { extractZip } = await import('../upload-helper/files.mjs');
  await writeFile(dest, await download.body());
  await extractZip(dest, path.join(dir, 'website'));
  const index = await readFile(path.join(dir, 'website/index.html'), 'utf8');
  assert(!index.includes(img.url));
  assert(index.includes('assets/media/' + img.url.split('/').at(-1)));
  assert(
    (
      await readFile(
        path.join(dir, 'website/assets/media', img.url.split('/').at(-1)),
      )
    ).equals(png),
  );
  await a.goto(url);
  await btn(a, 'Edit').click();
  const canvas = a.locator('iframe[title="Website canvas"]');
  const heading = frame.locator('main h1[data-template-key]').first();
  await heading.waitFor();
  const parent = await heading
    .locator('xpath=ancestor::*[@data-layer-id][1]')
    .getAttribute('data-layer-id');
  const bounds = await canvas.boundingBox();
  const x = Math.round(bounds.x + bounds.width * 0.65),
    y = Math.round(bounds.y + bounds.height * 0.46);
  const outline = a.locator('.studio-insert-parent');
  const ghost = a.locator('.studio-insert-box');
  const node = frame.locator('[data-positioned][data-layer-kind="image"]');
  let uploads = 0;
  a.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/api/media?')) uploads++;
  });
  await launcher.click();
  await action('Images').click();
  await field('Search media').fill('A shared diagram');
  const card = d
    .locator('.ml-grid button')
    .filter({ hasText: 'Protein overview' });
  const drag = async (px, py) => {
    await card.hover();
    await a.mouse.down();
    await a.mouse.move(px, py, { steps: 15 });
    await a.waitForTimeout(150);
  };
  await drag(x, y);
  await outline.waitFor({ timeout: 3000 });
  await a.keyboard.press('Escape');
  await a.mouse.up();
  await d.waitFor();
  assert.equal(await field('Search media').inputValue(), 'A shared diagram');
  assert.equal(await node.count(), 0);
  await drag(bounds.x + bounds.width + 35, y);
  await a.mouse.up();
  await d.waitFor();
  assert.equal(await node.count(), 0);
  await drag(x, y);
  await ghost.waitFor();
  const box = await ghost.boundingBox();
  await a.screenshot({ path: path.join(dir, 'drag.png') });
  await a.mouse.up();
  await d.waitFor({ state: 'hidden' });
  await node.waitFor();
  const rect = await node.boundingBox();
  for (const prop of ['x', 'y', 'width', 'height'])
    assert(
      Math.abs(box[prop] - rect[prop]) < 4,
      prop + ' ' + box[prop] + ' vs ' + rect[prop],
    );
  assert.equal(
    await node.evaluate((el) => el.parentElement.dataset.layerId),
    parent,
  );
  assert(
    (await node.locator('img').first().getAttribute('src')).includes(
      img.url.split('/').at(-1),
    ),
  );
  assert.equal(uploads, 0);
  console.log(
    'Verified library drag over iframe, Escape, invalid target, parent, geometry and reuse without upload.',
  );
  await a.waitForTimeout(1400);
  await a.reload();
  await node.waitFor();
  assert.equal(await node.count(), 1);
  if (!(await launcher.isVisible())) await btn(a, 'Edit').click();
  await openLegacyArtboard(a);
  const section = a
    .locator('.studio-artboard [data-layer-id="' + parent + '"]')
    .first();
  await section.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await a.waitForTimeout(500);
  const area = await a.locator('.studio-stage').boundingBox();
  const sectionBox = await section.boundingBox();
  await launcher.click();
  await action('PDFs').click();
  const pdfCard = d
    .locator('.ml-grid button')
    .filter({ hasText: 'Project report.pdf' });
  await pdfCard.locator('img').waitFor();
  await pdfCard.hover();
  await a.mouse.down();
  await a.mouse.move(
    sectionBox.x + sectionBox.width * 0.24,
    Math.min(area.y + area.height - 80, sectionBox.y + sectionBox.height * 0.6),
    { steps: 14 },
  );
  await ghost.waitFor();
  const zoomHint = await ghost.boundingBox();
  await a.mouse.up();
  const docLayer = a
    .locator('.studio-artboard [data-positioned][data-layer-kind="pdf"]')
    .first();
  await docLayer.waitFor();
  // Account for the selection tools mounting after the first layout pass.
  await a.waitForTimeout(650);
  const zoomResult = await docLayer.boundingBox();
  for (const prop of ['x', 'y', 'width', 'height'])
    assert(
      Math.abs(zoomResult[prop] - zoomHint[prop]) < 4,
      'Zoomed PDF ' +
        prop +
        ' drifted: ' +
        zoomHint[prop] +
        ' vs ' +
        zoomResult[prop],
    );
  assert.equal(uploads, 0);
  console.log('Verified PDF preview placement on the zoomed artboard.');
  assert.deepEqual(errors, []);
  console.log(
    'Passed portable ZIP extraction, local URLs and byte-identical image.',
  );
} catch (e) {
  await a.screenshot({ path: path.join(dir, 'error.png') });
  console.log((await a.locator('body').innerText()).slice(-480));
  throw e;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
