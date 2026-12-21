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
const request = (p) => p.getByRole('textbox', { name: 'Request', exact: true });
const shot = (p, name) => p.screenshot({ path: path.join(dir, name + '.png') });
const target = async (p) => heading(p).click({ position: { x: 16, y: 16 } });
try {
  const project = await create('Team review'),
    other = await create('Other');
  assert.ok(project && other);
  const post = (p, data, id = project) =>
    p.request.post(origin + '/api/brief', {
      headers: { origin, 'x-prion-project': id },
      data,
    });
  const threadList = async (p, id) =>
    (await (await post(p, { action: 'threads' }, id)).json()).threads;
  const address = origin + '/?studio=1&project=' + project;
  await Promise.all(
    [a, b].map(async (p) => {
      await p.goto(address);
      await heading(p).waitFor();
      await btn(p, 'Active editors').waitFor();
    }),
  );
  await target(a);
  await request(a).fill('Does this heading need more space?');
  await a.getByRole('status', { name: 'Draft saved' }).waitFor();
  assert.deepEqual(await threadList(b), []);
  await click(a, 'Add annotation');
  await btn(b, 'Open pin 1').waitFor();
  assert.equal(await btn(b, 'Edit note 1').count(), 0);
  assert.equal(await btn(b, 'Delete note 1').count(), 0);
  assert.equal(await btn(b, 'Done').count(), 0);
  await btn(b, 'Connect AI via MCP').waitFor();
  const [thread] = await threadList(b);
  assert.ok(!thread.mine && thread.note.team);
  assert.equal(thread.note.excerpt, '');
  assert.deepEqual(await threadList(b, other), []);
  assert.equal(
    (
      await post(
        b,
        { action: 'reply', thread: thread.id, body: 'Wrong project' },
        other,
      )
    ).status(),
    404,
  );
  await click(b, 'Open pin 1');
  await click(b, 'Reply');
  const reply = (p) => p.getByRole('textbox', { name: 'Team reply' });
  await reply(b).fill('Try a little more on the right.');
  await b.getByRole('status', { name: 'Draft saved' }).waitFor();
  assert.equal((await threadList(a))[0].count, 0);
  await b.reload();
  await reply(b).waitFor();
  assert.equal(await reply(b).inputValue(), 'Try a little more on the right.');
  await click(b, 'Send reply');
  await a
    .getByText('Try a little more on the right.', { exact: true })
    .waitFor();
  const fetchReplies = async () =>
    (await (await post(a, { action: 'replies', thread: thread.id })).json())
      .replies;
  const [message] = await fetchReplies();
  assert.ok(!message.mine);
  assert.equal(
    (
      await post(a, {
        action: 'remove-reply',
        thread: thread.id,
        id: message.id,
      })
    ).status(),
    403,
  );
  await click(a, 'Reply');
  await reply(a).fill('Agreed, thanks!');
  await click(a, 'Send reply');
  await b.getByText('Agreed, thanks!', { exact: true }).waitFor();
  await shot(b, 'thread');
  console.log(
    'Passed live team pins, reply drafts, project isolation, authorship and real-time threaded replies.',
  );
  await click(b, 'Edit');
  await target(b);
  await a.locator('.nb-peer').waitFor();
  await a.locator('.nb-overlap').first().waitFor();
  await click(a, 'Active editors');
  await a
    .locator('.nb-people-list')
    .getByText(/Heading/)
    .waitFor();
  await shot(a, 'presence');
  await click(a, 'Active editors');
  await click(a, 'Connect AI via MCP');
  const settings = a.getByRole('dialog', { name: 'MCP connections' });
  assert.doesNotMatch(
    await settings.innerText(),
    /prompt|editing here|replies|conflict check/i,
  );
  await shot(a, 'connection-settings');
  assert.ok(
    await settings.getByRole('radio', { name: 'Full access' }).isChecked(),
  );
  // Conflict resolutions are scoped to existing private proposals.
  const previous = await a.request.post(origin + '/api/mcp-links', {
    headers: {
      origin,
      'x-prion-project': project,
      'x-prion-layout-protocol': '2',
    },
    data: { name: 'Existing draft', mode: 'template', days: 1 },
  });
  assert.ok(previous.ok());
  const { url } = await previous.json();
  await settings.getByRole('heading', { name: 'MCP connections' }).waitFor();
  const key = new URL(url).searchParams.get('key');
  assert.ok(key);
  let requestId = 0;
  const mcp = async (name, args = {}, credential = key, raw = false) => {
    const res = await fetch(origin + '/mcp?key=' + credential, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: ++requestId,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    });
    const { result } = await res.json();
    if (raw) return result;
    assert.ok(result && !result.isError, result?.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  // Both users can edit this project. Only the connection owner can see or decide its pending changes.
  const links = (user, data) =>
    user.request.fetch(origin + '/api/mcp-links', {
      headers: {
        origin,
        'x-prion-project': other,
        'x-prion-layout-protocol': '2',
      },
      method: data ? 'POST' : 'GET',
      data,
    });
  const direct = await (
    await links(a, { name: 'AI', mode: 'standard', days: 1 })
  ).json();
  const credential = new URL(direct.url).searchParams.get('key');
  const { version } = await mcp('get_site_metadata', {}, credential);
  await mcp(
    'update_site_metadata',
    { ifVersion: version, title: 'Alpha' },
    credential,
  );
  const receipt = await mcp(
    'update_site_metadata',
    { ifVersion: version, title: 'Beta' },
    credential,
    true,
  );
  assert.equal(receipt.isError, true);
  const { status, proposalId } = receipt.structuredContent;
  assert.equal(status, 'pending_review');
  assert.ok(proposalId);
  assert.equal((await (await links(a)).json()).proposals[0].id, proposalId);
  assert.deepEqual((await (await links(b)).json()).proposals, []);
  for (const action of [
    'review-direct',
    'discard-direct',
    'resolve-direct',
    'approve-direct',
  ]) {
    assert.equal((await links(b, { action, id: proposalId })).status(), 404);
  }
  assert.ok((await links(a, { action: 'revoke', id: direct.link.id })).ok());
  assert.ok((await links(a, { action: 'review-direct', id: proposalId })).ok());
  assert.ok(
    (await links(a, { action: 'discard-direct', id: proposalId })).ok(),
  );
  console.log(
    'Passed private MCP queue isolation for two team members and owner review after revocation.',
  );
  const shared = await mcp('get_edit_brief');
  assert.equal(shared.requests.length, 1);
  assert.equal(shared.requests[0].replies.length, 2);
  const observer = await a.request.post(origin + '/api/mcp-links', {
    headers: {
      origin,
      'x-prion-project': project,
      'x-prion-layout-protocol': '2',
    },
    data: { name: 'Observer', mode: 'readonly', days: 1 },
  });
  assert.equal(observer.status(), 201);
  const readKey = new URL((await observer.json()).url).searchParams.get('key');
  assert.ok(readKey);
  const observed = await mcp('get_edit_brief', {}, readKey);
  assert.equal(observed.requests.length, 1);
  assert.deepEqual(observed.requests[0].replies, shared.requests[0].replies);
  assert.equal(observed.review, undefined);
  assert.doesNotMatch(
    await settings.innerText(),
    /prompt|editing here|replies|conflict check/i,
  );
  await click(a, 'Close');
  await a.locator('.nb-overlap').first().waitFor();
  await a.getByText('Waiting for the AI conflict check').waitFor();
  await shot(a, 'team-share');
  const issue = 'Confirm which spacing should take priority on small screens.';
  await mcp('review_team_brief', {
    reviewId: shared.review.id,
    reviewed: [1],
    conflicts: [{ pins: [1], reason: issue }],
  });
  await a.getByText('Resolve before editing').waitFor();
  await a.getByText('View pins and replies').click();
  await a
    .locator('.nb-check-reply')
    .filter({ hasText: 'Try a little more on the right.' })
    .waitFor();
  await a.getByText('View pins and replies').click();
  const direction =
    'Keep the heading visible and limit mobile spacing to 12px.';
  await a.getByLabel('How should the AI resolve these?').fill(direction);
  await shot(a, 'team-issue');
  await click(a, 'Send decision to MCP');
  await a.getByText(/Decision saved/).waitFor();
  const next = await mcp('get_edit_brief');
  assert.equal(next.review.decisions[0].direction, direction);
  await mcp('review_team_brief', {
    reviewId: next.review.id,
    reviewed: [1],
    conflicts: [],
  });
  await a.getByText('Conflict check complete').waitFor();
  assert.equal(await btn(a, 'Stop sharing brief').count(), 0);
  assert.equal((await mcp('get_edit_brief')).review.state, 'ready');
  console.log(
    'Passed automatic team feedback, MCP conflict feedback and owner resolution in Studio.',
  );
  const intro = b
    .frameLocator('iframe[title="Website canvas"]')
    .locator('main p[data-template-key]')
    .filter({ hasText: /protein gel/i })
    .first();
  await intro.click({ modifiers: ['Shift'] });
  await a.locator('.nb-peer').nth(1).waitFor();
  await shot(a, 'multiple');
  await click(b, 'Annotate');
  await a.locator('.nb-peer').first().waitFor({ state: 'hidden' });
  if (await request(b).isVisible()) await click(b, 'Cancel');
  await click(b, 'Add page request');
  await click(b, 'Private');
  await request(b).fill('Personal draft');
  await click(b, 'Add annotation');
  await btn(b, 'Edit note 1').waitFor();
  assert.equal((await threadList(a)).length, 1);
  await click(b, 'Edit note 1');
  await click(b, 'Team');
  await click(b, 'Save changes');
  await a.getByText('Personal draft', { exact: false }).first().waitFor();
  await click(b, 'Edit note 1');
  await click(b, 'Private');
  await click(b, 'Save changes');
  await a
    .getByText('Personal draft', { exact: false })
    .first()
    .waitFor({ state: 'hidden' });
  console.log(
    'Passed exact canvas presence, roster, pre-MCP warning, selection release and visibility changes.',
  );
  await click(a, 'Done');
  await btn(b, 'Open pin 2').waitFor({ state: 'hidden' });
  await b
    .getByRole('button', { name: /Done\s*1/ })
    .first()
    .click();
  await b
    .getByText('Does this heading need more space?', { exact: false })
    .first()
    .waitFor();
  await a
    .getByRole('button', { name: /Done\s*1/ })
    .first()
    .click();
  await click(a, 'Reopen');
  await a
    .getByRole('button', { name: /Open\s*1/ })
    .first()
    .click();
  a.once('dialog', (d) => d.accept());
  await click(a, 'Delete note 1');
  await a.getByText('Pin a request').waitFor();
  assert.equal(
    (await post(b, { action: 'replies', thread: thread.id })).status(),
    404,
  );
  // Two independent identities edit the same heading. Leave Ada's local
  // draft open as Ben saves another property, then collide on the text.
  const collaboration = origin + '/?studio=1&project=' + other;
  await Promise.all(
    [a, b].map(async (p) => {
      await p.goto(collaboration);
      await heading(p).waitFor();
      await click(p, 'Edit');
      await btn(p, 'Insert element').waitFor();
    }),
  );
  // Simulate a slow autosave while Ben commits a competing revision.
  // Hold only Ada's next save, leaving live cursor and draft traffic intact.
  let saveGate;
  const manualSave = (req) =>
    req.url().endsWith('/api/template-design') &&
    req.method() === 'POST' &&
    req.postDataJSON().action === 'save';
  await a.route('**/api/template-design', async (route) => {
    if (manualSave(route.request())) await saveGate?.promise;
    await route.continue();
  });
  const waitForSave = async () =>
    a.locator('.studio-topbar').getByText('Saved', { exact: true }).waitFor();
  const titleKey = await heading(a).getAttribute('data-template-key');
  const designApi = async (p, data) => {
    const response = await p.request.fetch(origin + '/api/template-design', {
      method: data ? 'POST' : 'GET',
      headers: { origin, 'x-prion-project': other },
      data,
    });
    assert(response.ok(), await response.text());
    return response.json();
  };
  const writeRule = async (patch) => {
    const { version, design } = await designApi(b);
    const rule = design.rules.find(
      (r) => r.target === titleKey && r.scope === 'home',
    );
    if (rule) Object.assign(rule, patch);
    else design.rules.push({ target: titleKey, scope: 'home', ...patch });
    const { token } = await designApi(b, {
      action: 'preview',
      version,
      design,
    });
    const saved = await designApi(b, { action: 'apply', version, token });
    saveGate?.resolve();
    saveGate = undefined;
    return saved;
  };
  const typeTitle = async (value, rotated = false) => {
    // The initial heading has a nested span at its center. Use the center
    // only after the plain text replacement and rotation.
    if (rotated) await heading(a).click();
    else await target(a);
    saveGate = Promise.withResolvers();
    const started = a.waitForRequest(manualSave);
    await a.locator('.unified-design textarea').first().fill(value);
    await heading(a).filter({ hasText: value }).waitFor();
    await started;
  };
  await typeTitle("Ada's title");
  await writeRule({ style: { color: '#135791' } });
  await a.waitForFunction(
    () => {
      const el = document
        .querySelector('iframe[title="Website canvas"]')
        ?.contentDocument?.querySelector('main h1[data-template-key]');
      return (
        el &&
        el.textContent.includes("Ada's title") &&
        getComputedStyle(el).color === 'rgb(19, 87, 145)'
      );
    },
    null,
    { timeout: 12000 },
  );
  assert.equal(await btn(a, 'Keep my values').count(), 0);
  await waitForSave();
  const combined = (await designApi(b)).design.rules.find(
    (r) => r.target === titleKey && r.scope === 'home',
  );
  assert.equal(combined.text, "Ada's title");
  assert.equal(combined.style.color, '#135791');
  await typeTitle('Local conflict');
  await writeRule({ text: 'Remote conflict', rotation: 12 });
  await btn(a, 'Keep my values').waitFor();
  await click(a, 'Keep my values');
  await waitForSave();
  const resolved = (await designApi(b)).design.rules.find(
    (r) => r.target === titleKey && r.scope === 'home',
  );
  assert.equal(resolved.text, 'Local conflict');
  assert.equal(resolved.rotation, 12);
  await typeTitle('Local conflict today', true);
  await writeRule({ text: 'Shared conflict' });
  await heading(a).filter({ hasText: 'Shared conflict today' }).waitFor();
  assert.equal(await btn(a, 'Keep my values').count(), 0);
  await waitForSave();
  await typeTitle('Our Shared A today', true);
  await writeRule({ text: 'Shared B today too' });
  await click(a, 'Use their values');
  await heading(a).filter({ hasText: 'Our Shared B today too' }).waitFor();
  await waitForSave();
  const final = (await designApi(b)).design.rules.find(
    (r) => r.target === titleKey && r.scope === 'home',
  );
  assert.equal(final.text, 'Our Shared B today too');
  console.log(
    'Passed separate edits inside one heading and preserving both independent changes when choosing their wording.',
  );
  console.log(
    'Passed live draft rebase on the same heading, real conflict resolution and independent rotation preservation.',
  );
  await writeRule({ text: 'Set 1 with 2 and 3 points' });
  await heading(a).filter({ hasText: 'Set 1 with 2 and 3 points' }).waitFor();
  await typeTitle('New Set 4 with 5 and 6 points', true);
  await writeRule({ text: 'Set 7 with 8 and 9 points now' });
  await click(a, 'Review 3 conflicts');
  const modal = a.getByRole('dialog', { name: 'Resolve conflicts' });
  await modal.waitFor();
  assert.deepEqual(await modal.locator('.mr-pair mark').allTextContents(), [
    '4',
    '7',
  ]);
  assert(await btn(modal, 'Next unresolved').isDisabled());
  await modal.screenshot({ path: path.join(dir, 'side-by-side.png') });
  await click(modal, 'Keep mine');
  await click(modal, 'Next unresolved');
  await click(modal, 'Keep saved');
  await click(modal, 'Next unresolved');
  await click(modal, 'Merge manually');
  await modal.getByLabel('Manual replacement').fill('10');
  await click(modal, 'Previous conflict');
  assert.equal(
    await btn(modal, 'Keep saved').getAttribute('aria-pressed'),
    'true',
  );
  await click(modal, 'Next conflict');
  assert.equal(await modal.getByLabel('Manual replacement').inputValue(), '10');
  assert.equal(
    await modal.locator('.mr-result .mr-excerpt').textContent(),
    'New Set 4 with 8 and 10 points now',
  );
  await modal.screenshot({ path: path.join(dir, 'manual.png') });
  assert.equal(
    (await designApi(b)).design.rules.find(
      (r) => r.target === titleKey && r.scope === 'home',
    ).text,
    'Set 7 with 8 and 9 points now',
  );
  await click(modal, 'Merge into draft');
  await heading(a)
    .filter({ hasText: 'New Set 4 with 8 and 10 points now' })
    .waitFor();
  const titleOf = async () =>
    (await designApi(b)).design.rules.find(
      (r) => r.target === titleKey && r.scope === 'home',
    ).text;
  await waitForSave();
  assert.equal(await titleOf(), 'New Set 4 with 8 and 10 points now');
  console.log(
    'Passed side-by-side review, individual choices, manual replacement, navigation and automatic saving.',
  );
  await b.close();
  await btn(a, 'Active editors').waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
  console.log('Passed resolve, reopen, deletion and disconnect cleanup.');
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
