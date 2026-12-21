import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from './preview-studio.mjs';
const dir = await mkdtemp(path.resolve('work/effects-test-'));
console.log('Fixture:', dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const p = await browser.newPage({ viewport: { width: 1320, height: 820 } });
p.setDefaultTimeout(11000);
const errors = [];
p.on('pageerror', (e) => {
  errors.push(e.message);
  console.log('page error', e.message.slice(0, 130));
});
const btn = (name, root = p) => root.getByRole('button', { name, exact: true });
const dialog = p.locator('.nb-studio');
const hit = (name) => btn(name, dialog).click();
const frame = dialog.frameLocator('iframe[title="Website canvas"]');
const shot = (name) => p.screenshot({ path: path.join(dir, name + '.png') });
const apply = async () => {
  await hit('Review changes');
  await hit('Apply changes');
  await btn('Apply changes').waitFor({ state: 'hidden' });
};
try {
  const { id } = await (
    await p.request.post(origin + '/api/projects', {
      headers: { origin },
      data: { action: 'create', templateId: 'regelerate', name: 'Visual test' },
    })
  ).json();
  assert.ok(id);
  const address = origin + '/?studio=1&design=1&project=' + id;
  // Simulate an existing draft-scoped connection created before the picker changed.
  const previous = await p.request.post(origin + '/api/mcp-links', {
    headers: { origin, 'x-prion-project': id, 'x-prion-layout-protocol': '2' },
    data: { name: 'Existing draft', mode: 'template', days: 1 },
  });
  assert.ok(previous.ok());
  const { url } = await previous.json();
  await p.goto(address);
  await frame.locator('svg#assembly-diagram').waitFor();
  await shot('designer');
  await hit('Annotate');
  await btn('MCP connections').click();
  const key = new URL(url).searchParams.get('key');
  assert.ok(key);
  let n = 0;
  async function rpc(method, params = {}) {
    const res = await fetch(origin + '/mcp?key=' + key, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params }),
    });
    const data = await res.json();
    if (data.error) throw Error(data.error.message);
    return data.result;
  }
  const call = async (name, args = {}) => {
    const result = await rpc('tools/call', { name, arguments: args });
    if (result.isError) throw Error(result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  const tools = (await rpc('tools/list')).tools.map((t) => t.name);
  for (const t of [
    'save_section_code',
    'rollback_changes',
    'apply_template_changes',
    'write_source_file',
  ])
    assert.ok(!tools.includes(t));
  for (const t of [
    'get_page',
    'create_page',
    'create_project',
    'create_template',
    'update_text',
  ])
    assert.ok(tools.includes(t));
  await assert.rejects(call('update_text'), /Start a draft/);
  const { tree, version } = await call('get_template_structure');
  const title = tree.find((t) => t.tag === 'h1');
  const svg = tree.find((t) => t.tag === 'svg' && t.hasArtwork);
  const original = await call('get_template_artwork', { target: svg.key });
  assert.match(original.artwork.markup, /<svg/);
  assert.match(original.artwork.javascript, /requestAnimationFrame/);
  const updated = await call('update_template_animation', {
    version,
    target: title.key,
    scope: 'home',
    motion: { preset: 'float', loop: true, duration: 1800 },
    previewOnly: false,
  });
  assert.ok(updated.token);
  assert.equal((await call('get_template_structure')).version, version);
  const settings = p.getByRole('dialog', { name: 'MCP connections' });
  await btn('Copy connection URL', settings).waitFor();
  assert.doesNotMatch(
    await settings.innerText(),
    /prompt|Review draft|Saved on server|Discard design proposal/i,
  );
  await shot('connect');
  await btn('Close', settings).click();
  await btn('Discard design proposal', dialog).waitFor();
  await hit('Review AI draft');
  await frame.locator('h1[data-fx="float"]').waitFor();
  await hit('Apply changes');
  await p.getByText('Draft applied.', { exact: false }).waitFor();
  await p.goto(address);
  await frame.locator('h1[data-fx="float"]').waitFor();
  await frame.locator('svg#assembly-diagram').click({ force: true });
  await btn('JavaScript', dialog).waitFor();
  await hit('JavaScript');
  assert.match(
    await dialog.getByLabel('Custom JavaScript').inputValue(),
    /requestAnimationFrame/,
  );
  await dialog
    .getByLabel('Custom JavaScript')
    .fill(original.artwork.javascript + '\nroot.dataset.working="yes";');
  await frame
    .frameLocator('iframe.ds-art-frame')
    .locator('#art[data-working="yes"] svg g')
    .first()
    .waitFor({ state: 'attached' });
  await shot('artwork');
  await hit('Browse elements');
  await hit('Back to properties');
  await hit('Add JavaScript');
  const editor = dialog.getByLabel('Custom JavaScript');
  await editor.fill(
    'const button=document.querySelector("button");button.textContent="Tap here";button.onclick=()=>button.textContent="Clicked";',
  );
  await hit('Preview');
  const widget = frame.frameLocator(
    '[data-design-instance] iframe.ds-art-frame',
  );
  await widget.getByText('Tap here').click();
  await widget.getByText('Clicked').waitFor();
  assert.equal(
    await frame
      .locator('[data-design-instance] iframe.ds-art-frame')
      .getAttribute('sandbox'),
    'allow-scripts',
  );
  await hit('Edit');
  await hit('Blocks');
  await hit('SVG graphic');
  await dialog.locator('summary').filter({ hasText: 'Shapes' }).click();
  await dialog
    .getByRole('combobox', { name: 'SVG shape', exact: true })
    .click();
  await p.getByRole('option', { name: /^3\. / }).click();
  await dialog.getByLabel('SVG fill', { exact: true }).fill('#fa2020');
  await frame
    .frameLocator('.dt-svg iframe.ds-art-frame')
    .locator('circle[fill="#fa2020"]')
    .waitFor();
  await dialog.getByText('Advanced settings', { exact: true }).click();
  await dialog
    .getByRole('combobox', { name: 'Effect', exact: true })
    .first()
    .click();
  await p.getByRole('option', { name: 'Pulse', exact: true }).click();
  await shot('shapes');
  await apply();
  await p.goto(address);
  await frame
    .frameLocator('.dt-svg iframe.ds-art-frame')
    .locator('circle[fill="#fa2020"]')
    .waitFor();
  await frame.locator('[data-fx="pulse"]').waitFor();
  const state = await call('get_template_structure');
  assert.equal(state.design.components.length, 2);
  assert.ok(
    state.design.components.some((c) =>
      c.blocks[0].artwork.javascript?.includes('Tap here'),
    ),
  );
  assert.equal(state.version, version + 2);
  await p.setViewportSize({ width: 390, height: 760 });
  assert.equal(
    await p.locator('.studio-artboard iframe').count(),
    0,
    'Inactive artboard does not run duplicate scripts',
  );
  await hit('Annotate');
  await hit('MCP connections');
  await btn('Revoke link', dialog).waitFor();
  await shot('mobile');
  assert.ok(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  p.once('dialog', (d) => d.accept());
  await hit('Revoke link');
  await btn('Create private link', dialog).waitFor();
  await assert.rejects(call('get_template_structure'));
  assert.deepEqual(errors, []);
  console.log(
    'PASS: AI connection, proposal approval, original animation, interactive JS, SVG paths, motion, isolation, persistence and revocation.',
  );
} catch (e) {
  await shot('failure');
  console.log(
    (await dialog.innerText().catch(() => 'No open designer')).slice(0, 270),
  );
  throw e;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
