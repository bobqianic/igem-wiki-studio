import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdtemp } from 'node:fs/promises';
import { chromium } from '../upload-helper/node_modules/playwright/index.mjs';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';

const server = await localEditor(
  0,
  await mkdtemp(path.resolve('work/native-test-')),
);
const origin = 'http://127.0.0.1:' + server.address().port;
const page = 'home';
let browser;
try {
  const studio = studioFixture(origin);
  const id = await studio.project('blank');
  const owner = await studio.link(id, 'standard');
  const { call } = owner;
  const viewer = await studio.link(id, 'readonly', 'home');
  const read = () => call('get_page', { page });
  const version = (p) => ({
    page,
    ifVersion: p.version,
    designVersion: p.designVersion,
  });
  const start = await read();
  assert.match(
    (await call('get_site_overview')).creationPolicy,
    /insert_canvas_elements/,
  );
  assert.equal(owner.schema('add_section').importExternal.default, true);
  assert.equal(owner.schema('update_section').importExternal.default, true);
  assert.equal((await viewer.call('get_editability_report')).pages.length, 1);
  await assert.rejects(
    viewer.call('get_editability_report', { page: 'other' }),
  );
  const art =
    '<svg viewBox="0 0 120 80"><circle cx="10" cy="20" r="6"/><path d="M20 10L50 40Z"/></svg>';
  const { ids, expanded, editability } = await call('insert_canvas_elements', {
    ...version(start),
    elements: [
      { key: 'top', kind: 'header' },
      {
        key: 'brand',
        parent: 'top',
        kind: 'button',
        props: { linkLabel: 'Home', linkTo: '/' },
      },
      {
        key: 'hero',
        kind: 'html',
        props: {
          html: '<section><h1>Welcome</h1><p class="copy">Intro</p><a href="#credits">Go</a></section><section id="credits"><p>Details</p></section>',
          css: '.copy { color: #024; animation: reveal 2s linear; } @keyframes reveal { from { opacity: 0 } to { opacity: 1 } }',
        },
      },
      {
        key: 'art',
        kind: 'svg',
        props: { svg: art },
        animation: { preset: 'rise', trigger: 'load', duration: 2 },
      },
      { key: 'bottom', kind: 'footer' },
      {
        key: 'copy',
        parent: 'bottom',
        kind: 'text',
        props: { body: 'Team footer' },
      },
    ],
    sidebar: {
      links: [
        { target: 'hero', label: 'Introduction' },
        { target: 'art', label: 'Drawing' },
      ],
    },
  });
  assert.equal(expanded.hero.length, 7);
  assert.equal(editability.vectorParts, 2);
  assert.equal(editability.timelineTracks, 2);
  assert.deepEqual(editability.codeDependent, []);
  const first = await read();
  const intro = first.sections.find((n) => n.body === 'Intro');
  const details = first.sections.find((n) => n.body === 'Details');
  assert.equal(intro.textColor, '#002244');
  assert.equal(intro.playback.duration, 2);
  assert(
    first.sections
      .find((n) => n.linkLabel === 'Go')
      .linkTo.endsWith(details.parentId),
  );
  assert.equal(first.sections.find((n) => n.id === ids.top).siteRole, 'header');
  assert.equal(
    first.sections.find((n) => n.id === ids.bottom).siteRole,
    'footer',
  );
  assert.equal(first.pageIndex.enabled, true);
  assert.deepEqual(first.editability, editability);
  await call('update_section', {
    ...version(first),
    id: intro.id,
    changes: { body: 'Edited alone' },
  });
  const edited = await read();
  assert.equal(
    edited.sections.find((n) => n.id === intro.id).body,
    'Edited alone',
  );
  assert.deepEqual(
    edited.sections.find((n) => n.id === details.id),
    details,
  );
  for (const last of [
    { kind: 'html', props: { html: '<form><input></form>' } },
    {
      kind: 'html',
      props: {
        html: '<!doctype html><html><body>Page</body></html>',
        codeReason: 'Whole website',
      },
    },
    { kind: 'footer' },
    { kind: 'header' },
    { kind: 'text', animation: { preset: 'unknown' } },
    { kind: 'svg', props: { svg: '<svg><script/></svg>' } },
  ]) {
    await assert.rejects(
      call('insert_canvas_elements', {
        ...version(edited),
        elements: [
          { key: 'keepOut', kind: 'text' },
          { key: 'bad', ...last },
        ],
      }),
    );
  }
  await assert.rejects(
    call('add_section', {
      page,
      kind: 'image',
      src: 'https://127.0.0.1/asset.png',
    }),
  );
  assert.deepEqual(version(await read()), version(edited));
  const extra = await call('add_section', {
    page,
    kind: 'html',
    html: '<h2>Example</h2><p>Text</p>',
    inside: ids.hero,
  });
  assert.equal(extra.expanded.newObject.length, 3);
  const markup = await read();
  assert.equal(markup.sections.find((n) => n.id === extra.id).kind, 'section');
  assert.equal(
    markup.sections.find((n) => n.title === 'Example').parentId,
    extra.id,
  );
  const widget = await call('add_section', {
    page,
    kind: 'html',
    html: '<canvas></canvas>',
    codeReason: 'Interactive chart',
    inside: ids.hero,
  });
  const report = (await viewer.call('get_editability_report')).pages[0];
  assert.equal(report.codeDependent.length, 1);
  assert.equal(report.codeDependent[0].id, widget.id);
  assert.equal(report.codeDependent[0].reason, 'Interactive chart');
  const later = await call('add_section', { page, heading: 'More content' });
  const order = (await read()).sections
    .filter((n) => !n.parentId)
    .map((n) => n.id);
  assert.equal(order[0], ids.top);
  assert.equal(order.at(-1), ids.bottom);
  assert.equal(order.at(-2), later.id);
  console.log(
    'Native creation, anchors, motion, vector parts, single-object edits, atomic validation and scoped audit passed.',
  );

  await call('create_project', { name: 'Draft example', from: 'blank' });
  const draft = await call('get_website_draft');
  const inDraft = (tool, args, d = draft) =>
    call('edit_website_draft', {
      draft: d.id,
      revision: d.revision,
      tool,
      arguments: args,
    });
  await inDraft('get_editability_report', { page });
  const proposal = await inDraft('add_section', {
    page,
    kind: 'html',
    html: '<h1>Draft heading</h1><p>Draft text</p>',
  });
  assert.equal(proposal.editability.codeDependent.length, 0);
  const current = await call('get_website_draft');
  const created = await inDraft('get_page', { page }, current);
  assert(
    created.sections.some(
      (n) => n.title === 'Draft heading' && n.kind === 'text',
    ),
  );
  assert(!(await read()).sections.some((n) => n.title === 'Draft heading'));
  console.log(
    'New website proposal creates editable objects without changing the original.',
  );

  const chapterSite = await studio.api('projects', {
    action: 'create',
    templateId: 'blank',
    name: 'Chapters',
  });
  const chapters = await studio.link(chapterSite.id, 'standard');
  const nav = await chapters.call('add_section', {
    page,
    kind: 'html',
    html:
      '<header><a href="/">Brand</a><nav><a href="https://example.org/about">About</a></nav></header>' +
      '<nav><a href="#intro">Start</a><a href="#end">End</a></nav>' +
      '<section id="intro"><h2>Start here</h2></section>' +
      '<section id="end"><iframe src="https://player.vimeo.com/video/1234" title="Video"></iframe></section>' +
      '<footer><p>Copyright</p></footer>',
  });
  const index = await chapters.call('get_page', { page });
  assert.equal(index.pageIndex.linkSource, 'menu');
  assert.equal(index.pageIndex.enabled, true);
  assert.equal(index.pageIndex.menus[0].links.length, 2);
  assert.equal(
    index.sections.find((n) => n.linkLabel === 'About').parentId,
    nav.id,
  );
  assert.equal(
    index.sections.find((n) => n.src?.includes('vimeo')).kind,
    'embed',
  );
  assert.equal(index.editability.codeDependent.length, 0);
  const theme = await studio.link(
    await studio.project('regelerate'),
    'standard',
  );
  for (const kind of ['header', 'footer']) {
    await assert.rejects(theme.call('add_section', { page, kind }), /existing/);
  }
  console.log(
    'Native sidebar detection, video embed, navigation, footer order and template protection passed.',
  );

  browser = await chromium.launch({
    channel: process.platform === 'win32' ? 'msedge' : undefined,
    headless: true,
  });
  const tab = await browser.newPage({
    viewport: { width: 1440, height: 850 },
    reducedMotion: 'reduce',
  });
  tab.setDefaultTimeout(12000);
  const errors = [];
  tab.on('pageerror', (e) => errors.push(e.message));
  await tab.goto(origin + '/?studio=1&design=1&project=' + id);
  const canvas = tab.frameLocator('iframe[title="Website canvas"]');
  const layer = (k) => '[data-layer-id="' + k + '"]';
  await canvas
    .locator(layer(intro.id))
    .getByText('Edited alone')
    .first()
    .waitFor();
  await canvas
    .locator(layer(ids.art) + ' [data-vector-id]')
    .first()
    .waitFor({ state: 'attached' });
  assert.equal(
    await canvas.locator(layer(ids.art) + '[data-scroll-track]').count(),
    1,
  );
  assert.equal(
    await canvas.locator(layer(ids.top) + '[data-site-header]').count(),
    1,
  );
  assert.equal(
    await canvas.locator(layer(ids.bottom) + '[data-region="footer"]').count(),
    1,
  );
  const paragraph = canvas
    .locator(layer(intro.id) + ' [data-node-text="body"]')
    .first();
  await paragraph.dblclick({ position: { x: 10, y: 10 } });
  const input = canvas.getByRole('textbox', { name: 'Edit text on canvas' });
  await input.fill('Changed on the canvas');
  await tab
    .locator('.quick-input')
    .getByRole('button', { name: 'Done', exact: true })
    .click();
  await tab
    .locator('.studio-topbar')
    .getByText('Saved', { exact: true })
    .waitFor();
  const changed = await read();
  assert(
    JSON.stringify(changed.sections.find((n) => n.id === intro.id)).includes(
      'Changed on the canvas',
    ),
  );
  assert.equal(
    changed.sections.find((n) => n.id === details.id).body,
    'Details',
  );
  const url = new URL((await call('get_preview_url', { page })).url);
  await tab.goto(origin + url.pathname + url.search);
  await tab
    .locator(layer(intro.id))
    .getByText('Changed on the canvas')
    .first()
    .waitFor();
  await tab
    .locator('.wiki-page-index a')
    .first()
    .waitFor({ state: 'attached' });
  assert.equal(await tab.locator('.wiki-page-index a').count(), 2);
  assert.equal(await tab.locator('.ws-bar, .ws-foot').count(), 0);
  for (const width of [1440, 390]) {
    await tab.setViewportSize({ width, height: 850 });
    await tab.locator('[data-index-mobile="' + (width < 600) + '"]').waitFor();
    assert.equal(
      await tab.locator(layer(ids.art) + ' [data-vector-id]').count(),
      2,
    );
    assert.equal(
      await tab.getByText('Team footer', { exact: true }).count(),
      1,
    );
  }
  assert.deepEqual(errors, []);
  const zip = new URL((await call('export_website')).url);
  const response = await fetch(origin + zip.pathname + zip.search);
  assert.equal(response.status, 200);
  assert.equal(
    Buffer.from(await response.arrayBuffer())
      .subarray(0, 2)
      .toString(),
    'PK',
  );
  console.log(
    'Studio canvas, desktop and mobile previews and website export passed.',
  );
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
