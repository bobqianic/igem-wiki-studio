import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localEditor } from '../scripts/preview-studio.mjs';
await mkdir('work', { recursive: true });
const dir = await mkdtemp(path.resolve('work/element-ui-'));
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
const heading = frame.locator('main h1[data-template-key]').first();
const saved = async () => {
  await p
    .locator('.studio-topbar')
    .getByText('Saved', { exact: true })
    .waitFor();
  await wait();
};
try {
  const popup = p.locator('.studio-insert-popover');
  const menu = async () => {
    const trigger = btn('Insert element');
    await trigger.waitFor();
    assert.equal(await trigger.count(), 1);
    await trigger.click();
    await popup.waitFor();
    assert.equal(await popup.locator('.studio-insert-grid button').count(), 14);
  };
  const summary = (label, root = panel) =>
    root.locator('summary:visible').filter({ hasText: label }).first();
  const inspect = async (label) => {
    await shot(label);
    console.log('Checked', label);
  };
  await start();
  await inspect('overview');
  await heading.click({ position: { x: 13, y: 20 } });
  await role('textbox', 'Text', panel).waitFor();
  await inspect('heading');
  const groups = panel.locator(
    '.ds-scroll fieldset > details > summary:visible',
  );
  assert.deepEqual(
    (await groups.allTextContents()).map((x) => x.trim()),
    [
      'Content',
      'Typography',
      'Colors',
      'Layout & spacing',
      'Advanced settings',
    ],
  );
  assert.equal(await panel.getByTitle('Move earlier').isVisible(), false);
  await summary('Advanced settings').click();
  await panel.getByTitle('Move earlier').waitFor();
  await panel.getByRole('combobox', { name: 'Effect', exact: true }).waitFor();
  await inspect('advanced');
  await summary('Advanced settings').click();
  await btn('Back to properties').click();
  await menu();
  assert.equal(await btn('In section', popup).isDisabled(), true);
  await shot('menu', popup);
  await btn('Text', popup).click();
  await wait(1100);
  await inspect('inserted');
  const body = role('textbox', 'Body', panel);
  await body.waitFor();
  assert.equal(await body.inputValue(), 'Your text here');
  const sentence = 'Explore our project and meet the team.';
  await body.fill(sentence);
  await body.blur();
  await frame.getByText(sentence, { exact: true }).first().waitFor();
  await saved();
  await body.waitFor();
  await inspect('text');
  const advanced = summary('Advanced settings');
  await advanced.click();
  await panel.getByLabel('Layer name', { exact: true }).waitFor();
  await summary('Animation & template overrides').click();
  await panel.getByRole('combobox', { name: 'Effect', exact: true }).waitFor();
  await advanced.click();
  await p.reload();
  await frame.getByText(sentence, { exact: true }).first().waitFor();
  if (!(await btn('Insert element').isVisible())) await btn('Edit').click();
  await frame.getByText(sentence, { exact: true }).first().click();
  await body.waitFor();
  assert.equal(await body.inputValue(), sentence);
  await btn('Layers').click();
  await inspect('layers');
  const rows = panel.locator('.studio-layer-name');
  const layers = await rows.allTextContents();
  assert.ok(
    layers.findIndex((x) => x.trim() === 'Text') >= 0 &&
      layers.findIndex((x) => x.trim() === 'Text') <
        layers.findIndex((x) => x.trim() === 'Footer'),
    JSON.stringify(layers),
  );
  await menu();
  await btn('On page', popup).click();
  await btn('Frame', popup).click();
  await wait(1000);
  await inspect('frame');
  const activeLayer = frame.locator('[data-layer-id][data-pin-active]');
  await activeLayer.first().waitFor({ state: 'attached' });
  const parentId = await activeLayer.first().getAttribute('data-layer-id');
  await menu();
  await btn('In section', popup).click();
  await shot('nested', popup);
  await btn('Image', popup).click();
  await wait(900);
  await inspect('image');
  await role('textbox', 'Source URL', panel).waitFor();
  await frame
    .locator(
      '[data-layer-id="' + parentId + '"] [data-layer-id][data-pin-active]',
    )
    .first()
    .waitFor({ state: 'attached' });
  assert.ok(!(await panel.innerText()).includes('GLB'));
  await saved();
  await wait();
  await menu();
  await btn('On page', popup).click();
  await btn('Button', popup).click();
  await wait(950);
  await inspect('button');
  await summary('Button link').waitFor();
  await saved();
  await summary('Button link').waitFor();
  await inspect('button-edit');
  const buttonLabel = role('textbox', 'Page link button label', panel);
  await buttonLabel.fill('Visit the gallery');
  await buttonLabel.blur();
  await frame.getByText('Visit the gallery', { exact: true }).first().waitFor();
  await saved();
  await p.setViewportSize({ width: 360, height: 640 });
  await wait(450);
  if (!(await btn('Insert element').isVisible()))
    await btn('Toggle panel').click();
  await menu();
  assert.ok(
    await popup.evaluate(
      (el) =>
        el.getBoundingClientRect().x >= 0 &&
        el.getBoundingClientRect().right <= innerWidth + 1 &&
        el.scrollWidth <= el.clientWidth + 1,
    ),
  );
  await shot('phone-menu', popup);
  await btn('On page', popup).click();
  await btn('Shape', popup).click();
  await panel.getByRole('group', { name: 'Shape type', exact: true }).waitFor();
  await saved();
  await inspect('phone');
  assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await p.setViewportSize({ width: 1320, height: 900 });
  await menu();
  await btn('On page', popup).click();
  await btn('Custom HTML', popup).click();
  await summary('Code').waitFor();
  await saved();
  await inspect('custom-html');
  await btn('Back to properties').click();
  await btn('Reusable blocks').waitFor();
  await heading.click({ position: { x: 13, y: 20 } });
  await menu();
  await btn('In section', popup).click();
  await btn('Text', popup).click();
  await body.waitFor();
  await saved();
  const firstSection = await heading.evaluate(
    (h) => h.closest('[data-layer-id]').dataset.layerId,
  );
  await frame
    .locator(
      '[data-layer-id="' + firstSection + '"] [data-layer-id][data-pin-active]',
    )
    .first()
    .waitFor({ state: 'attached' });
  await body.fill('Inside an existing template section');
  await body.blur();
  await saved();
  await frame
    .getByText('Inside an existing template section', { exact: true })
    .first()
    .waitFor();

  assert.deepEqual(errors, []);
  console.log(
    'Element properties, insert, edit, save, reload and nested insertion passed.',
  );
} catch (e) {
  console.error(e);
  await p.screenshot({ path: path.join(dir, 'failure.png') });
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
