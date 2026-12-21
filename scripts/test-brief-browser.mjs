import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor, openLegacyArtboard } from './preview-studio.mjs';
const dir = await mkdtemp(path.resolve('work/brief-test-'));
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
const shot = (name) => p.screenshot({ path: path.join(dir, name + '.png') });
try {
  const { id } = await (
    await p.request.post(origin + '/api/projects', {
      headers: { origin },
      data: { action: 'create', templateId: 'regelerate', name: 'Brief test' },
    })
  ).json();
  assert.ok(id);
  const address = origin + '/?studio=1&project=' + id;
  const frame = p.frameLocator('iframe[title="Website canvas"]');
  const head = frame.locator('h1').first();
  await p.goto(address);
  await head.waitFor();
  await p.waitForTimeout(600);
  await shot('home');
  const size = p.locator('.nb-size');
  const chooseSize = async (name) => {
    await size.click();
    const option = p.getByRole('option', { name: new RegExp(name) });
    await option.waitFor();
    if (name === 'Tablet') await shot('devices');
    await option.click();
  };
  assert.equal(await p.locator('.nb-bar select').count(), 0);
  assert.equal(await btn('Generate draft').count(), 0);
  assert.equal(await btn('Copy brief').count(), 0);
  await chooseSize('Tablet');
  assert.equal(
    Math.round((await p.locator('.nb-frame iframe').boundingBox()).width),
    820,
  );
  await chooseSize('Phone');
  assert.equal(
    Math.round((await p.locator('.nb-frame iframe').boundingBox()).width),
    390,
  );
  await chooseSize('Desktop');
  await btn('Edit').click();
  await head.click({ position: { x: 15, y: 11 } });
  await p.locator('.unified-design textarea').first().waitFor();
  await btn('Annotate').click();
  await p.getByLabel('Request', { exact: true }).waitFor();
  await btn('Cancel').click();
  await btn('Connect AI via MCP').click();
  await btn('Create private link').waitFor();
  await btn('Close').click();
  await btn('Add page request').click();
  await p.getByLabel('Request', { exact: true }).fill('Page-level check');
  await btn('Add annotation').click();
  await btn('Edit note 1').click();
  await p.getByLabel('Request', { exact: true }).fill('Edited page note');
  await btn('Save changes').click();
  await p.getByText('Edited page note', { exact: false }).first().waitFor();
  p.once('dialog', (d) => d.accept());
  await btn('Delete note 1').click();
  await p.getByText('Pin a request').waitFor();
  await head.click({ position: { x: 10, y: 13 } });
  const field = p.getByLabel('Request', { exact: true });
  await field.fill('Rename the headline');
  await btn('Add annotation').click();
  await btn('Open pin 1').waitFor();
  const second = 'attributions'; // The template labels this page Judging.
  await p.locator('.nb-pages').click();
  const search = p.getByRole('combobox', { name: 'Search pages' });
  await search.waitFor();
  await shot('page-picker');
  await search.fill('judg');
  await p.getByRole('option', { name: 'Judging' }).waitFor();
  assert.equal(await p.getByRole('option').count(), 1);
  await search.press('ArrowDown');
  await search.press('Enter');
  await p.locator('.nb-pages').filter({ hasText: 'Judging' }).waitFor();
  await frame.locator('[data-layer-id]').first().waitFor();
  await frame.locator('h1,h2,p').first().click();
  await field.fill('Increase spacing');
  await btn('Add annotation').click();
  await btn('Open pin 2').waitFor();
  await p.getByText('Rename the headline', { exact: false }).first().click();
  await btn('Open pin 1').waitFor();
  await shot('pins');
  // Simulate an existing draft-scoped connection created before the picker changed.
  const previous = await p.request.post(origin + '/api/mcp-links', {
    headers: { origin, 'x-prion-project': id, 'x-prion-layout-protocol': '2' },
    data: { name: 'Existing draft', mode: 'template', days: 1 },
  });
  assert.ok(previous.ok());
  const { url } = await previous.json();
  await p.reload();
  await btn('Open pin 1').waitFor();
  await btn('MCP connections').click();
  await btn('Copy connection URL').waitFor();
  const settings = p.getByRole('dialog', { name: 'MCP connections' });
  assert.equal(await settings.locator('summary').count(), 0);
  assert.doesNotMatch(
    await settings.innerText(),
    /prompt|new website|new team template|edit this site|open pin|review draft/i,
  );
  assert.equal(
    await p.getByText(/Share via MCP|Update shared brief/).count(),
    0,
  );
  await shot('share');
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
  const brief = await call('get_edit_brief');
  assert.equal(brief.requests.length, 2);
  const [first, next] = brief.requests;
  assert.equal(first.page, 'home');
  assert.equal(next.page, second);
  assert.equal(first.state, 'current');
  assert.equal(next.state, 'current');
  assert.ok(first.target.key);
  assert.equal(
    first.appearance,
    '',
    'Team pins exclude private captured styles',
  );
  assert.equal(brief.scope, 'team');
  await call('review_team_brief', {
    reviewId: brief.review.id,
    reviewed: [1, 2],
    conflicts: [],
  });
  assert.ok(first.viewport[0] > 600);
  console.log('Anchor', first.tag, first.element, first.target.key);
  await call('preview_changes', {
    version: brief.designVersion,
    page: 'home',
    rule: { scope: 'home', target: first.target.key, text: 'Approved heading' },
  });
  await btn('Close').click();
  await btn('Review AI draft').click();
  await frame.getByText('Approved heading', { exact: true }).first().waitFor();
  await shot('review');
  await btn('Original').click();
  await frame
    .getByText('Approved heading', { exact: true })
    .first()
    .waitFor({ state: 'hidden' });
  await btn('Proposed').click();
  await btn('Apply changes').click();
  await p.getByText('Draft applied.', { exact: false }).waitFor();
  await btn('Done').first().click();
  await btn('Open pin 1').waitFor({ state: 'hidden' });
  await p.reload();
  await frame.getByText('Approved heading', { exact: true }).first().waitFor();
  const refreshed = await call('get_edit_brief');
  assert.equal(refreshed.stale, false);
  assert.deepEqual(
    refreshed.requests.map((r) => r.number),
    [2],
  );
  assert.deepEqual(
    refreshed.completed.map((r) => r.number),
    [1],
  );
  await btn('Preview').click();
  await head.waitFor();
  await btn('Annotate').click();
  await head.waitFor();
  await p.setViewportSize({ width: 390, height: 794 });
  await btn('Hide brief').click();
  await shot('mobile');
  await p.setViewportSize({ width: 1320, height: 820 });
  await btn('Toggle panel').click();
  await frame.locator('svg#assembly-diagram').click({ force: true });
  await field.fill('Slow this animation');
  await btn('Add annotation').click();
  await btn('Open pin 3').waitFor();
  const packet = await call('get_edit_brief');
  assert.deepEqual(
    packet.requests.map((r) => r.number),
    [2, 3],
  );
  assert.equal(packet.requests[1].state, 'current');
  assert.ok(!JSON.stringify(packet).includes(key));
  const assertSameCanvas = await p.locator('.nb-frame iframe').elementHandle();
  await btn('Edit').click();
  await p.locator('.unified-design').waitFor();
  await shot('selected');
  assert.ok(await assertSameCanvas.evaluate((el) => el.isConnected));
  assert.equal(await p.locator('dialog.ds').count(), 0);
  assert.equal(await btn('Layout').count(), 0);
  assert.equal(await btn('Design').count(), 0);
  await openLegacyArtboard(p);
  await p.locator('.studio-topbar').waitFor();
  await p.waitForTimeout(480);
  await shot('arrange');
  await btn('Layers').click();
  await p.locator('.studio-layers').waitFor();
  const rows = p.locator('.studio-layer-name');
  assert.ok((await rows.count()) > 3);
  await shot('layers');
  await btn('Expand all layers').click();
  const thumb = p.locator('.studio-layer-thumb').first();
  await thumb.waitFor();
  const imageBox = await thumb.boundingBox();
  const titleBox = await p
    .locator('.studio-layer-name:has(.studio-layer-thumb) > span')
    .first()
    .boundingBox();
  assert.ok(
    imageBox.x + imageBox.width <= titleBox.x,
    'Thumbnail must not obscure the label',
  );
  await shot('layer-images');
  await btn('Collapse all layers').click();
  await btn('Insert element').waitFor();
  await rows.nth(1).click();
  await rows.nth(2).click({ modifiers: ['Shift'] });
  assert.equal(
    await p.locator('.studio-layer-name[aria-pressed=true]').count(),
    2,
  );
  await p.getByLabel('Search layers').fill('Header');
  assert.ok((await rows.count()) > 0);
  await btn('Clear search').click();
  await p.locator('.layer-filter').click();
  await p.getByRole('option', { name: 'Template sections' }).click();
  assert.ok((await rows.count()) > 0);
  await btn('Template sections · Clear filters').click();
  await btn('Properties').click();
  await p.locator('.studio-inspector').waitFor();
  assert.equal(await btn('Page CSS').count(), 0);
  assert.equal(await p.getByLabel('Page CSS code').count(), 0);
  assert.equal(
    await p.getByText(/Ask AI|Design conversation|Send to Assistant/).count(),
    0,
  );
  await btn('Pages').click();
  await p.locator('.studio-layers').waitFor();
  await shot('pages');
  assert.equal(
    await p.getByText(/Menu changes apply|Right-click a page/).count(),
    0,
  );
  await btn('Properties').click();
  await p.setViewportSize({ width: 390, height: 790 });
  await shot('mobile-layout');
  await p.setViewportSize({ width: 1320, height: 820 });
  await btn('Annotate').click();
  assert.ok(await assertSameCanvas.evaluate((el) => el.isConnected));
  await btn('Open pin 3').waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'Passed multi-page annotations, MCP proposal review, persistence and automatic updates.',
  );
} catch (e) {
  await shot('failure');
  console.log((await p.locator('body').innerText()).slice(0, 400));
  throw e;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
