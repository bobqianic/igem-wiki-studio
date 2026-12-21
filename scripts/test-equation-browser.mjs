import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from '../scripts/preview-studio.mjs';
await mkdir('work', { recursive: true });
const dir = await mkdtemp(path.resolve('work/equation-ui-'));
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

try {
  await start();
  await wait(450);
  const menu = p.locator('.studio-insert-popover');
  await btn('Insert element').click();
  await btn('On page', menu).click();
  await btn('LaTeX equation', menu).click();
  const field = panel.locator('math-field');
  const checkWidth = async () => {
    // Include focus rings inside the panel gutters. Check the visible control bounds.
    assert.ok(
      await panel.evaluate((el) => {
        const bounds = el.getBoundingClientRect();
        return (
          el.scrollWidth <= el.clientWidth + 1 &&
          [
            ...el.querySelectorAll(
              '.equation-editor :is(button,input,math-field,textarea)',
            ),
          ].every((control) => {
            const rect = control.getBoundingClientRect();
            return (
              !rect.width ||
              (rect.left >= bounds.left && rect.right <= bounds.right)
            );
          })
        );
      }),
    );
  };
  const raw = panel.getByLabel('LaTeX source', { exact: true });
  const value = () => field.evaluate((el) => el.getValue('latex'));
  const equation = frame.locator('.equation-render math').last();
  await field.waitFor();
  await saved();
  await shot('empty');
  assert.equal(await value(), '');
  assert.equal(await panel.locator('.equation-editor button math').count(), 16);
  await checkWidth();
  await field.click();
  // No wait here. Even the first key after pointer release must reach the field.
  await p.keyboard.type('a+b');
  assert.equal(await value(), 'a+b');
  await btn('Fraction', panel).click();
  await wait();
  await shot('fraction');
  await p.keyboard.type('x');
  await p.keyboard.press('Tab');
  await p.keyboard.type('2');
  await wait();
  await shot('equation');
  await panel.getByText('LaTeX source', { exact: true }).click();
  assert.match(await raw.inputValue(), /a\+b\\frac\{x\}\{2\}/);
  await equation.locator('mfrac').waitFor();
  await raw.fill('$$x+1$$');
  await raw.blur();
  assert.equal(await value(), 'x+1');
  await field.click();
  await p.keyboard.press('Control+a');
  await btn('Root', panel).click();
  await wait();
  assert.match(await raw.inputValue(), /\\sqrt\{x\+1\}/);
  await p.keyboard.press('End');
  await btn('Matrix', panel).click();
  await wait();
  assert.match(await raw.inputValue(), /\\begin\{pmatrix\}/);
  assert.ok(!(await raw.inputValue()).includes('placeholder'));
  assert.equal(await frame.locator('.equation-error').count(), 0);
  await shot('matrix');
  await raw.fill('1+');
  await field.click();
  await p.keyboard.press('End');
  await btn('Pi', panel).click();
  assert.match(await raw.inputValue(), /1\+\\pi/);
  await raw.fill('\\frac{');
  await frame.locator('.equation-error').first().waitFor();
  await raw.fill('\\frac{x^2}{1+y}');
  await panel.getByLabel('Caption (optional)').fill('Equation caption');
  await field.click();
  await saved();
  await shot('source');
  await p.setViewportSize({ width: 375, height: 810 });
  await wait();
  await shot('narrow');
  await checkWidth();
  await p.setViewportSize({ width: 1320, height: 900 });
  await p.reload();
  await equation.locator('mfrac').waitFor();
  await frame.getByText('Equation caption', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'Passed inline math, selection, matrix, LaTeX, caption, save and reload.',
  );
} catch (e) {
  console.log((await panel.innerText().catch(() => '')).slice(-400));
  await p.screenshot({ path: path.join(dir, 'failure.png') });
  throw e;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
