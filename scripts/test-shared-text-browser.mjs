import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { generateKeyPair, SignJWT } from 'jose';
import { createAppServer } from '../selfhost-dist/server/app.mjs';
const dir = await mkdtemp(path.resolve('work/team-test-'));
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
const heading = (p) =>
  p
    .frameLocator('iframe[title="Website canvas"]')
    .locator('main h1[data-template-key]')
    .first();
const shot = (p, name) => p.screenshot({ path: path.join(dir, name + '.png') });
const target = async (p) => heading(p).click({ position: { x: 16, y: 16 } });
try {
  const project = await create('Live words');
  const address = origin + '/?studio=1&project=' + project;
  const endpoint = origin + '/api/template-design';
  const headers = { origin, 'x-prion-project': project };
  const saved = async () => (await a.request.get(endpoint, { headers })).json();
  const peers = [a, b];
  const both = (fn) => Promise.all(peers.map(fn));
  const inline = (p) =>
    p
      .frameLocator('iframe[title="Website canvas"]')
      .getByRole('textbox', { name: 'Edit text on canvas' });
  const caret = (p) => p.locator('.live-text-caret');
  const words = (p) => heading(p).textContent();
  const until = async (fn, label) => {
    const end = Date.now() + 14000;
    while (Date.now() < end) {
      if (await fn()) return;
      await a.waitForTimeout(80);
    }
    throw Error('Timeout ' + label + ' ' + JSON.stringify(await both(words)));
  };
  const seen = async (value) =>
    until(
      async () => (await both(words)).every((t) => t === value),
      'both ' + value,
    );
  const persists = async (value) =>
    until(
      async () => (await saved()).design.rules.some((r) => r.text === value),
      'save ' + value,
    );
  const select = async (p, start, end = start) =>
    inline(p).evaluate(
      (root, { start, end }) => {
        const doc = root.ownerDocument;
        const pos = (n) => {
          const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (n <= node.length) return [node, n];
            n -= node.length;
          }
          throw Error('Caret out of bounds');
        };
        root.focus();
        doc.getSelection().setBaseAndExtent(...pos(start), ...pos(end));
      },
      { start, end },
    );
  const type = async (p, value) => p.keyboard.insertText(value);
  const open = async (p) => {
    await heading(p).dblclick({ position: { x: 20, y: 18 } });
    await inline(p).waitFor();
  };
  await both(async (p) => {
    await p.goto(address);
    await heading(p).waitFor();
    await btn(p, 'Active editors').waitFor();
    await click(p, 'Edit');
    await btn(p, 'Insert element').waitFor();
  });
  await target(a);
  await a.locator('.unified-design textarea').first().fill('One two three');
  await persists('One two three');
  await seen('One two three');
  await both(open);
  await both(async (p) => caret(p).waitFor());
  assert.match(await caret(b).innerText(), /Ada/i);
  assert.match(await caret(a).innerText(), /Ben/i);
  await select(a, 0, 3);
  await select(b, 8, 13);
  await both((p) => p.locator('.live-text-highlight').first().waitFor());
  await shot(b, 'selection');
  console.log(
    'Both native selections remain active with named remote carets and highlights.',
  );
  await Promise.all([type(a, 'Blue'), type(b, 'Green')]);
  await seen('Blue two Green');
  await a.keyboard.press('Control+z');
  await seen('One two Green');
  await b.keyboard.press('Control+z');
  await seen('One two three');
  await b.keyboard.press('Control+y');
  await seen('One two Green');
  await a.keyboard.press('Control+Shift+z');
  await seen('Blue two Green');
  console.log(
    'Passed simultaneous replacements and independent undo/redo in both directions.',
  );
  await both((p) => select(p, 5));
  await a.waitForTimeout(610);
  await Promise.all([type(a, 'A'), type(b, 'B')]);
  await until(async () => {
    const [first, second] = await both(words);
    return first === second && /^Blue (AB|BA)two Green$/.test(first);
  }, 'same gap insertions');
  await a.keyboard.press('Control+z');
  await seen('Blue Btwo Green');
  await b.keyboard.press('Control+z');
  await seen('Blue two Green');
  console.log(
    'Same-position insertions converged, and undo kept the other writer’s insertion.',
  );
  await select(b, 5, 8);
  await select(a, 0);
  await type(a, 'Now ');
  await seen('Now Blue two Green');
  assert.equal(
    await inline(b).evaluate((root) =>
      root.ownerDocument.getSelection().toString(),
    ),
    'two',
  );
  await b.keyboard.press('Control+b');
  await until(
    async () =>
      await inline(a).evaluate((el) =>
        [...el.querySelectorAll('span')].some(
          (s) =>
            s.textContent === 'two' && getComputedStyle(s).fontWeight === '700',
        ),
      ),
    'formatting',
  );
  await a.keyboard.press('Control+z');
  await seen('Blue two Green');
  await b.keyboard.press('Control+z');
  await until(
    async () =>
      await inline(a).evaluate((el) => !el.querySelector('[data-word-style]')),
    'format undo',
  );
  console.log(
    'Selection held through remote insertion. Formatting and local undo converged.',
  );
  await a.keyboard.press('Control+Enter');
  await persists('Blue two Green');
  await caret(b).waitFor({ state: 'hidden' });
  await inline(b).waitFor();
  await select(b, 14);
  await type(b, '!');
  await b.keyboard.press('Control+Enter');
  await persists('Blue two Green!');
  await seen('Blue two Green!');
  await both((p) => p.locator('.nb-draft').waitFor({ state: 'hidden' }));
  assert.equal(await btn(b, 'Keep my values').count(), 0);
  console.log(
    'Passed staggered exits while a teammate keeps typing, with no false conflicts.',
  );
  // Once editing ends, the Studio undo stack must still retain Ben's changes.
  await a.locator('.studio-history button[title^=Undo]:visible').click();
  await persists('One two Green!');
  await seen('One two Green!');
  await a.locator('.studio-history button[title^=Redo]:visible').click();
  await persists('Blue two Green!');
  await seen('Blue two Green!');
  console.log(
    'Passed writer-specific design undo and redo after staggered saves.',
  );
  await both((p) => p.reload());
  await seen('Blue two Green!');
  await both(async (p) => {
    await click(p, 'Edit');
    await btn(p, 'Insert element').waitFor();
  });
  await both(open);
  await both((p) => caret(p).waitFor());
  await select(a, 0);
  await type(a, 'Local ');
  await seen('Local Blue two Green!');
  await select(b, 21);
  await type(b, ' remote');
  await seen('Local Blue two Green! remote');
  await a.keyboard.press('Escape');
  await until(
    async () => (await words(b)) === 'Blue two Green! remote',
    'cancel only mine',
  );
  await b.keyboard.press('Control+Enter');
  await persists('Blue two Green! remote');
  await seen('Blue two Green! remote');
  await both(open);
  await both((p) => caret(p).waitFor());
  const source = 'Blue two Green! remote';
  await select(a, 0);
  await type(a, 'mine ');
  await seen('mine ' + source);
  await select(b, source.length + 5);
  await type(b, ' yours');
  await seen('mine ' + source + ' yours');
  await b.keyboard.press('Control+Enter');
  await persists('mine ' + source + ' yours');
  await caret(a).waitFor({ state: 'hidden' });
  await a.keyboard.press('Control+z');
  await until(
    async () => (await words(a)) === source + ' yours',
    'undo after peer saved',
  );
  await a.keyboard.press('Control+Enter');
  await persists(source + ' yours');
  await seen(source + ' yours');
  console.log('Passed undo with the same field already saved by a peer.');
  console.log('Passed reload and independent Escape cancellation.');

  // A late joiner has their own empty history, even if the text they see
  // already includes uncommitted keystrokes. Ctrl+Z must not cross sessions.
  await open(a);
  await select(a, 0);
  await type(a, 'Shared ');
  const active = 'Shared ' + source + ' yours';
  await seen(active);
  await open(b);
  await both((p) => caret(p).waitFor());
  await b.keyboard.press('Control+z');
  await b.waitForTimeout(350);
  await seen(active);
  await select(b, 7, 11);
  await type(b, 'Red');
  await seen(active.replace('Blue', 'Red'));
  await a.keyboard.press('Control+z');
  await seen((source + ' yours').replace('Blue', 'Red'));
  await b.keyboard.press('Control+z');
  await seen(source + ' yours');
  await both((p) => p.keyboard.press('Control+Enter'));
  await both((p) => caret(p).waitFor({ state: 'hidden' }));
  await persists(source + ' yours');
  assert.deepEqual(errors, []);
  console.log('Passed late join, empty undo history and simultaneous exit.');
} catch (e) {
  for (const [p, name] of [
    [a, 'a'],
    [b, 'b'],
  ])
    if (!p.isClosed()) {
      console.log(name, (await p.locator('body').innerText()).slice(0, 500));
      await shot(p, 'error-' + name);
    }
  throw e;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
