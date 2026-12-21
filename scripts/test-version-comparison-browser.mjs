import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';

const dir = await mkdtemp(path.resolve('work/revisions-'));
console.log(dir);
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : 'chromium',
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1366, height: 860 } });
page.setDefaultTimeout(8000);
const errors = [],
  writes = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('request', (r) => {
  if (r.url().includes('/api/template-design') && r.method() === 'POST') {
    const action = r.postDataJSON().action;
    if (action !== 'revision') writes.push(action);
  }
});
const btn = (name, root = page) =>
  root.getByRole('button', { name, exact: true });
try {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  const f = studioFixture(origin);
  const id = await f.project('regelerate');
  const request = (data) => f.api('template-design', data, id);
  const initial = await request();

  const api = await f.link(id, 'standard');
  const { tree } = await api.call('get_template_structure', { page: 'home' });
  const target = tree.find((t) => t.text?.includes('A gel made')).key;
  const caption = tree.find(
    (t) => t.tag === 'p' && t.text && t.region === 'main' && t.key !== target,
  ).key;
  const rule = (key, text, color) => ({
    scope: 'home',
    target: key,
    text,
    style: { color },
  });
  const save = (state, design) =>
    request({ action: 'save', version: state.version, design });
  const before = await save(initial, {
    ...initial.design,
    theme: { accent: '#684010' },
    rules: [
      rule(target, 'A gel made from proteins.', '#124050'),
      rule(caption, 'The original paragraph.', '#24393a'),
    ],
    components: [
      {
        id: 'banner',
        name: 'Callout',
        blocks: [
          { id: 'title', kind: 'heading', text: 'Shared title' },
          { id: 'copy', kind: 'text', text: 'Keep this' },
        ],
      },
    ],
    placements: [
      {
        id: 'instance',
        scope: 'home',
        component: 'banner',
        slot: 'end',
        overrides: { title: { text: 'First callout' } },
      },
    ],
  });
  const after = await save(before, {
    ...before.design,
    theme: { accent: '#12544f' },
    rules: [
      rule(target, 'A gel made from fibres.', '#814e24'),
      rule(caption, 'The next paragraph.', '#283536'),
    ],
    placements: [
      {
        ...before.design.placements[0],
        overrides: { title: { text: 'Second callout' } },
      },
    ],
  });
  const latest = await save(after, {
    ...after.design,
    theme: { ...after.design.theme, weight: 700 },
    rules: [
      after.design.rules[0],
      rule(caption, 'Keep this latest paragraph.', '#145768'),
    ],
    components: [
      {
        ...after.design.components[0],
        blocks: [
          after.design.components[0].blocks[0],
          { id: 'copy', kind: 'text', text: 'New linked text' },
        ],
      },
    ],
  });
  await page.goto(origin + '/?studio=1&project=' + id + '&design=1');
  await btn('History').click();
  const dialog = page.getByRole('dialog', { name: 'Compare versions' });
  const shot = (name) =>
    page.screenshot({ path: path.join(dir, name + '.png') });
  const open = async () => {
    await btn('Compare versions').click();
    await dialog.waitFor();
  };
  const pick = async (side, n) => {
    await dialog.getByRole('combobox', { name: side + ' revision' }).click();
    await dialog
      .getByRole('option', { name: new RegExp('Revision ' + n + '\\b') })
      .click();
    await page.waitForTimeout(250);
  };
  const left = dialog.frameLocator('iframe[title="Left version"]');
  const right = dialog.frameLocator('iframe[title="Right version"]');
  await page.locator('.ds-revision').first().click();
  await btn(
    'Compare versions',
    page.getByRole('dialog', { name: 'Version preview' }),
  ).click();
  await dialog.waitFor();
  await dialog.getByRole('combobox', { name: 'Comparison width' }).click();
  await dialog.getByRole('option', { name: 'Phone' }).click();
  await dialog.getByRole('combobox', { name: 'Comparison page' }).click();
  await dialog.getByRole('option', { name: 'Design', exact: true }).click();
  await left.locator('[data-page-css="design"]').first().waitFor();
  await right.locator('[data-page-css="design"]').first().waitFor();
  await btn('Back to history', dialog).click();
  const focused = async () => {
    await page.waitForTimeout(380);
    for (const frame of [left, right]) {
      const visible = await frame
        .locator('[data-ds-change="focus"]')
        .first()
        .evaluate((el) => {
          const rect = el.getBoundingClientRect();
          const d = el.ownerDocument;
          return [
            rect.top,
            rect.bottom,
            d.documentElement.clientHeight,
            d.defaultView.scrollY,
            d.documentElement.scrollHeight,
            d.defaultView.getComputedStyle(d.documentElement).scrollBehavior,
          ];
        });
      assert(
        visible[0] < visible[2] && visible[1] > 0,
        'Focused element outside comparison viewport: ' + visible.join(','),
      );
    }
  };
  await open();
  await pick('Left', before.version);
  await pick('Right', after.version);
  const h1 = left
    .getByText(before.design.rules[0].text, { exact: true })
    .first();
  await h1.waitFor();
  await right
    .getByText(after.design.rules[0].text, { exact: true })
    .first()
    .waitFor();
  await h1.click();
  await dialog.getByText('proteins', { exact: true }).first().waitFor();
  await dialog.getByText('fibres', { exact: true }).first().waitFor();
  await btn('Use left', dialog).click();
  await focused();
  await shot('compare');
  const progress = (frame) =>
    frame.locator('body').evaluate((el) => {
      const root = el.ownerDocument.scrollingElement;
      return root.scrollTop / (root.scrollHeight - root.clientHeight);
    });
  await left.locator('body').evaluate((el) => {
    const root = el.ownerDocument.scrollingElement;
    root.scrollTo({ top: 650, behavior: 'instant' });
  });
  await page.waitForTimeout(200);
  assert((await progress(left)) > 0.02);
  assert(
    Math.abs((await progress(left)) - (await progress(right))) < 0.01,
    'scroll sync',
  );
  const paragraph = dialog
    .locator('.vc-item')
    .filter({ hasText: 'The original paragraph.' });
  await paragraph.click();
  await btn('Use right', dialog).click();
  await btn('Review restore (2)', dialog).click();
  await right
    .getByText(after.design.rules[1].text, { exact: true })
    .first()
    .waitFor();
  await btn('Back to comparison', dialog).click();
  await paragraph.click();
  await btn('Use right', dialog).click();
  await dialog
    .locator('.vc-item')
    .filter({ hasText: 'Callout' })
    .first()
    .click();
  await btn('Use left', dialog).click();

  await page.waitForTimeout(700);
  assert.deepEqual(writes, []);
  assert.deepEqual(await request(), latest);
  for (const [width, height] of [
    [390, 740],
    [320, 568],
    [855, 560],
    [1160, 720],
    [1366, 860],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(220);
    assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    for (const box of await dialog.getByRole('combobox').all()) {
      const r = await box.boundingBox();
      assert(
        r.width > 55 && r.x + r.width <= width + 1,
        'picker must remain readable',
      );
    }
    await focused();
    if (width === 390) await shot('compact');
  }
  await btn('Review restore (2)', dialog).click();
  await btn('Restore selected', dialog).waitFor();
  await right
    .getByText(before.design.rules[0].text, { exact: true })
    .first()
    .waitFor();
  await left
    .getByText(latest.design.rules[1].text, { exact: true })
    .first()
    .waitFor();
  await right
    .getByText(latest.design.rules[1].text, { exact: true })
    .first()
    .waitFor();
  await focused();
  await shot('review');
  assert.deepEqual(writes, []);
  await btn('Restore selected', dialog).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForTimeout(850);
  const final = await request();
  assert.deepEqual(writes, ['save']);
  assert.equal(final.version, latest.version + 1);
  assert.deepEqual(final.design, {
    ...latest.design,
    rules: [before.design.rules[0], latest.design.rules[1]],
    placements: before.design.placements,
  });
  console.log(
    'PASS: two historical revisions, word highlights, two restored elements, one write, unrelated and more recent edits kept.',
  );
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(950);
  const undone = await request();
  assert.deepEqual(undone.design, latest.design);
  await open();
  await dialog.locator('.vc-row').first().getByRole('button').first().click();
  await btn('Use left', dialog).click();
  await btn('Review restore (1)', dialog).click();
  const remote = await save(undone, {
    ...undone.design,
    theme: { accent: '#248278' },
  });
  await dialog.getByText(/The design changed/).waitFor();
  assert(await btn('Restore selected', dialog).isDisabled());
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.deepEqual(await request(), remote);
  console.log('PASS: one-step undo and stale restore blocked.');

  assert.deepEqual(errors, []);
} catch (e) {
  await page.screenshot({ path: path.join(dir, 'failure.png') });
  console.log(
    errors,
    writes,
    (await page.locator('body').innerText()).slice(-500),
  );
  throw e;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
