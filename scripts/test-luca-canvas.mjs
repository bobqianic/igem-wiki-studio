import assert from 'node:assert/strict';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { build } from 'vite';
import { common } from './build-options.mjs';
import { localEditor } from './preview-studio.mjs';
import { temporaryWorkspace } from './test-scratch.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
import { readFile, writeFile } from 'node:fs/promises';
const dir = await temporaryWorkspace('luca-canvas');
const buildResult = await build({
  ...common,
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    write: false,
    lib: {
      entry: 'scripts/luca-canvas-probe.mjs',
      name: 'LucaChecks',
      formats: ['iife'],
    },
  },
});
const code = [buildResult]
  .flat()
  .flatMap((x) => x.output)
  .find((o) => o.type === 'chunk' && o.isEntry).code;
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const { api, project } = studioFixture(origin);
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  headless: true,
});
const report = [];
// Split the slow geometric checks between desktop and compact runs in CI.
const compact = process.argv.includes('--phone');
try {
  const { teamTemplates } = await api('projects');
  const id = await project(teamTemplates.find((t) => t.name === 'Luca').id);
  const data = Object.fromEntries(
    (await api('content', undefined, id)).rows.map((r) => [r.id, r]),
  );
  const pages = JSON.parse(
    await readFile('app/luca-template.json', 'utf8'),
  ).pages;
  assert.equal(pages.length, 15);
  const tab = await browser.newPage({ viewport: { width: 1440, height: 930 } });
  const errors = [];
  const edits = [];
  tab.on('pageerror', (e) => {
    console.error('page', e.message.slice(0, 160));
    errors.push(e.message);
  });
  await tab.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  tab.setDefaultTimeout(15000);
  await tab.goto(origin + '/?studio=1&design=1&project=' + id);
  await tab.evaluate(code);
  const frame = tab.frameLocator('iframe[title="Website canvas"]');
  for (const { slug, title } of pages) {
    if (slug !== 'home') {
      await tab.locator('.nb-pages').click();
      await tab.getByRole('option', { name: title, exact: true }).click();
    }
    await frame
      .locator(
        'html[data-studio-layout] [data-page-css="' +
          slug +
          '"] [data-layer-kind="text"]',
      )
      .first()
      .waitFor({ state: 'attached' });
    await tab.locator('.unified-rail .studio-insert-button').first().waitFor();
    await tab.waitForTimeout(280);
    await frame
      .locator('body')
      .evaluate((el) => el.ownerDocument.fonts.ready.then(() => true));
    const result = await tab.evaluate(
      ([data, slug, geometry]) => window.LucaChecks.probe(data, slug, geometry),
      [data, slug, !compact],
    );
    edits.push(...result.edits);
    delete result.edits;
    report.push(result);
    assert.equal(result.totals.nav, 15);
    if (slug === 'human-practices') {
      assert.equal(result.totals.summary, 36);
      assert.equal(result.totals.body, 36);
    }
    console.log(
      slug,
      JSON.stringify(result.totals),
      result.fields,
      'issues',
      JSON.stringify(
        Object.fromEntries(
          Object.entries(result.problems).map(([k, v]) => [k, v.length]),
        ),
      ),
    );
    await tab.locator('.nb-bar .nb-size').click();
    await tab.getByRole('option', { name: /Phone/ }).click();
    await tab.waitForFunction(
      () =>
        document.querySelector('iframe[title="Website canvas"]').contentWindow
          .innerWidth === 390,
    );
    await tab.waitForTimeout(160);
    const phone = await tab.evaluate(
      ([data, slug, geometry]) => window.LucaChecks.probe(data, slug, geometry),
      [data, slug, compact],
    );
    assert.deepEqual(phone.totals, result.totals);
    edits.push(...phone.edits);
    delete phone.edits;
    report.push(phone);
    console.log(slug, 'phone', JSON.stringify(Object.keys(phone.problems)));
    await writeFile(
      compact ? 'work/luca-compact.json' : 'work/luca-audit.json',
      JSON.stringify(report, null, 2),
    );
    await tab.locator('.nb-bar .nb-size').click();
    await tab.getByRole('option', { name: /Desktop/ }).click();
    await tab.waitForFunction(
      () =>
        document.querySelector('iframe[title="Website canvas"]').contentWindow
          .innerWidth > 760,
    );
  }
  assert.deepEqual(errors, []);
  const { design, version } = await api('template-design', undefined, id);
  await api(
    'template-design',
    {
      action: 'save',
      version,
      design: { ...design, rules: edits },
    },
    id,
  );
  const stored = await api('template-design', undefined, id);
  assert.deepEqual(stored.design.rules, edits);
  console.log('Verified', edits.length, 'saved elements');
  console.log('Checked', report.length, 'page layouts');
  assert.equal(
    report.filter((r) => Object.keys(r.problems).length > 0).length,
    0,
  );
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
