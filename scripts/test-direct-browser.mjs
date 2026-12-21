import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';

const dir = await mkdtemp('work/direct-ui-');
console.log('Fixture', dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  headless: true,
});
const ui = await browser.newPage({ viewport: { width: 1440, height: 900 } });
ui.setDefaultTimeout(18000);
await ui.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
const errors = [];
ui.on('pageerror', (e) => errors.push(e.message));
try {
  const fixture = studioFixture(origin);
  const project = await fixture.project('blank');
  const page = 'home';
  const live = await fixture.link(project, 'standard', page),
    ai = await fixture.link(project, 'standard', page);
  const { id } = await live.call('add_section', {
    page,
    kind: 'text',
    heading: 'Introduction',
    body: 'We meet on Monday at 10 in the hall.',
  });
  const read = () => live.call('get_page', { page });
  const text = async () =>
    (await read()).sections.find((x) => x.id === id).body;
  const base = await read();
  const edit = (client, changes) =>
    client.call('update_section', {
      page,
      id,
      changes,
      ifVersion: base.version,
      designVersion: base.designVersion,
    });
  const button = (name) => ui.getByRole('button', { name, exact: true });
  await ui.goto(origin + '/?studio=1&project=' + project);
  await button('Edit').waitFor();
  assert.equal(await button('AI proposals').count(), 0);
  await edit(live, {
    body: 'We meet on Friday at 20 in the hall. Bring notes.',
  });
  await assert.rejects(
    edit(ai, {
      body: 'We meet on Tuesday at 30 in the hall.',
      background: '#ffffff',
    }),
    /pending_review/,
  );
  await button('AI proposals').click();
  const queue = ui.getByRole('dialog', { name: 'AI proposals', exact: true });
  await queue.getByRole('button', { name: 'Review', exact: true }).waitFor();
  await queue.screenshot({ path: dir + '/queue.png' });
  await queue.getByRole('button', { name: 'Review', exact: true }).click();
  const modal = ui.getByRole('dialog', { name: 'Resolve conflicts' });
  await modal.waitFor();
  await modal.screenshot({ path: dir + '/comparison.png' });
  await button('Keep proposed').click();
  await button('Next unresolved').click();
  await button('Merge manually').click();
  await modal.getByLabel('Manual replacement').fill('4');
  await modal.screenshot({ path: dir + '/manual.png' });
  assert.equal(
    await modal.locator('.mr-result .mr-excerpt').textContent(),
    'We meet on Tuesday at 40 in the hall. Bring notes.',
  );
  await button('Merge and review').click();
  await modal.waitFor({ state: 'hidden' });
  await queue.screenshot({ path: dir + '/approval.png' });
  assert.equal(
    await text(),
    'We meet on Friday at 20 in the hall. Bring notes.',
  );
  assert.match(await queue.innerText(), /#ffffff/);
  await button('Edit choices').click();
  await modal.waitFor();
  await button('Next conflict').click();
  assert.equal(await modal.getByLabel('Manual replacement').inputValue(), '4');
  await button('Merge and review').click();
  await queue
    .getByRole('button', { name: 'Apply changes', exact: true })
    .click();
  await queue.getByText('Changes applied.').waitFor();
  assert.equal(
    await text(),
    'We meet on Tuesday at 40 in the hall. Bring notes.',
  );
  await button('Close proposals').click();
  await button('AI proposals').waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
  console.log(
    'Passed direct MCP collision, live queue, side-by-side comparison, manual merge, review, edit choices, apply and removal.',
  );
} catch (e) {
  await ui.screenshot({ path: dir + '/error.png' });
  console.log((await ui.locator('body').innerText()).slice(-1100));
  throw e;
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
