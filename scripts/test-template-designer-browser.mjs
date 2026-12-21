import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from './preview-studio.mjs';
const dir = await mkdtemp(path.resolve('work/designer-test-'));
const server = await localEditor(0, dir);
const url = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const p = await browser.newPage({ viewport: { width: 1366, height: 850 } });
p.setDefaultTimeout(8000);
const errors = [];
p.on('pageerror', (e) => {
  errors.push(e.message);
  console.error(e.message);
});
const btn = (name, root = p) => root.getByRole('button', { name, exact: true });
const box = p.locator('.nb-studio');
const frame = box.frameLocator('iframe[title="Website canvas"]');
const hit = async (name) => btn(name, box).click();
const done = async () => {
  await hit('Review changes');
  await hit('Apply changes');
  await btn('Apply changes').waitFor({ state: 'hidden' });
};
const snap = async (name) =>
  p.screenshot({ path: path.join(dir, name + '.png') });
try {
  console.log('Fixture:', dir);
  const response = await p.request.post(url + '/api/projects', {
    headers: { origin: url },
    data: { action: 'create', templateId: 'regelerate', name: 'Browser test' },
  });
  const { id } = await response.json();
  assert.ok(id);
  await p.goto(url + '/?studio=1&manual=1&project=' + id);
  await btn('Edit').click();
  await box.getByText('Site theme', { exact: true }).waitFor();
  await frame.locator('h1').first().waitFor();
  await box.getByText('Layout & spacing', { exact: true }).click();
  await box.getByLabel('Max width', { exact: true }).fill('900');
  await frame.locator('h1').first().click();
  await box.locator('textarea').fill('Live design check');
  await frame.getByText('Live design check', { exact: true }).waitFor();
  await hit('Browse elements');
  await hit('Blocks');
  await hit('Feature card');
  await frame.getByText('Your new headline').waitFor();
  await snap('library');
  await frame.getByText('Your new headline').click();
  await box.locator('textarea').fill('Linked copy');
  await hit('Place copy');
  if (!(await box.locator('textarea').count()))
    await box.getByRole('button', { name: /Linked copy.*heading/ }).click();
  await box.locator('textarea').fill('One override');
  await frame.getByText('One override').waitFor();
  await frame.getByText('Linked copy').waitFor();
  await done();
  await p.reload();
  await p
    .locator('.studio-artboard')
    .getByText('Live design check', { exact: true })
    .waitFor();
  await p
    .locator('.studio-artboard')
    .getByText('One override', { exact: true })
    .waitFor();
  await snap('studio');
  await p
    .locator('.studio-artboard')
    .getByText('Linked copy', { exact: true })
    .click();
  await box.getByText('Component library', { exact: true }).waitFor();
  await hit('Annotate');
  await btn('Edit').click();
  await hit('History');
  await box.locator('.ds-revision').first().click();
  await btn('Restore version').click();
  await frame.getByText('One override').waitFor({ state: 'detached' });
  await done();
  await p.reload();
  await p.locator('.studio-artboard').waitFor();
  assert.equal(await p.getByText('One override', { exact: true }).count(), 0);
  await p.setViewportSize({ width: 800, height: 720 });
  await p.reload();
  await p.locator('.studio-artboard').waitFor();
  if ((await btn('Toggle panel').getAttribute('aria-pressed')) === 'true')
    await btn('Toggle panel').click();
  await snap('small');
  const canvas = p.locator('.studio-stage');
  assert.ok((await canvas.boundingBox()).width > 440);
  await btn('Pages').count();
  await btn('Edit').click();
  await box.getByText('Site theme', { exact: true }).waitFor();
  await frame.locator('h1').first().waitFor();
  await snap('theme');
  await p.setViewportSize({ width: 390, height: 760 });
  await hit('Reusable blocks');
  await snap('mobile');
  assert.ok(
    await p
      .locator('.nb-studio')
      .evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
  );
  assert.deepEqual(errors, []);
  console.log(
    'PASS: visual element editing, theme, linked blocks, instance override, review, persistence, history and compact designer.',
  );
} catch (e) {
  await snap('failure');
  console.log((await p.locator('body').innerText()).slice(-550));
  throw e;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
