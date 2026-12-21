import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';

const dir = await mkdtemp('work/conflict-compare-');
console.log('Fixture', dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  headless: true,
});
const ui = await browser.newPage({ viewport: { width: 1320, height: 850 } });
ui.setDefaultTimeout(18000);
await ui.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
const errors = [];
ui.on('pageerror', (e) => errors.push(e.message));
try {
  const fixture = studioFixture(origin);
  const project = await fixture.project('blank');
  const live = await fixture.link(project, 'standard'),
    ai = await fixture.link(project, 'template');
  const page = 'home';
  const script = (x, y) =>
    'const radius = ' +
    x +
    ';\nconst scale = ' +
    y +
    ';\nconsole.log(radius * scale);';
  const { id } = await live.call('add_section', {
    page,
    kind: 'html',
    html: '<p>Diagram</p>',
    javascript: script(1, 2),
  });
  const base = await live.call('get_page', { page });
  await ai.call('start_website_draft');
  const args = (state, javascript) => ({
    page,
    id,
    changes: { javascript },
    ifVersion: state.version,
    designVersion: state.designVersion,
  });
  await ai.call(
    'update_section',
    args(await ai.call('get_page', { page }), script(3, 4)),
  );
  await live.call('update_section', args(base, script(5, 6)));
  const read = async () =>
    (await live.call('get_section_code', { page, id, field: 'javascript' }))
      .content;
  const btn = (name) => ui.getByRole('button', { name, exact: true });
  await ui.goto(origin + '/?studio=1&project=' + project);
  await btn('Review website draft').click();
  await btn('Review 2 conflicts').click();
  const modal = ui.getByRole('dialog', { name: 'Resolve conflicts' });
  await modal.waitFor();
  assert.deepEqual(await modal.locator('.mr-pair mark').allTextContents(), [
    '3',
    '5',
  ]);
  assert.match(
    await modal.locator('[data-side=mine] .mr-excerpt').innerText(),
    /scale = 4/,
  );
  assert.match(
    await modal.locator('[data-side=theirs] .mr-excerpt').innerText(),
    /scale = 6/,
  );
  await modal.screenshot({ path: dir + '/code.png' });
  await btn('Keep proposed').click();
  await btn('Next unresolved').click();
  await btn('Merge manually').click();
  await modal.getByLabel('Manual replacement').fill('8');
  await ui.setViewportSize({ width: 390, height: 820 });
  await modal.locator('.mr-result').scrollIntoViewIfNeeded();
  assert.equal(
    await modal.locator('.mr-result .mr-excerpt').textContent(),
    script(3, 8),
  );
  await modal.screenshot({ path: dir + '/phone.png' });
  assert(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth));
  for (const [width, height] of [[320, 568], [480, 300], [844, 390]]) {
    await ui.setViewportSize({ width, height });
    await btn('Merge and review').scrollIntoViewIfNeeded();
    assert(await modal.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return el.scrollWidth <= el.clientWidth + 1 && rect.top >= 0 && rect.bottom <= innerHeight;
    }), 'Conflict dialog at ' + width);
  }
  await ui.setViewportSize({ width: 1320, height: 850 });
  await btn('Merge and review').click();
  await modal.waitFor({ state: 'hidden' });
  const apply = ui
    .locator('.nb-site-review')
    .getByRole('button', { name: 'Apply changes', exact: true });
  await apply.waitFor();
  assert.equal(await read(), script(5, 6));
  await apply.click();
  await ui.locator('.nb-site-review').waitFor({ state: 'hidden' });
  assert.equal(await read(), script(3, 8));
  assert.deepEqual(errors, []);
  console.log(
    'Passed desktop and mobile JavaScript comparison, separate manual and proposal decisions and owner approval.',
  );
} catch (e) {
  await ui.screenshot({ path: dir + '/error.png' });
  console.log((await ui.locator('body').innerText()).slice(-1200));
  throw e;
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
