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
  const project = await create('Team review'),
    other = await create('Other');
  assert.ok(project && other);

  // On a second project, exercise all selected members as a single drag.
  const groupProject = origin + '/?studio=1&project=' + other;
  const item = (p) =>
    p
      .frameLocator('iframe[title="Website canvas"]')
      .locator('main p[data-template-key]')
      .filter({ hasText: /protein gel/i })
      .first();
  await Promise.all(
    [a, b].map(async (p) => {
      await p.goto(groupProject);
      await heading(p).waitFor();
      await click(p, 'Edit');
      await btn(p, 'Insert element').waitFor();
      await btn(p, 'Active editors').waitFor();
    }),
  );
  await target(a);
  await item(a).click({ modifiers: ['Shift'] });
  await a.locator('.multi-outline').nth(1).waitFor();
  await click(a.getByRole('toolbar', { name: 'Canvas formatting' }), 'Group');
  await a
    .locator('.studio-topbar')
    .getByText('Saved', { exact: true })
    .waitFor();
  const here = await heading(a).boundingBox();
  const original = await Promise.all([
    heading(b).boundingBox(),
    item(b).boundingBox(),
  ]);
  await a.mouse.move(here.x + 19, here.y + 30);
  await a.mouse.down();
  await a.mouse.move(here.x + 48, here.y + 50, { steps: 9 });
  const markers = b
    .frameLocator('iframe[title="Website canvas"]')
    .locator('[data-peer-geometry]');
  await markers.nth(1).waitFor();
  await b.waitForTimeout(210);
  const final = await Promise.all([
    heading(b).boundingBox(),
    item(b).boundingBox(),
  ]);
  const offsets = final.map((r, i) => r.x - original[i].x);
  assert.ok(
    Math.abs(offsets[0]) > 10 && Math.abs(offsets[0] - offsets[1]) < 2,
    JSON.stringify(offsets),
  );
  await shot(b, 'group');
  await a.keyboard.press('Escape');
  await a.mouse.up();
  await markers.first().waitFor({ state: 'hidden' });
  await b.waitForTimeout(120);
  assert.ok(Math.abs((await item(b).boundingBox()).x - original[1].x) < 2);
  console.log('Passed grouped drag and cancellation on the second project.');
  const address = origin + '/?studio=1&project=' + project;
  await Promise.all(
    [a, b].map(async (p) => {
      await p.goto(address);
      await heading(p).waitFor();
      await btn(p, 'Active editors').waitFor();
      await click(p, 'Edit');
      await btn(p, 'Insert element').waitFor();
    }),
  );
  const see = async (p, value, timeout = 7500) =>
    heading(p).filter({ hasText: value }).waitFor({ timeout });
  const saved = async (p = a) =>
    (
      await p.request.get(origin + '/api/template-design', {
        headers: { origin, 'x-prion-project': project },
      })
    ).json();
  const until = async (fn, label, limit = 9500) => {
    const end = Date.now() + limit;
    while (Date.now() < end) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 60));
    }
    throw Error('Timed out waiting for ' + label);
  };
  const text = (p) => p.locator('.unified-design textarea').first();
  const frame = (p) => p.frameLocator('iframe[title="Website canvas"]');
  const inline = (p) =>
    frame(p).getByRole('textbox', { name: 'Edit text on canvas' });
  const cursor = b.locator('.live-pointer');
  const center = async (el) => {
    const box = await el.boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const mouseTo = async (p, el) => {
    const pos = await center(el);
    await p.mouse.move(pos.x, pos.y);
    return pos;
  };
  const savedText = async (value) =>
    until(
      async () =>
        (await saved()).design.rules.some((rule) => rule.text === value),
      'autosave ' + value,
    );
  const r = await heading(a).boundingBox();
  await a.mouse.move(r.x + 22, r.y + 22);
  await cursor.waitFor();
  assert.match(await cursor.innerText(), /ada/i);
  await b.waitForTimeout(160);
  const point = await cursor.boundingBox();
  assert.ok(
    Math.abs(point.x - r.x - 22) < 5 && Math.abs(point.y - r.y - 22) < 5,
    JSON.stringify({ point, r }),
  );
  await shot(b, 'cursor');
  console.log(
    'Named cursor arrived on the other canvas at the selected heading.',
  );
  await click(b, 'Active editors');
  assert.equal(await b.getByText('Share my edits', { exact: true }).count(), 0);
  assert.equal(
    await b.getByText('Show others’ edits', { exact: true }).count(),
    0,
  );
  await b.getByRole('switch', { name: 'Show cursors' }).click();
  await cursor.waitFor({ state: 'hidden' });
  await click(b, 'Active editors');
  await target(a);
  await text(a).fill('Live heading');
  await see(b, 'Live heading');
  await target(b);
  assert.equal(await text(b).inputValue(), 'Live heading');
  assert.equal(await btn(a, 'Review changes').count(), 0);
  await savedText('Live heading');
  await text(b).fill('Live heading by Ben');
  await savedText('Live heading by Ben');
  await see(a, 'Live heading by Ben');
  await until(
    async () => (await text(a).inputValue()) === 'Live heading by Ben',
    'inspector update',
  );
  console.log(
    'Passed autosave, live inspector and second user editing the visible version.',
  );
  await heading(a).dblclick({ position: { x: 16, y: 14 } });
  await inline(a).fill('While Ada is typing');
  await see(b, 'While Ada is typing');
  await until(
    async () => (await text(b).inputValue()) === 'While Ada is typing',
    'inspector while typing',
  );
  await heading(b).dblclick({ position: { x: 16, y: 14 } });
  await inline(b).waitFor();
  assert.equal(await inline(b).innerText(), 'While Ada is typing');
  await inline(b).press('Escape');
  await inline(a).press('Control+Enter');
  await savedText('While Ada is typing');
  await see(b, 'While Ada is typing');
  console.log(
    'Passed double-click on a live uncommitted text edit, cancellation and automatic persistence on finish.',
  );
  await a.locator('.studio-history button[title^=Undo]:visible').click();
  await savedText('Live heading by Ben');
  await a.locator('.studio-history button[title^=Redo]:visible').click();
  await savedText('While Ada is typing');
  await see(b, 'While Ada is typing');
  console.log('Passed undo and redo across autosaves.');
  await target(a);
  const bounds = a.locator('.object-bounds').first();
  await bounds.waitFor();
  const initial = await heading(b).boundingBox();
  const dest = await heading(a).boundingBox();
  const unchanged = (await saved()).version;
  await a.mouse.move(dest.x + 30, dest.y + 22);
  await a.mouse.down();
  await a.mouse.move(dest.x + 72, dest.y + 57, { steps: 9 });
  await until(
    async () => Math.abs((await heading(b).boundingBox()).x - initial.x) > 18,
    'drag before mouseup',
  );
  assert.equal((await saved()).version, unchanged);
  await shot(b, 'moving');
  await a.keyboard.press('Escape');
  await a.mouse.up();
  await until(
    async () => Math.abs((await heading(b).boundingBox()).x - initial.x) < 2,
    'drag cancellation',
  );
  await target(a);
  const handle = await mouseTo(
    a,
    a.locator('.object-bounds [data-edge="e"]').first(),
  );
  await a.mouse.down();
  await a.mouse.move(handle.x - 67, handle.y, { steps: 9 });
  await until(
    async () =>
      Math.abs((await heading(b).boundingBox()).width - initial.width) > 22,
    'resize before mouseup',
  );
  assert.equal((await saved()).version, unchanged);
  await a.keyboard.press('Escape');
  await a.mouse.up();
  await until(
    async () =>
      Math.abs((await heading(b).boundingBox()).width - initial.width) < 2,
    'resize cancellation',
  );
  await target(a);
  const c = await center(bounds);
  const h = await mouseTo(a, btn(a, 'Rotate selection'));
  const d = 0.6;
  await a.mouse.down();
  await a.mouse.move(
    c.x + (h.x - c.x) * Math.cos(d) - (h.y - c.y) * Math.sin(d),
    c.y + (h.x - c.x) * Math.sin(d) + (h.y - c.y) * Math.cos(d),
    { steps: 9 },
  );
  const rotation = async () =>
    heading(b).evaluate((el) => parseFloat(getComputedStyle(el).rotate) || 0);
  await until(
    async () => Math.abs(await rotation()) > 15,
    'rotation before mouseup',
  );
  assert.equal((await saved()).version, unchanged);
  await shot(b, 'rotating');
  await a.mouse.up();
  await until(
    async () => (await saved()).version > unchanged,
    'saved rotation',
  );
  await until(
    async () => (await heading(b).getAttribute('data-peer-geometry')) === null,
    'handoff to saved geometry',
  );
  assert.ok(Math.abs(await rotation()) > 15);
  console.log(
    'Passed move, resize, rotate before release, Escape cleanup and one revision on drop.',
  );
  await click(b, 'Active editors');
  await b.getByRole('switch', { name: 'Show cursors' }).click();
  await click(b, 'Active editors');
  assert.equal((await saved()).version, unchanged + 1);
  // Delay a manual save until a teammate has committed a competing edit.
  const endpoint = origin + '/api/template-design';
  const current = await saved();
  const competing = structuredClone(current.design);
  competing.rules.find((rule) => rule.text === 'While Ada is typing').text =
    'Team wording';
  let committed;
  await a.route(endpoint, async (route) => {
    const req = route.request();
    if (
      req.method() === 'POST' &&
      req.postDataJSON().action === 'save' &&
      !committed
    ) {
      committed = await b.request.post(endpoint, {
        headers: { origin, 'x-prion-project': project },
        data: {
          action: 'save',
          version: current.version,
          design: competing,
        },
      });
    }
    await route.continue();
  });
  const rejected = a.waitForResponse(
    (r) => r.url() === endpoint && r.status() === 409,
  );
  await heading(a).click();
  await text(a).fill('Personal wording');
  await rejected;
  assert.equal(committed.status(), 200);
  await btn(a, 'Keep my values').waitFor();
  await savedText('Team wording');
  await click(a, 'Keep my values');
  await savedText('Personal wording');
  await see(b, 'Personal wording');
  console.log(
    'Passed competing autosaves, stale write rejection and saving the conflict choice.',
  );
  // Simulate an interrupted session. Only the server recovery copy survives.
  const headers = { origin, 'x-prion-project': project };
  const recover = async (value, fromAi = false) => {
    await b.goto(origin + '/workspace');
    const { account, template, drafts } = await (
      await b.request.get(origin + '/api/drafts', { headers })
    ).json();
    const snapshot = await saved();
    const design = structuredClone(snapshot.design);
    design.rules.find((r) => r.text === 'Personal wording').text = value;
    const r = await b.request.post(origin + '/api/drafts', {
      headers,
      data: {
        account,
        template,
        kind: 'design',
        version: drafts.design?.version ?? 0,
        mutation: crypto.randomUUID(),
        value: {
          page: 'home',
          mode: 'design',
          version: snapshot.version,
          design,
          fromAi,
        },
      },
    });
    assert.ok(r.ok(), await r.text());
    await b.evaluate(() => localStorage.clear());
    return snapshot;
  };
  const base = await recover('Restored wording');
  const theme = await a.request.post(endpoint, {
    headers,
    data: {
      action: 'save',
      version: base.version,
      design: {
        ...base.design,
        theme: { ...base.design.theme, accent: '#135791' },
      },
    },
  });
  assert.equal(theme.status(), 200);
  await b.goto(address);
  await see(b, 'Restored wording', 15000);
  await savedText('Restored wording');
  await see(a, 'Restored wording');
  assert.equal((await saved()).design.theme.accent, '#135791');
  assert.equal(await btn(b, 'Save changes').count(), 0);
  // Undo recovery should restore only the recovered edit.
  await b.locator('.studio-history button[title^=Undo]:visible').click();
  await savedText('Personal wording');
  assert.equal((await saved()).design.theme.accent, '#135791');
  await b.locator('.nb-draft').waitFor({ state: 'hidden' });
  console.log(
    'Passed automatic reopening, rebasing, sharing and undo of a server recovery copy.',
  );
  await recover('Private proposal', true);
  await b.goto(address);
  await btn(b, 'Review changes').waitFor();
  await b.waitForTimeout(850);
  await see(a, 'Personal wording');
  await savedText('Personal wording');
  await click(b, 'Discard AI draft');
  await b.locator('.nb-draft').waitFor({ state: 'hidden' });
  console.log('Passed AI proposal isolation after reopening.');
  const previous = await recover('First wording');
  previous.design.rules.find((r) => r.text === 'Personal wording').text =
    'Second wording';
  const rival = await a.request.post(endpoint, {
    headers,
    data: {
      action: 'save',
      version: previous.version,
      design: previous.design,
    },
  });
  assert.equal(rival.status(), 200);
  await b.goto(address);
  await btn(b, 'Use their values').waitFor();
  await b.waitForTimeout(850);
  await savedText('Second wording');
  await see(a, 'Second wording');
  await click(b, 'Use their values');
  await see(b, 'Second wording');
  await b.locator('.nb-draft').waitFor({ state: 'hidden' });
  assert.equal((await saved()).version, previous.version + 1);
  console.log(
    'Passed paused sync on a genuine overlap when reopening an older recovery copy.',
  );
  await a.close();
  await btn(b, 'Active editors').waitFor({ state: 'hidden' });
  await b.reload();
  await see(b, 'Second wording', 15000);
  assert.ok(Math.abs(await rotation()) > 15);
  assert.deepEqual(errors, []);
  console.log(
    'Passed hiding pointers, disconnect cleanup and saved page reload.',
  );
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
