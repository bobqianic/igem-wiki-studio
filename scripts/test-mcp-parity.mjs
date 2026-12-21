import { studioFixture } from './studio-mcp-fixture.mjs';
import { localEditor } from '../scripts/preview-studio.mjs';
import { mkdtemp, readFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const dir = await mkdtemp(path.resolve('work/isolated-parity-'));
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
const { api, project, link } = studioFixture(origin);

try {
  const p = await project('regelerate'),
    other = await project('blank');
  const full = await link(p, 'standard'),
    scope = await link(p, 'standard', 'home'),
    viewer = await link(p, 'readonly');
  const { schema, call, connection } = full;
  const page = 'home';
  const design = () => call('get_template_structure', { page });
  const layout = () => call('get_page', { page });
  const add = async (kind, extra = {}) =>
    (
      await call('add_section', {
        page,
        kind,
        heading: 'Parity ' + kind,
        ...extra,
      })
    ).id;
  const patch = async (target, values) =>
    call('update_template', {
      version: (await design()).version,
      rule: { target, scope: page, ...values },
    });
  const update = async (id, changes) => {
    const current = await layout();
    return call('update_section', {
      page,
      id,
      changes,
      ifVersion: current.version,
      designVersion: current.designVersion,
    });
  };
  const grant = async (value, accessVersion) =>
    api(
      'mcp-links',
      {
        action: 'change-access',
        id: connection.id,
        accessVersion,
        detailsVersion: 0,
        workspaceTools: value,
      },
      p,
    );
  for (const name of [
    'create_page',
    'move_page_in_menu',
    'set_menu',
    'update_loading_animation',
    'duplicate_page',
    'delete_page',
    'manage_project',
    'export_website',
    'arrange_objects',
    'list_annotations',
  ]) {
    assert(!scope.names.includes(name), name);
    assert(!viewer.names.includes(name), name);
  }
  assert(!full.names.includes('manage_project'));
  assert(!full.names.includes('install_google_font'));
  const props = schema('update_template').rule.properties;
  for (const k of [
    'rotation',
    'groupRotation',
    'flipX',
    'flipY',
    'imageCrop',
    'imageAspect',
  ])
    assert(props[k]);
  assert(schema('add_section').kind.enum.includes('model'));
  assert(
    schema('create_component').component.properties.blocks.items.properties
      .canvas.properties.keyframes,
  );
  console.log('Passed advertised schemas, scope and read-only tool filtering.');
  const img = await call('upload_media', {
    page,
    name: 'figure.png',
    base64:
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXs8AAAAASUVORK5CYII=',
  });
  const a = await add('image', { alt: 'MCP graphic', src: img.url }),
    b = await add('text', { body: 'Plain' }),
    c = await add('shape', { shape: 'triangle' }),
    parent = await add('section');
  assert((await call('list_media')).items.some((r) => r.url === img.url));
  await call('set_page_layout', {
    page,
    ifVersion: (await layout()).version,
    gap: 14,
    width: 'reading',
  });
  assert.equal((await layout()).gap, 14);
  await assert.rejects(
    call('set_page_layout', { page, ifVersion: 0, gap: 21 }),
    /changed/i,
  );
  const lock = async (locked) =>
    call('set_layer_lock', {
      page,
      id: b,
      ifVersion: (await layout()).version,
      locked,
    });
  await lock(true);
  await assert.rejects(update(b, { body: 'Locked' }), /locked/);
  await lock(false);
  const crop = { x: 0.1, y: 0.1, width: 0.75, height: 0.8 };
  await patch(a, {
    imageCrop: crop,
    imageAspect: 1.6,
    rotation: 17,
    flipX: true,
    boxWidth: 196,
    boxHeight: 136,
  });
  await patch(b, {
    text: 'Styled words',
    textRuns: [
      { text: 'Styled', style: { weight: 700, color: '#093322' } },
      { text: ' words' },
    ],
  });
  await update(b, { body: 'Styled sentence' });
  assert.equal(
    (await layout()).sections.find((n) => n.id === b).body,
    'Styled sentence',
  );
  const rule = (await design()).design.rules.find((x) => x.target === b);
  assert.equal(rule.textRuns.map((r) => r.text).join(''), 'Styled sentence');
  assert.equal(rule.textRuns[0].style.weight, 700);
  const arrange = async (operation, rest = {}) =>
    call('arrange_objects', {
      page,
      version: (await design()).version,
      operation,
      targets: [a, b, c],
      ...rest,
    });
  const boxes = [a, b, c].map((source, i) => ({
    source,
    x: [10, 22, 130][i],
    y: 20 * i,
    w: 20,
    h: 20,
  }));
  await arrange('left', { boxes });
  await arrange('distribute_x', { boxes });
  assert.equal(
    (await design()).design.rules.find((r) => r.target === c).offsetX,
    -120,
  );
  await arrange('move', { targets: [c], dx: -107, dy: 0, boxes, snap: true });
  assert.equal(
    (await design()).design.rules.find((r) => r.target === c).offsetX,
    -228,
  );
  await arrange('group');
  await arrange('move', { targets: [c], dx: 2, dy: 4 });
  assert.equal(
    (await design()).design.rules.find((r) => r.target === b).offsetY,
    4,
  );
  await arrange('ungroup');
  await arrange('reparent', { targets: [c], parent, boxes, x: 20, y: 12 });
  await arrange('front', { targets: [b] });
  const copy = 'copied';
  await call('duplicate_page', {
    source: page,
    title: 'Copied',
    slug: copy,
    sourceVersion: (await layout()).version,
  });
  const d = (await design()).design;
  assert.deepEqual(
    d.rules.find((r) => r.scope === copy && r.target === a).imageCrop,
    crop,
  );
  assert(d.mounts.some((m) => m.page === copy && m.parent === parent));
  assert(d.stacking.some((m) => m.page === copy && m.source === b));
  console.log(
    'Passed locks, layout, override reconciliation, grouping, alignment, stacking, mounts and copying.',
  );
  const added = await call('edit_annotation', {
    action: 'add',
    page,
    target: b,
    body: 'Recheck this text',
  });
  const thread = (await call('list_annotations')).threads.find(
    (t) => t.note.body === 'Recheck this text',
  );
  assert(thread);
  const reply = await call('reply_to_annotation', {
    thread: thread.id,
    body: 'Reviewed.',
  });
  assert(reply.replies.some((x) => x.body === 'Reviewed.'));
  await call('remove_annotation_reply', {
    thread: thread.id,
    id: reply.replies[0].id,
  });
  await call('edit_annotation', {
    action: 'resolve',
    id: added.notes[0].id,
    ifVersion: (await call('get_annotation_notebook')).version,
  });
  console.log('Passed team annotation and reply controls.');
  const options = await call('template_options');
  const target = options.options.find((o) => o.id !== options.theme).id;
  const proposed = await call('change_template', {
    action: 'preview',
    templateId: target,
  });
  const change = await call('change_template', {
    action: 'apply',
    token: proposed.token,
  });
  assert.equal(change.theme, target);
  await call('change_template', {
    action: 'rollback',
    changeId: change.rollback.id,
    version: change.version,
  });
  const perm = await grant(true, 0);
  assert.equal(perm.workspaceTools, true);
  assert(
    (await full.rpc('tools/list')).tools.some(
      (t) => t.name === 'manage_project',
    ),
  );
  const ttf = await readFile('public/templates/fonts/caveat-Caveat-wght.ttf');
  const row = await call('upload_font', {
    label: 'Audit font',
    base64: ttf.toString('base64'),
  });
  await call('update_font', { id: row.id, action: 'pinned', value: true });
  assert((await call('list_fonts', { query: 'Audit font' })).items[0].pinned);
  await call('update_theme', {
    version: (await design()).version,
    theme: { font: 'Audit font' },
  });
  assert.equal((await design()).design.theme.font, row.id);
  const project2 = await call('manage_project', {
    action: 'create',
    name: 'Temporary',
    templateId: 'blank',
  });
  await call('manage_project', {
    action: 'rename',
    id: project2.id,
    name: 'Test copy',
  });
  await call('manage_project', {
    action: 'trash',
    id: project2.id,
    confirmName: 'Test copy',
  });
  await call('manage_project', { action: 'restore', id: project2.id });
  const oldUrl = (await call('export_website')).url;
  const localUrl = (raw) => {
    const u = new URL(raw);
    return origin + u.pathname + u.search;
  };
  await grant(false, perm.accessVersion);
  await assert.rejects(call('list_projects'), /Unknown tool/);
  assert(!(await fetch(localUrl(oldUrl))).ok);
  console.log(
    'Passed template change, owner opt-in, library, administration and download revocation.',
  );
  const dest = await link(other, 'standard');
  await dest.call('edit_annotation', {
    action: 'add',
    page,
    body: 'Keep this heading',
  });
  await assert.rejects(
    dest.call('create_project', { from: 'blank', name: 'Unreviewed' }),
    /review_team_brief/,
  );
  const feedback = await dest.call('get_proposal_brief');
  const check = await dest.call('review_team_brief', {
    reviewId: feedback.review.id,
    reviewed: [1],
    conflicts: [],
  });
  assert.equal(check.state, 'ready');
  const proposal = await dest.call('create_project', {
    from: 'blank',
    name: 'New proposal',
  });
  const runProposal = (tool, args) =>
    dest.call('edit_website_draft', {
      draft: proposal.id,
      revision: proposal.revision,
      tool,
      arguments: args,
    });
  const notebook = await dest.call('get_annotation_notebook');
  await dest.call('edit_annotation', {
    action: 'update',
    id: notebook.notes[0].id,
    ifVersion: notebook.version,
    body: 'Add the heading to the draft only',
  });
  await assert.rejects(
    runProposal('add_section', {
      page,
      kind: 'text',
      heading: 'Stale feedback',
    }),
    /review_team_brief/,
  );
  const refreshed = await dest.call('get_proposal_brief');
  assert.notEqual(refreshed.review.id, feedback.review.id);
  await dest.call('review_team_brief', {
    reviewId: refreshed.review.id,
    reviewed: [1],
    conflicts: [],
  });
  await runProposal('add_section', {
    page,
    kind: 'text',
    heading: 'Draft only',
  });
  await assert.rejects(runProposal('get_page', { page }), /changed/);
  assert(
    !(await dest.call('get_page', { page })).sections.some(
      (n) => n.title === 'Draft only',
    ),
  );
  const active = (await api('mcp-links', null, other)).links.find(
    (r) => r.id === dest.connection.id,
  );
  assert.equal(active.website.id, proposal.id);
  const review = await api(
    'mcp-links',
    { action: 'review-website', id: active.id },
    other,
  );
  await api(
    'mcp-links',
    {
      action: 'approve-website',
      id: active.id,
      draft: proposal.id,
      revision: review.revision,
      token: review.token,
    },
    other,
  );
  assert(
    (await api('projects')).projects.some((p) => p.name === 'New proposal'),
  );
  const proposal2 = await dest.call('create_template', {
    from: 'current',
    name: 'New template',
  });
  await api(
    'mcp-links',
    {
      action: 'discard-website',
      id: active.id,
      draft: proposal2.id,
      revision: proposal2.revision,
    },
    other,
  );
  console.log(
    'Passed Full access proposals, saved drafts, independent editing, revision guards and owner approval.',
  );
  const { chromium } =
    await import('../upload-helper/node_modules/playwright/index.mjs');
  browser = await chromium.launch({
    channel: process.platform === 'win32' ? 'msedge' : undefined,
    headless: true,
  });
  const tab = await browser.newPage({ viewport: { width: 1300, height: 900 } });
  await tab.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  tab.setDefaultTimeout(12000);
  const inspect = async (page) => {
    await tab.goto(localUrl((await call('get_preview_url', { page })).url));
    const pic = tab.getByAltText('MCP graphic').first();
    await pic.scrollIntoViewIfNeeded();
    const text = tab
      .locator('main')
      .getByText('Styled sentence', { exact: false })
      .first();
    await text.waitFor({ state: 'visible' });
    assert((await tab.locator('main').innerText()).includes('Styled sentence'));
    const view = await pic.evaluate((el) => {
      const s = getComputedStyle(el),
        a = getComputedStyle(el.closest('[data-layer-id]'));
      return [
        s.getPropertyValue('--picture-crop'),
        a.rotate,
        a.scale,
        a.width,
        a.height,
      ];
    });
    assert.equal(view[1], '17deg');
    assert.equal(view[2], '-1 1');
    assert(view[0]);
    return view;
  };
  assert.deepEqual(await inspect(page), await inspect(copy));
  const fonts = await tab.evaluate(
    async (id) =>
      (await document.fonts.load('400 20px "' + id + '"')).map((f) => f.status),
    row.id,
  );
  assert.deepEqual(fonts, ['loaded']);
  console.log(
    'Passed browser rendering of effective text, duplicate crop, rotation, size, flip and uploaded font.',
  );
  const measure = async (call, page, targets) => {
    const selection = await call('copy_objects', { page, targets });
    await tab.goto(localUrl(selection.previewURL), {
      waitUntil: 'domcontentloaded',
    });
    for (let i = 0; i < 50; i++) {
      const result = await call('get_canvas_selection', {
        selection: selection.selection,
      });
      if (result.ready) {
        assert(result.canPaste, JSON.stringify(result));
        return selection.selection;
      }
      await tab.waitForTimeout(200);
    }
    throw Error('Selection never became ready on ' + page);
  };
  const otherPageSelection = await measure(call, copy, [a, b]);
  const pagePaste = await dest.call('paste_objects', {
    page,
    version: (await dest.call('get_template_structure', { page })).version,
    selection: otherPageSelection,
  });
  assert(pagePaste.instance);
  const privateDraft = await call('start_website_draft');
  const runPrivateDraft = (tool, args) =>
    call('edit_website_draft', {
      draft: privateDraft.id,
      revision: privateDraft.revision,
      tool,
      arguments: args,
    });
  const privateSelection = await measure(runPrivateDraft, copy, [a, b]);
  await assert.rejects(
    call('get_canvas_selection', { selection: privateSelection }),
    /expired|unavailable/,
  );
  const draftPaste = await runPrivateDraft('paste_objects', {
    page,
    version: (await runPrivateDraft('get_template_structure', { page }))
      .version,
    selection: privateSelection,
  });
  assert(draftPaste.instance);
  assert(
    !(await design()).design.placements.some(
      (t) => t.id === draftPaste.instance,
    ),
  );
  await api(
    'mcp-links',
    {
      action: 'discard-website',
      id: connection.id,
      draft: privateDraft.id,
      revision: draftPaste.draftRevision,
    },
    p,
  );
  console.log(
    'Passed non-Home and private draft capture, paste and isolation.',
  );
  const selection = await call('copy_objects', { page, targets: [a, b] });
  await tab.goto(localUrl(selection.previewURL));
  let capture;
  for (let i = 0; i < 25; i++) {
    await tab.waitForTimeout(250);
    capture = await call('get_canvas_selection', {
      selection: selection.selection,
    });
    if (capture.ready) break;
  }
  assert(capture.canPaste, JSON.stringify(capture));
  const inserted = await dest.call('paste_objects', {
    page,
    version: (await dest.call('get_template_structure', { page })).version,
    selection: selection.selection,
  });
  assert(inserted.instance);
  const after = await dest.call('get_template_structure', { page });
  assert(
    after.design.components
      .flatMap((c) => c.blocks)
      .some((it) => it.src === img.url),
  );
  const zip = await fetch(localUrl((await dest.call('export_website')).url));
  assert.equal(zip.status, 200);
  const deletion = await call('delete_page', {
    slug: 'description',
    inspectOnly: true,
  });
  await call('delete_page', {
    slug: 'description',
    ifVersion: deletion.version,
  });
  assert((await call('list_removed_pages')).pages.includes('description'));
  await call('restore_page', { slug: 'description' });
  assert(!(await call('list_removed_pages')).pages.includes('description'));
  assert((await call('get_page', { page: 'description' })).sections.length);
  for (const operation of [
    'top',
    'bottom',
    'middle',
    'right',
    'center',
    'distribute_y',
    'forward',
    'backward',
    'back',
  ])
    await arrange(operation, { boxes });
  await arrange('resize', { boxes, width: 280 });
  await arrange('rotate', { boxes, degrees: 30 });
  await arrange('flip_x', { boxes });
  await arrange('flip_y', { boxes });
  const changed = (await design()).design.rules.find(
    (r) => r.target === a && r.scope === page,
  );
  assert.equal(changed.rotation, 47);
  assert.equal(changed.boxWidth, 40);
  assert(!changed.flipX && changed.flipY);
  await arrange('detach', { boxes, targets: [c] });
  const detached = (await design()).design.mounts.find(
    (m) => m.page === page && m.source === c,
  );
  assert.equal(detached.parent, '');
  const copied = await arrange('duplicate', { targets: [a], boxes });
  assert(copied.instance);
  const state = (await design()).design;
  const instance = state.placements.find((x) => x.id === copied.instance);
  const item = state.components.find((x) => x.id === instance.component)
    .blocks[0];
  await arrange('delete', { targets: [instance.id + '/' + item.id] });
  console.log('Passed page restoration and all selection operations.');
  assert.equal(
    Buffer.from(await zip.arrayBuffer())
      .subarray(0, 2)
      .toString(),
    'PK',
  );
  console.log(
    'Passed measured clipboard, cross-project paste and portable export.',
  );
  // Check rendered pixels, not just the outer iframe. A frame may fit the
  // phone while its sandbox still renders only the left part of the SVG.
  const blankLink = async (name) => {
    const item = await api('projects', {
      action: 'create',
      templateId: 'blank',
      name,
    });
    return link(item.id, 'standard');
  };
  const src = await blankLink('Graphic source');
  const phone = await blankLink('Responsive destination');
  const rev = async (c) =>
    (await c.call('get_template_structure', { page })).version;
  const block = {
    id: 'plate',
    kind: 'svg',
    canvas: { x: 48, y: 24, w: 560, h: 296 },
    alt: 'Responsive plate',
    artwork: {
      markup:
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 296"><rect width="560" height="296" fill="#003355"/><rect x="490" y="232" width="64" height="58" fill="#fa2288"/></svg>',
      css: 'svg{display:block;width:100%;height:100%}',
      height: 296,
    },
  };
  await src.call('create_component', {
    page,
    version: await rev(src),
    component: { id: 'art', name: 'Plate', blocks: [block] },
    placement: { id: 'original', component: 'art', scope: page, slot: 'start' },
  });
  const plate = await measure(src.call, page, ['original/plate']);
  const pasted = await phone.call('paste_objects', {
    page,
    selection: plate,
    x: 48,
    y: 112,
    version: await rev(phone),
  });
  await tab.goto(localUrl((await phone.call('get_preview_url', { page })).url));
  const graphic = tab.locator(
    '[data-block-owner="' + pasted.instance + '"] iframe',
  );
  await graphic.waitFor();
  const desktop = await graphic.boundingBox();
  assert.equal(desktop.width, 560);
  await tab.setViewportSize({ width: 390, height: 844 });
  await tab.waitForFunction(
    () =>
      document
        .querySelector('[data-canvas-copy] iframe')
        ?.getBoundingClientRect().right <= 390,
  );
  const small = await graphic.boundingBox();
  assert(Math.abs(small.width - 342) < 1 && Math.abs(small.height - 181) < 1);
  const { PNG } = await import('pngjs');
  const pixels = PNG.sync.read(await tab.screenshot());
  const index =
    4 *
    (Math.round(small.y + small.height * 0.88) * pixels.width +
      Math.round(small.x + small.width * 0.93));
  const [red, green, blue] = pixels.data.subarray(index, index + 3);
  assert(
    red > 200 && green < 80 && blue > 90,
    'bottom right of the inner SVG must be visible',
  );
  await tab.setViewportSize({ width: 1300, height: 900 });
  await tab.waitForFunction(
    () =>
      document
        .querySelector('[data-canvas-copy] iframe')
        ?.getBoundingClientRect().width === 560,
  );
  assert.deepEqual(await graphic.boundingBox(), desktop);
  console.log(
    'Passed responsive copied SVG, painted iframe contents and desktop restoration.',
  );
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
