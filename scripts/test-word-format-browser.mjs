import { openProjectDownloads } from './open-project-downloads.mjs';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { extractZip } from '../upload-helper/files.mjs';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from '../scripts/preview-studio.mjs';
await mkdir('work', { recursive: true });
const dir = await mkdtemp(path.resolve('work/word-ui-'));
console.log('Fixture:', dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ channel: process.platform==='win32'?'msedge':undefined, headless: true });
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
const input = frame.getByRole('textbox', { name: 'Edit text on canvas' });
const bar = p.locator('.quick-input');
const sentence = 'Alpha bright omega.';
const word = 'bright';
const selected = async () =>
  input.evaluate((el) => el.ownerDocument.getSelection().toString());
async function selectWord() {
  await input.focus();
  await p.keyboard.press('Home');
  for (let i = 0; i < 6; i++) await p.keyboard.press('ArrowRight');
  for (let i = 0; i < 6; i++) await p.keyboard.press('Shift+ArrowRight');
  assert.equal(await selected(), word);
}
const inspect = async (el) =>
  el.evaluate((root) => {
    const run = root.querySelector('[data-word-style]');
    if (!run) return {};
    const style = root.ownerDocument.defaultView.getComputedStyle(run);
    return {
      text: root.textContent,
      word: run.textContent,
      color: style.color,
      font: style.fontFamily,
      size: style.fontSize,
      weight: style.fontWeight,
      italic: style.fontStyle,
      underline: style.textDecorationLine,
      start: root.firstChild.textContent,
      end: root.lastChild.textContent,
    };
  });
const expected = {
  text: sentence,
  word,
  color: 'rgb(18, 91, 205)',
  font: 'Georgia, serif',
  size: '29px',
  weight: '700',
  italic: 'italic',
  underline: 'underline',
  start: 'Alpha ',
  end: ' omega.',
};
try {
  const id = await start();
  const target = frame
    .locator('main p[data-template-key]')
    .filter({ hasText: /Our starting point/ })
    .first();
  await target.scrollIntoViewIfNeeded();
  await wait();
  await target.dblclick({ position: { x: 10, y: 10 } });
  await input.waitFor();
  assert.equal(await target.getAttribute('contenteditable'), 'plaintext-only');
  assert.equal(await bar.locator('textarea, [contenteditable]').count(), 0);
  assert.equal(
    await panel.locator('textarea[aria-label="Text"]:visible').count(),
    0,
  );
  await input.fill(sentence);
  await selectWord();
  await btn('Bold', bar).click();
  assert.equal(await selected(), word);
  await p.keyboard.press('Control+i');
  await p.keyboard.press('Control+u');
  await bar.getByLabel('Font family').click();
  await p
    .getByRole('listbox', { name: 'Font family' })
    .getByRole('option', { name: 'Georgia', exact: true })
    .click();
  const size = bar.getByLabel('Font size');
  await size.fill('29');
  await size.press('Enter');
  await bar.getByLabel('Text color').fill('#125bcd');
  await wait();
  assert.deepEqual(await inspect(input), expected);
  await shot('styled', p);
  await btn('Clear formatting', bar).click();
  assert.equal(await input.locator('[data-word-style]').count(), 0);
  await p.keyboard.press('Control+z');
  assert.deepEqual(await inspect(input), expected);
  await p.keyboard.press('Control+y');
  assert.equal(await input.locator('[data-word-style]').count(), 0);
  await p.keyboard.press('Control+z');
  await btn('Done', bar).click();
  const para = frame
    .locator('p[data-template-key]')
    .filter({ hasText: sentence })
    .first();
  await para.locator('[data-word-style]').waitFor();
  assert.deepEqual(await inspect(para), expected);
  await para.locator('[data-word-style]').dblclick();
  await input.locator('[data-word-style]').dblclick();
  assert.equal((await selected()).trim(), word);
  await input.fill('cancel this');
  await input.press('Escape');
  assert.deepEqual(await inspect(para), expected);
  await saveDesign();
  await p.reload();
  await btn('Edit').click();
  await para.locator('[data-word-style]').waitFor();
  assert.deepEqual(await inspect(para), expected);
  console.log(
    'Passed on-page editing, selected font, size, color, emphasis, clear, undo, redo, cancel and reopen.',
  );
  await para.dblclick({ position: { x: 3, y: 8 } });
  await input.press('End');
  await p.keyboard.type(' More');
  await panel.click({ position: { x: 5, y: 5 } });
  await bar.waitFor({ state: 'hidden' });
  await wait();
  assert.equal(await para.textContent(), sentence + ' More');
  assert.equal((await inspect(para)).word, word);
  await saveDesign();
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
  assert.ok(
    html.includes('data-word-style') &&
      html.includes('font-family:Georgia') &&
      html.includes('>bright</span> omega. More'),
  );
  assert.ok(!html.includes('data-editing-text='));
  console.log('Passed portable HTML export of formatted text.');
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
