import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { temporaryWorkspace } from './test-scratch.mjs';
import path from 'node:path';
import { localEditor } from './preview-studio.mjs';
const dir = await temporaryWorkspace('draft-test');
console.log('Fixture:', dir);
let server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
let browser, p, frame;
const errors = [];
let profile = 'profile';
async function launch() {
  browser = await chromium.launchPersistentContext(path.join(dir, profile), {
    channel: process.platform === 'win32' ? 'msedge' : undefined,
    headless: true,
    viewport: { width: 1320, height: 820 },
  });
  p = browser.pages()[0] || (await browser.newPage());
  p.setDefaultTimeout(12000);
  p.on('pageerror', (e) => {
    errors.push(e.message);
    console.log('Error', e.message.slice(0, 180));
  });
  await p.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());
  frame = p.frameLocator('iframe[title="Website canvas"]');
}
async function create(name) {
  const response = await p.request.post(origin + '/api/projects', {
    headers: { origin },
    data: { action: 'create', templateId: 'regelerate', name },
  });
  const { id } = await response.json();
  assert.ok(id);
  return id;
}
const address = (id) => origin + '/?studio=1&project=' + id;
const read = async (id) =>
  (
    await p.request.get(origin + '/api/template-design', {
      headers: { 'x-prion-project': id },
    })
  ).json();
const notes = async (id) =>
  (
    await p.request.get(origin + '/api/brief', {
      headers: { 'x-prion-project': id },
    })
  ).json();
const head = () => frame.locator('main h1[data-template-key]').first();
const btn = (name, root = p) => root.getByRole('button', { name, exact: true });
const field = () => p.getByRole('textbox', { name: 'Request', exact: true });
const status = () => p.getByRole('status', { name: 'Draft saved' });
const shot = (name) => p.screenshot({ path: path.join(dir, name + '.png') });
const ready = async (id) => {
  await p.goto(address(id));
  await head().waitFor();
  await p.waitForTimeout(350);
};
const waitForTitle = async (text) => head().filter({ hasText: text }).waitFor();
const restart = async (id) => {
  await browser.close();
  await launch();
  await ready(id);
};
// Interrupt design saves while the independent recovery service stays online.
const interruptSaves = async (page = p) => {
  await page.route('**/api/template-design', (route) => {
    const req = route.request();
    if (req.method() === 'POST' && req.postDataJSON().action === 'save')
      return route.abort();
    return route.continue();
  });
};
const until = async (done, label) => {
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    if (await done()) return;
    await p.waitForTimeout(100);
  }
  throw Error('Timed out waiting for ' + label);
};
const backups = async (id) =>
  (
    await (
      await p.request.get(origin + '/api/drafts', {
        headers: { 'x-prion-project': id },
      })
    ).json()
  ).drafts;
const savedTitle = async (id, text) => {
  await until(
    async () => (await read(id)).design.rules.some((r) => r.text === text),
    'automatic save of ' + text,
  );
  await until(
    async () => !(await backups(id)).design?.value,
    'recovery cleanup',
  );
};
const editTitle = async (id, text) => {
  await interruptSaves();
  await head().click({ position: { x: 15, y: 11 } });
  await p.locator('.unified-design textarea').first().fill(text);
  await waitForTitle(text);
  await until(
    async () =>
      JSON.stringify((await backups(id)).design?.value ?? null).includes(text),
    'recovery of ' + text,
  );
};
try {
  await launch();
  const id = await create('Recovery'),
    other = await create('Separate');
  await ready(id);
  const base = await read(id);
  await btn('Edit').click();
  await btn('Insert element').waitFor();
  await editTitle(id, 'Interrupted heading');
  await shot('saved');
  await btn('Annotate').click();
  await field().fill('Unfinished request text');
  await waitForTitle('Interrupted heading');
  await shot('annotate');
  await btn('Edit').click();
  assert.equal(await btn('Save changes').count(), 0);
  await btn('Annotate').click();
  assert.equal(await field().inputValue(), 'Unfinished request text');
  assert.equal((await notes(id)).notes.length, 0);
  assert.deepEqual(await read(id), base);
  console.log(
    'Passed mode switching without applying design or posting requests.',
  );
  await until(
    async () => !!(await backups(id)).request?.value,
    'annotation backup',
  );
  profile = 'second-device';
  await browser.close();
  const port = server.address().port;
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
  server = await localEditor(port, dir);
  await launch();
  await ready(other);
  assert.equal(await status().count(), 0);
  assert.ok(!(await head().innerText()).includes('Interrupted heading'));
  await ready(id);
  await waitForTitle('Interrupted heading');
  await savedTitle(id, 'Interrupted heading');
  assert.equal(await field().inputValue(), 'Unfinished request text');
  await p.evaluate(() => localStorage.clear());
  await ready(id);
  await waitForTitle('Interrupted heading');
  assert.equal(await field().inputValue(), 'Unfinished request text');
  console.log(
    'Passed server restart, recovery on another device and clearing all local storage.',
  );
  await btn('Add annotation').click();
  await btn('Open pin 1').waitFor();
  await btn('Edit').click();
  assert.equal(await btn('Save changes').count(), 0);
  assert.equal((await read(id)).version, base.version + 1);
  console.log(
    'Passed real browser restart, account project scoping and draft annotation.',
  );
  await restart(id);
  await waitForTitle('Interrupted heading');
  await p.locator('.nb-draft').waitFor({ state: 'hidden' });
  assert.equal((await read(id)).version, base.version + 1);
  profile = 'profile';
  await restart(id);
  assert.equal(await field().count(), 0);
  assert.equal(await btn('Save changes').count(), 0);
  console.log(
    'Passed stale browser after applying and finishing notes elsewhere.',
  );
  await waitForTitle('Interrupted heading');
  assert.equal(await status().count(), 0);
  // A stale profile can still carry the request that was completed on the
  // other device. Explicitly resolve it before starting the next edit.
  if (await btn('Load server draft').isVisible()) {
    p.once('dialog', dialog => dialog.accept());
    await Promise.all([p.waitForEvent('load'),btn('Load server draft').click()]);
    await waitForTitle('Interrupted heading');
    await btn('Load server draft').waitFor({state:'hidden'});
  }
  await btn('Edit').click();
  await btn('Insert element').waitFor();
  await head().dblclick({ position: { x: 15, y: 11 } });
  const inline = frame.getByRole('textbox', { name: 'Edit text on canvas' });
  await inline.fill('Still typing');
  await restart(id);
  await waitForTitle('Still typing');
  await savedTitle(id, 'Still typing');
  await p.locator('.studio-history button[title^=Undo]:visible').click();
  await savedTitle(id, 'Interrupted heading');
  await waitForTitle('Interrupted heading');
  await ready(id);
  await waitForTitle('Interrupted heading');
  assert.equal(await status().count(), 0);
  console.log(
    'Passed autosave, recovery, inline typing, undo and clean reopening.',
  );
  await btn('Edit').click();
  await p.route('**/api/content', (route) =>
    route.request().method() === 'GET' ? route.continue() : route.abort(),
  );
  await btn('Insert element').click();
  await btn('Shape', p.locator('.studio-insert-popover')).click();
  const shape = () => frame.locator('[data-layer-kind="shape"]').first();
  await shape().waitFor();
  await status().waitFor();
  await btn('Annotate').click();
  await p.locator('.nb-studio[data-tool="brief"]').waitFor();
  await shape().waitFor();
  await restart(id);
  await shape().waitFor();
  await p.locator('.nb-draft').waitFor({ state: 'hidden' });
  await ready(id);
  await shape().waitFor();
  assert.deepEqual(errors, []);
  console.log('Passed interrupted layout save, restart and server retry.');
  await btn('Edit').click();
  await btn('Pages').click();
  await p.getByRole('button', { name: /Loading animation/ }).click();
  await p.getByRole('switch', { name: 'Enable loading animation' }).click();
  const message = () => p.getByLabel('Welcome message', { exact: true });
  await message().fill('Local loading screen');
  await status().waitFor();
  await btn('Annotate').click();
  await p.locator('.nb-studio[data-tool="brief"]').waitFor();
  await btn('Edit').click();
  assert.equal(await message().inputValue(), 'Local loading screen');
  await restart(id);
  assert.equal(await message().inputValue(), 'Local loading screen');
  await btn('Cancel').click();
  await p.locator('.nb-draft').waitFor({ state: 'hidden' });
  console.log('Passed loading animation settings recovery and cancellation.');
  await ready(id);
  await btn('Edit').click();
  await p.locator('.nb-pages').click();
  await p
    .getByRole('listbox', { name: 'Pages' })
    .getByRole('option', { name: 'Judging', exact: true })
    .click();
  await head().filter({ hasText: 'Judging' }).waitFor();
  await editTitle(id, 'Page restored after reopening');
  await restart(id);
  await waitForTitle('Page restored after reopening');
  assert.ok(new URL(p.url()).pathname.includes('attributions'));
  await savedTitle(id, 'Page restored after reopening');
  console.log('Passed resume of non-home page.');
  // Two tabs opening the same revision may diverge. Never replace another
  // tab's recovery record, even when it is safe to save to the server.
  await ready(other);
  await btn('Edit').click();
  const second = await browser.newPage();
  second.setDefaultTimeout(12000);
  await second.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());
  await second.goto(address(other));
  await btn('Edit', second).click();
  await btn('Insert element', second).waitFor();
  await interruptSaves(second);
  await editTitle(other, 'Saved on the first tab');
  await second
    .frameLocator('iframe[title="Website canvas"]')
    .locator('main h1[data-template-key]')
    .first()
    .click({ position: { x: 15, y: 11 } });
  await second
    .locator('.unified-design textarea')
    .first()
    .fill('Second window edit');
  await second.getByRole('status', { name: 'Draft not saved' }).waitFor();
  await second.getByText(/Another tab changed this draft/).waitFor();
  await second.close();
  await ready(other);
  await waitForTitle('Saved on the first tab');
  const postDesign = async (data) => {
    const response = await p.request.post(origin + '/api/template-design', {
      headers: { origin, 'x-prion-project': other },
      data,
    });
    assert.ok(response.ok(), await response.text());
    return response.json();
  };
  const { version, design } = await read(other);
  const { token } = await postDesign({
    action: 'preview',
    version,
    design: { ...design, theme: { accent: '#663399' } },
  });
  await postDesign({ action: 'apply', version, token });
  await restart(other);
  await waitForTitle('Saved on the first tab');
  await savedTitle(other, 'Saved on the first tab');
  assert.equal(await btn('Reload latest').count(), 0);
  assert.equal((await read(other)).design.theme.accent, '#663399');
  await p.locator('.nb-draft').waitFor({ state: 'hidden' });
  await p.reload();
  await head().waitFor();
  await waitForTitle('Saved on the first tab');
  console.log(
    'Passed competing tabs and automatic merge of a recovered draft with a newer theme.',
  );
  // Work offline between visits, then resolve a simultaneous edit from another device.
  const cloud = async () =>
    (
      await p.request.get(origin + '/api/drafts', {
        headers: { 'x-prion-project': other },
      })
    ).json();
  await ready(other);
  await btn('Edit').click();
  await interruptSaves();
  await p.route('**/api/drafts', (route) => route.abort());
  await head().click({ position: { x: 15, y: 11 } });
  await p.locator('.unified-design textarea').first().fill('Offline edit');
  await p.getByRole('status', { name: 'Saved locally' }).waitFor();
  await p.unroute('**/api/drafts');
  await p.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(
    async () =>
      JSON.stringify((await cloud()).drafts.design?.value ?? null).includes(
        'Offline edit',
      ),
    'reconnected backup',
  );
  const remote = await cloud();
  assert.match(JSON.stringify(remote.drafts.design.value), /Offline edit/);
  const reply = await p.request.post(origin + '/api/drafts', {
    headers: { origin, 'x-prion-project': other },
    data: {
      account: remote.account,
      template: remote.template,
      kind: 'design',
      version: remote.drafts.design.version,
      value: JSON.parse(
        JSON.stringify(remote.drafts.design.value).replace(
          'Offline edit',
          'Other device edit',
        ),
      ),
      mutation: crypto.randomUUID(),
    },
  });
  assert.equal(reply.status(), 200);
  await p.locator('.unified-design textarea').first().fill('Racing edit');
  await p.getByRole('status', { name: 'Draft conflict' }).waitFor();
  assert.match(
    JSON.stringify((await cloud()).drafts.design.value),
    /Other device edit/,
  );
  const downloaded = p.waitForEvent('download');
  await btn('Download my edits').click();
  const copy = await downloaded;
  const { readFile } = await import('node:fs/promises');
  assert.match(await readFile(await copy.path(), 'utf8'), /Racing edit/);
  p.once('dialog', (d) => d.accept());
  await p.unroute('**/api/template-design');
  await btn('Load server draft').click();
  await waitForTitle('Other device edit');
  await savedTitle(other, 'Other device edit');
  console.log(
    'Passed offline retry, simultaneous device saves, conflict download and recovery.',
  );
  // Load a browser-only recovery record from the previous release.
  const legacy = await create('Browser migration');
  const original = await read(legacy);
  const scoped = JSON.stringify([remote.account, legacy, remote.template]);
  const legacyDraft = {
    ...remote.drafts.design.value,
    version: original.version,
  };
  await p.evaluate(
    ({ scoped, legacyDraft }) =>
      localStorage.setItem(
        'studio:draft:v1:design:' + scoped,
        JSON.stringify(legacyDraft),
      ),
    { scoped, legacyDraft },
  );
  await interruptSaves();
  await ready(legacy);
  await waitForTitle('Offline edit');
  await until(
    async () => !!(await backups(legacy)).design?.value,
    'legacy draft migration',
  );
  const migrated = await (
    await p.request.get(origin + '/api/drafts', {
      headers: { 'x-prion-project': legacy },
    })
  ).json();
  assert.deepEqual(migrated.drafts.design.value, legacyDraft);
  await p.route('**/api/drafts', (route) => route.abort());
  await p.unroute('**/api/template-design');
  await ready(legacy);
  await waitForTitle('Offline edit');
  await p.getByRole('status', { name: 'Server unavailable' }).waitFor();
  await p.unroute('**/api/drafts');
  await p.evaluate(() => window.dispatchEvent(new Event('online')));
  await savedTitle(legacy, 'Offline edit');
  console.log(
    'Passed automatic migration of an existing browser-only draft and reconnect after initial read failure.',
  );
  await p.addInitScript(() => {
    const { value: setItem } = Object.getOwnPropertyDescriptor(
      Storage.prototype,
      'setItem',
    );
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('studio:draft:'))
        throw new DOMException('Storage full', 'QuotaExceededError');
      return setItem.call(this, key, value);
    };
  });
  await ready(other);
  await btn('Edit').click();
  await editTitle(other, 'Recovered with no local storage');
  await p.unroute('**/api/template-design');
  await ready(other);
  await waitForTitle('Recovered with no local storage');
  await savedTitle(other, 'Recovered with no local storage');
  console.log('Passed server recovery with browser storage disabled.');
  await interruptSaves();
  await p.route('**/api/drafts', (route) => route.abort());
  await head().click({ position: { x: 15, y: 11 } });
  await p
    .locator('.unified-design textarea')
    .first()
    .fill('Still editable when storage is full');
  await p.getByRole('status', { name: 'Draft not saved' }).waitFor();
  await waitForTitle('Still editable when storage is full');
  assert.equal(
    await p.evaluate(
      () =>
        !window.dispatchEvent(new Event('beforeunload', { cancelable: true })),
    ),
    true,
  );
  await p.unroute('**/api/template-design');
  await savedTitle(other, 'Still editable when storage is full');
  await p.unroute('**/api/drafts');
  await p.evaluate(() => window.dispatchEvent(new Event('online')));
  await p.locator('.nb-draft').waitFor({ state: 'hidden' });
  await ready(other);
  await waitForTitle('Still editable when storage is full');
  console.log('Passed blocked storage warning and automatic save retry.');

  assert.deepEqual(errors, []);
} catch (e) {
  console.log((await p.locator('body').innerText()).slice(0, 390));
  await shot('failure');
  throw e;
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
