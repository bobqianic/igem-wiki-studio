import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from '../scripts/preview-studio.mjs';
await mkdir('work', { recursive: true });
const dir = await mkdtemp(path.resolve('work/shape-ui-'));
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
  await btn('Shape', menu).click();
  const gallery = role('group', 'Shape type', panel);
  await gallery.waitFor();
  await saved();
  await shot('shape');
  const shape = frame.locator('svg[role="img"][aria-label="rectangle"]').last();
  await shape.waitFor();
  assert.equal(await gallery.getByRole('button').count(), 6);
  assert.equal(
    await btn('Rectangle', gallery).getAttribute('aria-pressed'),
    'true',
  );
  const outline = role('switch', 'Outline', panel);
  assert.ok(
    await outline.evaluate(
      (el) =>
        !['transparent', 'rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)'].includes(
          getComputedStyle(el).backgroundColor,
        ),
    ),
  );
  await outline.click();
  const corners = role('spinbutton', 'Corners', panel);
  await corners.fill('22');
  await corners.press('Enter');
  await saved();
  assert.equal(await shape.locator('rect').getAttribute('rx'), '22');
  await shot('outline');
  const paint = panel.getByRole('button', { name: /^Fill: #/ }).first();
  await paint.click();
  const hex = role('textbox', 'Fill hex code');
  await hex.fill('#287365');
  await hex.press('Enter');
  await p.keyboard.press('Escape');
  await saved();
  assert.equal(
    (await shape.locator('g').getAttribute('fill')).toLowerCase(),
    '#287365',
  );
  for (const kind of ['Triangle', 'Diamond', 'Ellipse', 'Arrow', 'Line']) {
    await btn(kind, gallery).click();
    await frame
      .locator('svg[role="img"][aria-label="' + kind.toLowerCase() + '"]')
      .last()
      .waitFor();
    assert.equal(await btn(kind, gallery).getAttribute('aria-pressed'), 'true');
  }
  await shot('line');
  assert.equal(await corners.count(), 0);
  assert.equal(await outline.count(), 0);
  assert.equal(await paint.count(), 0);
  await role('slider', 'Thickness slider', panel).press('End');
  await saved();
  const stroke = frame
    .locator('svg[role="img"][aria-label="line"] path')
    .last();
  assert.equal(await stroke.getAttribute('stroke-width'), '20');
  await p.reload();
  // Horizontal lines have zero geometric height. Inspect the SVG viewport and painted stroke.
  await frame.locator('svg[role="img"][aria-label="line"]').last().waitFor();
  assert.ok(
    await stroke.evaluate(
      (el) => el.getTotalLength() > 0 && getComputedStyle(el).stroke !== 'none',
    ),
  );
  assert.equal(await stroke.getAttribute('stroke-width'), '20');
  assert.deepEqual(errors, []);
  console.log(
    'Passed shape gallery, six live geometries, outline, rounding, color, stroke and persistence.',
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
