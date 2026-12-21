import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  mkdir,
  mkdtemp,
  writeFile,
  readFile,
  copyFile,
  stat,
} from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import {
  templateDefaults,
  newNode,
  emptyDesign,
} from '../selfhost-dist/server/shared.mjs';
import { portableSite, validatePortableBase } from './portable-site.mjs';
import { exportMedia } from './export-media.mjs';

const dir = await mkdtemp(path.resolve('work/portable-site-'));
const base = '/sites/demo/';
console.log('Portable fixture', dir);
const compiler = path.resolve(
  process.argv[2] || 'selfhost-dist/server/portable',
);
assert.throws(() => validatePortableBase('/site/../test/'));
assert.throws(() => validatePortableBase('//example.org/'));
const browser = await chromium.launch({ channel: process.platform==='win32'?'msedge':undefined, headless: true });
let preview;
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(7500);
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 48;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#184b41';
    ctx.fillRect(0, 0, 64, 48);
    return canvas.toDataURL();
  });
  // One second of solid dark green, VP8, 64x48. A real seekable player
  // fixture avoids depending on the host's hardware video encoder.
  const video = Buffer.from(
    'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwH/////////EU2bdKtNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHNTbuMU6uEElTDZ1OsggEa7AEAAAAAAABoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmpyrXsYMPQkBNgI1MYXZmNjIuMTIuMTAxV0GNTGF2ZjYyLjEyLjEwMRZUrmvIrgEAAAAAAAA/14EBc8WIYuywRXFjE+ycgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QJ7yGq4JCwgUC6gTCagQJVsIRVuYEBElTDZ9hzc6BjwIBnyJpFo4dFTkNPREVSRIeNTGF2ZjYyLjEyLjEwMXNzsmPAi2PFiGLssEVxYxPsZ8ihRaOHRU5DT0RFUkSHlExhdmM2Mi4yOC4xMDEgbGlidnB4H0O2dUCy54EAo7WBAACAsAIAnQEqQAAwAABHCIWFiIWEiAICAAaOWq6mviBPAP7+SAL//7kA//uQD/+5AP37gKOWgQCnANEBAAUQrAAYABhYL/QACIwAAKOWgQFNANEBAAUQrAAYABhYL/QACIwAAKOWgQH0ANEBAAUQrAAYABhYL/QACIwAAKOWgQKbANEBAAUQrAAYABhYL/QACIwAAKOWgQNBANEBAAUQrAAYABhYL/QACIwAAA==',
    'base64',
  );
  const audio = Buffer.alloc(16044);
  audio.write('RIFF');
  audio.writeUInt32LE(audio.length - 8, 4);
  audio.write('WAVEfmt ', 8);
  audio.writeUInt32LE(16, 16);
  audio.writeUInt16LE(1, 20);
  audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(8000, 24);
  audio.writeUInt32LE(16000, 28);
  audio.writeUInt16LE(2, 32);
  audio.writeUInt16LE(16, 34);
  audio.write('data', 36);
  audio.writeUInt32LE(audio.length - 44, 40);
  const routes = {
    image: '/api/media/aaaa1111-1111-1111-1111-111111111111.png',
    video: '/api/media/bbbb2222-2222-2222-2222-222222222222.webm',
    audio: '/api/media/cccc3333-3333-3333-3333-333333333333.wav',
  };
  const assets = new Map([
    [routes.image, Buffer.from(image.split(',')[1], 'base64')],
    [routes.video, Buffer.from(video)],
    [routes.audio, audio],
  ]);
  const media =
    '<div><img src="' +
    image +
    '"><img src="' +
    routes.image +
    '"><img src="/templates/notebook-purple/favicon.svg"><video controls muted src="' +
    routes.video +
    '"></video><audio controls src="' +
    routes.audio +
    '"></audio><audio controls src="data:audio/wav;base64,' +
    audio.toString('base64') +
    '"></audio></div>';
  const values = templateDefaults('regelerate');
  values['site:meta-title'] = 'Tide & Atlas <Preview>';
  values['site:meta-description'] = 'Waves "in focus" & coastal notes';
  const layout = JSON.parse(values['layout:home']);
  const add = (node) => {
    layout.nodes.push(node);
    layout.order.push(node.id);
  };
  for (const kind of ['image', 'video', 'audio'])
    add({
      ...newNode('media-' + kind, kind, 'Native ' + kind),
      src: routes[kind],
    });
  add({
    ...newNode('custom-gallery', 'html', 'Gallery'),
    html: media,
    javascript: 'document.body.dataset.ran="ok"',
  });
  values['layout:home'] = JSON.stringify(layout);
  const d = emptyDesign();
  d.components.push({
    id: 'gallery',
    name: 'Gallery',
    blocks: [
      {
        kind: 'widget',
        id: 'player',
        artwork: {
          height: 320,
          markup: media,
          javascript: 'document.body.dataset.ran="ok"',
        },
      },
    ],
  });
  d.placements.push({
    id: 'gallery-at-start',
    component: 'gallery',
    scope: '*',
    slot: 'start',
  });
  values['site:design'] = JSON.stringify(d);
  values['ai:brief'] = 'private-test';
  const scanned = exportMedia({ 'site:design': values['site:design'] }, null);
  for (const [kind, src] of Object.entries(routes))
    assert.equal(scanned.get(src), kind);
  const files = await portableSite({
    values,
    compiler,
    base,
    async localFile(source) {
      if (assets.has(source))
        return { data: assets.get(source), size: assets.get(source).length };
      const file = path.resolve('public' + source);
      return { file, size: (await stat(file)).size };
    },
  });
  const site = path.join(dir, 'public');
  for (const f of files) {
    const dest = path.join(site, f.name);
    await mkdir(path.dirname(dest), { recursive: true });
    if (f.file) await copyFile(f.file, dest);
    else await writeFile(dest, f.data);
  }
  await writeFile(path.join(site, 'empty.js'), '');
  const html = await readFile(path.join(site, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /\/api\/media\/|private-test|data-recording-todo/);
  assert.match(html, /\/sites\/demo\/assets\/media\//);
  assert.match(html, /\/sites\/demo\/templates\//);
  preview = spawn(
    process.execPath,
    ['scripts/preview-static.mjs', '--base', base, '--dir', dir, '--port', '0'],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const [ready] = await once(preview.stdout, 'data');
  const address = String(ready).trim().split(' ').at(-1);
  const origin = new URL(address).origin;
  const empty = await fetch(address + 'empty.js');
  assert.equal(empty.status, 200);
  assert.equal(await empty.text(), '');
  assert.equal(
    (await fetch(address + 'empty.js', { headers: { Range: 'bytes=0-' } }))
      .status,
    416,
  );
  const clip = await fetch(address + routes.video.replace('/api/', 'assets/'), {
    headers: { Range: 'bytes=4-11' },
  });
  assert.equal(clip.status, 206);
  assert.equal((await clip.arrayBuffer()).byteLength, 8);
  console.log(
    'Passed zero-byte preview response, empty range, and seekable file ranges.',
  );
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /Content Security Policy/i.test(msg.text()))
      errors.push(msg.text().slice(0, 120));
  });
  await page.route('**/*', (r) =>
    new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
  );
  const check = async (root, native = false) => {
    const expected = native ? 2 : 3;
    const players = root.locator('video,audio');
    assert.equal(await players.count(), expected);
    const result = await players.evaluateAll(async (nodes) =>
      Promise.all(
        nodes.map(async (media) => {
          media.muted = true;
          await Promise.race([
            media.play(),
            new Promise((_, reject) =>
              setTimeout(() => reject(Error('Playback timeout')), 4500),
            ),
          ]);
          for (let i = 0; i < 20 && media.currentTime < 0.02; i++)
            await new Promise((resolve) => setTimeout(resolve, 100));
          media.pause();
          return {
            ready: media.readyState,
            time: media.currentTime,
            error: media.error?.code,
            ended: media.ended,
            duration: media.duration,
          };
        }),
      ),
    );
    assert.ok(
      result.every((x) => x.ready >= 2 && x.time > 0 && !x.error),
      JSON.stringify(result),
    );
    if (!native) {
      const imgs = await root
        .locator('img')
        .evaluateAll((nodes) => nodes.map((n) => n.naturalWidth));
      assert.ok(imgs.length === 3 && imgs.every(Boolean), JSON.stringify(imgs));
    }
  };
  const frame = async (selector) => {
    const target = page.locator(selector).first();
    await target.scrollIntoViewIfNeeded();
    const scope = target.contentFrame();
    await scope.locator('body[data-ran="ok"]').waitFor();
    await check(scope);
  };
  await page.goto(address);
  assert.equal(await page.title(), values['site:meta-title']);
  assert.equal(await page.locator('meta[name=description]').getAttribute('content'), values['site:meta-description']);
  await frame('iframe[data-ds-art]');
  await frame('iframe.custom-html-frame');
  await check(page, true);
  assert.ok(
    await page
      .locator('img[src*="aaaa1111"]')
      .first()
      .evaluate((n) => n.naturalWidth > 0),
  );
  await page.goto(address + 'attributions/');
  await frame('iframe[data-ds-art]');
  assert.deepEqual(errors, []);
  console.log(
    'Passed nested website paths, native players, standalone HTML and cross-page sandbox widgets with inline, uploaded and template media.',
  );
} finally {
  await browser.close();
  if (preview) preview.kill();
}
