import { openProjectDownloads } from './open-project-downloads.mjs';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { extractZip } from '../upload-helper/files.mjs';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from '../scripts/preview-studio.mjs';
await mkdir('work', { recursive: true });
const dir = await mkdtemp(path.resolve('work/inline-ui-'));
console.log('Fixture:', dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const p = await browser.newPage({ viewport: { width: 1320, height: 900 } });
p.setDefaultTimeout(11000);
await p.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
const errors = [];
p.on('pageerror', (e) => {
  console.warn(e.message.slice(0, 180));
  errors.push(e.message);
});
const role = (type, name, root = p) =>
  root.getByRole(type, { name, exact: true });
const btn = (name, root = p) => role('button', name, root);
const panel = p.locator('.nb-properties');
const frame = p.frameLocator('iframe[title="Website canvas"]');
const wait = (ms = 300) => p.waitForTimeout(ms);
const shot = async (name, root = panel) => {
  await p.mouse.move(3, 3);
  await wait();
  await root.screenshot({ path: path.join(dir, name + '.png') });
};
const start = async (templateId = 'regelerate') => {
  const { id } = await (
    await p.request.post(origin + '/api/projects', {
      headers: { origin },
      data: { action: 'create', templateId, name: 'Panel test ' + Date.now() },
    })
  ).json();
  assert.ok(id);
  await p.goto(origin + '/?studio=1&project=' + id);
  await frame.locator('main').first().waitFor();
  await btn('Edit').click();
  await btn('Reusable blocks').waitFor();
  return id;
};
const saved = async () => {
  await p
    .locator('.studio-topbar')
    .getByText('Saved', { exact: true })
    .waitFor();
  await wait();
};

const saveDesign = async () => {
  await p.locator('.studio-topbar').getByText('Saved', { exact: true }).waitFor();
  await wait(500);
};
const popup = p.locator('dialog.canvas-equation');
const math = popup.locator('math-field');
const complete = async (label = 'Done') => {
  await btn(label, popup).click();
  await popup.waitFor({ state: 'hidden' });
  await wait(180);
};
const input = frame.getByLabel('Edit text on canvas');
const tokens = frame.locator('main [data-inline-equation]');
const checkSource = async (expected) =>
  assert.equal(await math.evaluate((el) => el.getValue('latex')), expected);
const source = async (latex) => {
  await popup.getByText('LaTeX source', { exact: true }).click();
  await popup.getByLabel('LaTeX source', { exact: true }).fill(latex);
};
try {
  const id = await start();
  const target = frame
    .locator('main p[data-template-key]')
    .filter({ hasText: /\w{5}/ })
    .first();
  await target.scrollIntoViewIfNeeded();
  await wait();
  await target.dblclick({ position: { x: 10, y: 10 } });
  assert.ok(
    await input.evaluate(
      (el) =>
        el.ownerDocument.getSelection().anchorOffset < el.textContent.length,
    ),
  );
  await input.fill('Before and after.');
  await input.evaluate((el) =>
    el.ownerDocument
      .getSelection()
      .setBaseAndExtent(el.firstChild, 7, el.firstChild, 7),
  );
  await btn('Insert inline equation').click();
  await math.waitFor();
  await p.keyboard.type('x');
  await checkSource('x');
  await shot('inline', popup);
  await complete('Insert');
  await p.keyboard.type(' then ');
  await p.keyboard.press('Alt+=');
  await math.waitFor();
  await p.keyboard.type('x');
  await p.keyboard.press('Control+Enter');
  await popup.waitFor({ state: 'hidden' });
  await shot('sentence', p.locator('.quick-input'));
  await btn('Done', p.locator('.quick-input')).click();
  await tokens.nth(1).waitFor();
  assert.equal(await tokens.count(), 2);
  const sentence = frame
    .locator('main p[data-template-key]')
    .filter({ hasText: 'Before' })
    .first();
  const prose = () =>
    sentence.evaluate((el) => {
      const copy = el.cloneNode(true);
      copy
        .querySelectorAll('[data-inline-equation]')
        .forEach((e) => e.replaceWith('|'));
      return copy.textContent;
    });
  assert.equal(await prose(), 'Before | then |and after.');
  await tokens.nth(1).locator('math').click();
  await btn('Delete equation').waitFor();
  assert.equal(await tokens.nth(1).getAttribute('data-equation-selected'), '');
  await p.keyboard.press('Delete');
  await tokens.nth(1).waitFor({ state: 'detached' });
  assert.equal(await prose(), 'Before | then and after.');
  await p.keyboard.press('Control+z');
  await tokens.nth(1).waitFor();
  assert.equal(await prose(), 'Before | then |and after.');
  await sentence.dblclick({ position: { x: 8, y: 6 } });
  await input.waitFor();
  const editingTokens = input.locator('[data-inline-equation]');
  await editingTokens.first().click();
  assert.equal(
    await editingTokens.first().getAttribute('data-equation-selected'),
    '',
  );
  await p.keyboard.press('Backspace');
  assert.equal(await prose(), 'Before  then |and after.');
  await p.keyboard.press('Control+z');
  await editingTokens.first().click();
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('Backspace');
  assert.equal(await prose(), 'Before  then |and after.');
  await p.keyboard.press('Control+z');
  await editingTokens.last().click();
  await p.keyboard.press('ArrowLeft');
  await p.keyboard.press('Delete');
  assert.equal(await prose(), 'Before | then and after.');
  await input.press('Escape');
  await tokens.nth(1).waitFor();
  console.log(
    'Passed equation selection, standalone Delete, adjacent caret deletion, undo and cancel.',
  );
  await tokens.nth(1).locator('math').dblclick();
  await math.waitFor();
  await checkSource('x');
  await source('\\frac{1}{2}');
  await complete();
  await tokens.nth(1).locator('mfrac').waitFor();
  assert.equal(await tokens.first().locator('mfrac').count(), 0);
  assert.equal(await prose(), 'Before | then |and after.');
  await tokens.first().dblclick();
  await math.waitFor();
  await source('z');
  await complete('Cancel');
  assert.equal(await tokens.first().locator('annotation').textContent(), 'x');
  await saveDesign();
  console.log(
    'Passed caret insertion, repeated formulas, Alt+=, double-click and cancel.',
  );
  await p.reload();
  await btn('Edit').click();
  await tokens.nth(1).locator('mfrac').waitFor();
  await btn('Reusable blocks').waitFor();
  await btn('Insert element').click();
  const menu = p.locator('.studio-insert-popover');
  await btn('On page', menu).click();
  await btn('LaTeX equation', menu).click();
  await saved();
  const block = frame.locator('.media-equation').last();
  await block.locator('.equation-placeholder').dblclick();
  await math.waitFor();
  await p.keyboard.type('a+b');
  await complete();
  await block.locator('.equation-render math').waitFor();
  await saved();
  await block.locator('math').dblclick();
  await math.waitFor();
  await checkSource('a+b');
  await source('\\sqrt{y}');
  await complete();
  await block.locator('msqrt').waitFor();
  await saved();
  console.log('Passed standalone insertion and re-editing.');
  await btn('Insert element').click();
  await btn('On page', menu).click();
  await btn('Text', menu).click();
  await saved();
  const paragraph = frame.locator('.media-text [data-node-text="body"]').last();
  await paragraph.dblclick();
  await input.fill('Use y here');
  await input.evaluate((el) =>
    el.ownerDocument
      .getSelection()
      .setBaseAndExtent(el.firstChild, 0, el.firstChild, 3),
  );
  await input.press('Control+b');
  await input.locator('[data-word-style]').waitFor();
  await input.evaluate((el) =>
    el.ownerDocument
      .getSelection()
      .setBaseAndExtent(el.lastChild, 1, el.lastChild, 2),
  );
  await btn('Insert inline equation').click();
  await math.waitFor();
  await checkSource('y');
  await source('y^2');
  await complete('Insert');
  await input.locator('[data-inline-equation]').dblclick();
  await math.waitFor();
  await source('z^2');
  await complete();
  await input.press('Control+Enter');
  await paragraph.locator('msup').waitFor();
  assert.equal(
    await paragraph.locator('[data-word-style]').textContent(),
    'Use',
  );
  await paragraph.locator('math').dblclick();
  await math.waitFor();
  await source('\\alpha + 1');
  await complete();
  await saveDesign();
  await p.reload();
  await paragraph.locator('math').waitFor();
  assert.equal(
    await paragraph.locator('[data-word-style]').textContent(),
    'Use',
  );
  assert.equal(
    await paragraph.locator('annotation').textContent(),
    '\\alpha + 1',
  );
  console.log(
    'Passed selection replacement, editing directly in the paragraph, and persistence for a native text block.',
  );
  await openProjectDownloads(p, origin, id);
  await btn('Portable website').click();
  const download = p.waitForEvent('download', { timeout: 50000 });
  await btn('Download website ZIP').click();
  const file = await download;
  await file.saveAs(path.join(dir, 'website.zip'));
  assert.deepEqual(errors, []);
  const site = path.join(dir, 'export');
  await extractZip(path.join(dir, 'website.zip'), site);
  const html = await readFile(path.join(site, 'index.html'), 'utf8');
  assert.equal((html.match(/data-inline-equation/g) || []).length, 3);
  assert.equal((html.match(/<math /g) || []).length, 4);
  assert.ok(html.includes('<mfrac>') && html.includes('<msqrt>'));
  assert.doesNotMatch(html, /<math-field|canvas-equation/);
  console.log(
    'Passed portable export with three inline equations and a standalone root.',
  );
} catch (e) {
  console.log(
    (
      await p
        .locator('body')
        .innerText()
        .catch(() => '')
    ).slice(-380),
  );
  await p.screenshot({ path: path.join(dir, 'failure.png') });
  throw e;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
