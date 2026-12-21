import { openProjectDownloads } from './open-project-downloads.mjs';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { localEditor } from './preview-studio.mjs';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
const dir = await mkdtemp(path.resolve('work/website-test-'));
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
let project;
const api = async (route, body, pr = project) => {
  const r = await fetch(origin + '/api/' + route, {
    method: body ? 'POST' : 'GET',
    headers: {
      origin,
      'content-type': 'application/json',
      'x-prion-layout-protocol': '2',
      ...(pr ? { 'x-prion-project': pr } : {}),
    },
    body: body && JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) throw Error(r.status + ' ' + data.error);
  return data;
};
async function connection(name, mode = 'template') {
  const { link, url } = await api('mcp-links', { name, days: 1, mode });
  let id = 0;
  async function rpc(method, params) {
    const response = await fetch(
      url.replace('http://127.0.0.1:0/', origin + '/'),
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
      },
    );
    const { result, error } = await response.json();
    if (error) throw Error(error.message);
    return result;
  }
  const tools = (await rpc('tools/list', {})).tools.map((t) => t.name);
  const call = async (name, args = {}) => {
    const result = await rpc('tools/call', { name, arguments: args });
    if (result.isError) throw Error(result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  const review = () =>
    api('mcp-links', { action: 'review-website', id: link.id });
  const decide = (d, action = 'approve-website') =>
    api('mcp-links', {
      action,
      id: link.id,
      draft: d.id,
      revision: d.revision,
      token: d.token,
    });
  return { link, call, review, decide, tools };
}
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXs8AAAAASUVORK5CYII=';

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1420, height: 870 } });
page.setDefaultTimeout(13500);
await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
const errors = [];
page.on('pageerror', (e) => {
  errors.push(e.message.slice(0, 160));
  console.error(errors.at(-1));
});
const btn = (name) => page.getByRole('button', { name, exact: true });
const go = async () => {
  await page.goto(origin + '/?studio=1&project=' + project);
  await page
    .frameLocator('[title="Website canvas"]')
    .locator('main')
    .first()
    .waitFor();
};
const shot = (name) => page.screenshot({ path: path.join(dir, name + '.png') });
try {
  console.log('Fixture', dir);
  project = (
    await api('projects', {
      action: 'create',
      name: 'Design lab',
      templateId: 'regelerate',
    })
  ).id;
  const a = await connection('Website assistant');
  await a.call('create_template', { name: 'Minimal catalog', from: 'blank' });
  const up = await a.call('upload_media', {
    page: 'home',
    name: 'square.png',
    base64: png,
  });
  await a.call('add_section', {
    page: 'home',
    kind: 'html',
    html:
      '<h1>Field guide</h1><img alt="test" src="' +
      up.url +
      '"><button>Details</button>',
    css: 'body{font:20px system-ui;background:#093939;padding:32px;color:#f1faed}h1{font-size:52px}',
    javascript: 'document.body.dataset.source="ok"',
  });
  await a.call('create_page', {
    title: 'Index',
    slug: 'catalog',
    menuGroup: 'Guide',
  });
  const preview = await a.call('get_preview_url', { page: 'home' });
  await page.goto(preview.url.replace('http://127.0.0.1:0/', origin + '/'));
  const sample = page.frameLocator('iframe.custom-html-frame').first();
  await sample.getByText('Field guide').waitFor();
  assert.equal(await sample.locator('img').evaluate((e) => e.naturalWidth), 1);
  await go();
  await btn('Review template draft').click();
  const frame = page.frameLocator('[title="Proposed website"]');
  await frame.locator('iframe.custom-html-frame').first().waitFor();
  const html = frame.frameLocator('iframe.custom-html-frame').first();
  await html.getByText('Field guide').waitFor();
  assert.equal(await html.locator('img').evaluate((e) => e.naturalWidth), 1);
  await shot('review');
  await page
    .getByText(/Review code/)
    .first()
    .click();
  await page.locator('.nb-site-review pre').waitFor();
  await page.setViewportSize({ width: 390, height: 820 });
  await shot('review-phone');
  await page.setViewportSize({ width: 1420, height: 870 });
  await btn('Save template').click();
  await btn('Use Minimal catalog').waitFor();
  await shot('library');
  await btn('Use Minimal catalog').click();
  await page.getByLabel('Project name', { exact: true }).fill('Another guide');
  await page.locator('#library-project-name').press('Enter');
  await page.waitForURL(
    (url) =>
      url.searchParams.has('project') &&
      url.searchParams.get('project') !== project,
  );
  const created = new URL(page.url()).searchParams.get('project');
  await openProjectDownloads(page, origin, created);
  await btn('Portable website').click();
  await shot('portable');
  await page.getByLabel('Hosting path').fill('/docs/');
  const download = page.waitForEvent('download', { timeout: 30000 });
  await btn('Download website ZIP').click();
  const file = await download;
  assert.equal(file.suggestedFilename(), 'website.zip');
  await file.saveAs(path.join(dir, 'website.zip'));
  await a.call('start_website_draft');
  await a.call('create_page', { slug: 'sample', title: 'Sample' });
  await go();
  await btn('Review website draft').click();
  await page
    .getByText(/Saved on server/)
    .first()
    .waitFor();
  await btn('Continue with MCP').click();
  await btn('Copy connection URL').waitFor();
  assert.doesNotMatch(
    await page.getByRole('dialog', { name: 'MCP connections' }).innerText(),
    /prompt|Review draft|Discard draft/i,
  );
  const draftDialog = page.getByRole('dialog', { name: 'MCP connections' });
  assert.equal(await draftDialog.locator('#brief-connection').count(), 0);
  await btn('Edit connection').click();
  assert(
    await draftDialog
      .getByRole('radio', { name: 'Draft only', exact: true })
      .isChecked(),
  );
  assert.equal(
    await draftDialog.getByRole('radio', { name: 'Suggest edits' }).count(),
    0,
  );
  await draftDialog.getByRole('radio', { name: 'Read only' }).check();
  await btn('Save changes').click();
  await draftDialog.getByText(/Draft paused/).waitFor();
  await btn('Edit connection').click();
  await btn('Resume saved draft').click();
  await btn('Save changes').click();
  await draftDialog.getByText('Draft only', { exact: true }).waitFor();
  assert.ok(
    (await api('mcp-links')).links.some(
      (link) =>
        link.id === a.link.id && link.mode === 'template' && link.website,
    ),
  );
  await btn('Close').click();
  await api('mcp-links', { action: 'revoke', id: a.link.id });
  await go();
  await btn('Review website draft').click();
  await btn('Continue with MCP').click();
  await btn('Create new link for proposal').click();
  await btn('Copy connection URL').waitFor();
  assert.doesNotMatch(
    await page.getByRole('dialog', { name: 'MCP connections' }).innerText(),
    /prompt|Review draft|Discard draft/i,
  );
  await btn('Close').click();
  await btn('Review website draft').click();
  await btn('Discard draft').click();
  await btn('Confirm discard').click();
  await page
    .getByRole('dialog', { name: 'Review website draft' })
    .waitFor({ state: 'hidden' });
  const available = (await api('mcp-links')).links.find(
    (l) => l.id === a.link.id,
  );
  assert.ok(available && !available.disconnected && !available.website);
  console.log(
    'Passed server save status and owner reconnection through the review dialog.',
  );
  await btn('MCP connections').click();
  const connections = page.getByRole('dialog', { name: 'MCP connections' });
  const radio = (name) => page.getByRole('radio', { name, exact: true });
  await connections.getByText('Draft only', { exact: true }).first().waitFor();
  await btn('New link').click();
  assert.equal(await radio('Suggest edits').count(), 0);
  assert.ok(await radio('Full access').isChecked());
  await radio('Read only').check();
  await connections.getByLabel('Connection name').fill('Documentation reader');
  await radio('Never').check();
  await shot('access-read');
  await btn('Create private link').click();
  await btn('Copy connection URL').waitFor();
  assert.match(await connections.innerText(), /Cannot make changes or drafts/);
  assert.ok(
    (await api('mcp-links')).links.some(
      (l) =>
        l.mode === 'readonly' &&
        l.name === 'Documentation reader' &&
        l.expiresAt === null,
    ),
  );
  await connections.getByText('Never expires', { exact: true }).waitFor();
  await connections.locator('#brief-connection').waitFor();
  const permanentURL = await connections
    .getByLabel('Private MCP URL')
    .inputValue();
  await btn('Edit connection').click();
  await connections.getByLabel('Connection name').fill('Updated reader');
  await radio('7 days').check();
  await btn('Save changes').click();
  await btn('Copy connection URL').waitFor();
  assert.ok(
    permanentURL ===
      (await connections.getByLabel('Private MCP URL').inputValue()),
  );
  assert.ok(
    (await api('mcp-links')).links.some(
      (l) =>
        l.mode === 'readonly' &&
        l.name === 'Updated reader' &&
        l.expiresAt > Date.now(),
    ),
  );
  await btn('New link').click();
  assert.ok(await radio('Full access').isChecked());
  assert.match(await connections.innerText(), /without approval/);
  await page.setViewportSize({ width: 375, height: 740 });
  await shot('access-mobile');
  assert.ok(
    await connections.evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await btn('Create private link').click();
  await btn('Copy connection URL').waitFor();
  assert.ok((await api('mcp-links')).links.some((l) => l.mode === 'standard'));
  await shot('access-created');
  const same = await connections.getByLabel('Private MCP URL').inputValue();
  await btn('Edit connection').click();
  const workspaceTools = connections.getByRole('switch', {
    name: /Workspace tools/,
  });
  assert.equal(await workspaceTools.getAttribute('aria-checked'), 'false');
  await workspaceTools.click();
  await btn('Save changes').click();
  await btn('Copy connection URL').waitFor();
  assert.equal(
    await connections.getByLabel('Private MCP URL').inputValue(),
    same,
  );
  assert.ok(
    (await api('mcp-links')).links.some(
      (l) => l.mode === 'standard' && l.workspaceTools,
    ),
  );
  await btn('Edit connection').click();
  assert.equal(await workspaceTools.getAttribute('aria-checked'), 'true');
  await radio('Developer').check();
  await btn('Review developer access').click();
  await shot('change-developer');
  await btn('Confirm Developer access').click();
  await btn('Copy connection URL').waitFor();
  assert.ok(
    same === (await connections.getByLabel('Private MCP URL').inputValue()),
  );
  assert.ok(
    (await api('mcp-links')).links.some(
      (l) => l.mode === 'developer' && l.approvedAt,
    ),
  );
  await btn('Edit connection').click();
  await radio('Read only').check();
  assert.equal(await workspaceTools.count(), 0);
  await radio('Never').check();
  await shot('change-access');
  await btn('Save changes').click();
  await btn('Copy connection URL').waitFor();
  assert.match(await connections.innerText(), /Cannot make changes or drafts/);
  assert.ok(
    same === (await connections.getByLabel('Private MCP URL').inputValue()),
  );
  await page.setViewportSize({ width: 1420, height: 870 });
  await btn('Manage access').click();
  await btn('New link').click();
  assert.ok(await radio('Full access').isChecked());
  assert.equal(await radio('Suggest edits').count(), 0);
  await radio('Read only').check();
  await page.getByRole('radio', { name: /^Only / }).check();
  await shot('access-page');
  await btn('Create link').click();
  await page
    .getByText(/Can view this page and shared site settings/)
    .first()
    .waitFor();
  assert.ok(
    (await api('mcp-links')).links.some((l) => l.mode === 'readonly' && l.page),
  );
  console.log(
    'Passed Read only, legacy drafts and default Full access in MCP settings, including page scope.',
  );
  const scopedRow = page
    .locator('.ai-connect-list > li')
    .filter({ hasText: 'Page: home' })
    .first();
  await scopedRow.getByRole('button', { name: 'Edit connection' }).click();
  assert.equal(
    await scopedRow
      .getByRole('radiogroup', { name: 'Access level' })
      .getByRole('radio')
      .count(),
    2,
  );
  await scopedRow.getByLabel('Connection name').fill('Home editor');
  await radio('Never').check();
  await radio('Full access').check();
  assert.equal(
    await scopedRow.getByRole('switch', { name: /Workspace tools/ }).count(),
    0,
  );
  await shot('change-scoped');
  await btn('Save changes').click();
  await scopedRow.getByText(/Full access.*Page: home/).waitFor();
  assert.ok(
    (await api('mcp-links')).links.some(
      (l) =>
        l.mode === 'standard' &&
        l.page === 'home' &&
        l.name === 'Home editor' &&
        l.expiresAt === null,
    ),
  );
  console.log(
    'Passed in-place updates, Developer confirmation and page scope.',
  );
  const direct = await connection('Full access check', 'standard');
  const proposal = await direct.call('create_template', {
    name: 'Studio guide',
    from: 'blank',
  });
  await direct.call('edit_website_draft', {
    draft: proposal.id,
    revision: proposal.revision,
    tool: 'add_section',
    arguments: {
      page: 'home',
      kind: 'text',
      heading: 'Proof of editing',
      body: 'This text belongs to the proposal.',
    },
  });
  await go();
  await btn('Review template draft').click();
  await page
    .frameLocator('[title="Proposed website"]')
    .getByText('Proof of editing', { exact: true })
    .first()
    .waitFor();
  await btn('Save template').click();
  await btn('Use Studio guide').waitFor();
  console.log(
    'Passed workspace permissions and Full access proposal approval in Studio.',
  );
  assert.equal(errors.length, 0);
  console.log(
    'Passed UI review, private uploaded media, code inspection, template registration and reuse, nested portable ZIP and discard.',
  );
} catch (e) {
  await shot('failure');
  console.log((await page.locator('body').innerText()).slice(-420));
  throw e;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
