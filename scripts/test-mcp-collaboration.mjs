import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';

const server = await localEditor(0, await mkdtemp('work/mcp-collaboration-'));
const { project, link, api } = studioFixture(
  'http://127.0.0.1:' + server.address().port,
);
try {
  const id = await project('blank');
  const [a, b, viewer, limited] = await Promise.all([
    link(id, 'standard'),
    link(id, 'standard'),
    link(id, 'readonly'),
    link(id, 'standard', 'home'),
  ]);
  const page = 'home';
  const get = (client = a) => client.call('get_page', { page });
  const { id: target } = await a.call('add_section', {
    page,
    kind: 'text',
    body: 'Original',
  });
  const start = await get();
  const edit = { page, id: target, changes: { body: 'Overwrite' } };
  const versions = {
    ifVersion: start.version,
    designVersion: start.designVersion,
  };
  for (const tool of ['update_section', 'update_text']) {
    const req = a.tools.find((t) => t.name === tool).inputSchema.required;
    assert(req.includes('ifVersion') && req.includes('designVersion'));
  }
  for (const partial of [
    {},
    { ifVersion: start.version },
    { designVersion: start.designVersion },
    { ifVersion: null, designVersion: start.designVersion },
  ]) {
    await assert.rejects(
      a.call('update_section', { ...edit, ...partial }),
      /ifVersion/,
    );
  }
  const field = start.pageFields.find((f) => f.fieldId === 'home:title');
  const change = { page, fieldId: field.fieldId, value: 'Edited' };
  await assert.rejects(a.call('update_text', change), /ifVersion/);
  await assert.rejects(
    a.call('set_page_css', { page, css: 'p{color:red}' }),
    /ifVersion/,
  );
  for (const tool of ['delete_section', 'move_section', 'style_element']) {
    await assert.rejects(
      a.call(tool, { page, id: target, styles: { color: 'red' } }),
      /ifVersion/,
    );
  }
  assert.equal((await get()).version, start.version);
  const race = await Promise.allSettled(
    [a, b].map((c, i) =>
      c.call('update_section', {
        ...edit,
        ...versions,
        changes: { body: 'Writer ' + i },
      }),
    ),
  );
  assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
  assert.match(
    race.find((r) => r.status === 'rejected').reason.message,
    /changed/,
  );
  const winner = race.findIndex((r) => r.status === 'fulfilled');
  assert.equal(
    (await get(viewer)).sections.find((s) => s.id === target).body,
    'Writer ' + winner,
  );
  const text = {
    ...change,
    ifVersion: field.version,
    designVersion: (await get()).designVersion,
  };
  await a.call('update_text', text);
  await assert.rejects(
    b.call('update_text', { ...text, value: 'Stale' }),
    /changed/,
  );
  await a.call('create_page', { title: 'Guide', slug: 'guide' });
  const impact = await a.call('delete_page', {
    slug: 'guide',
    inspectOnly: true,
  });
  await b.call('add_section', {
    page: 'guide',
    kind: 'text',
    body: 'Newer content',
  });
  await assert.rejects(
    a.call('delete_page', { slug: 'guide', ifVersion: impact.version }),
    /Conflict/,
  );
  console.log(
    'Passed missing, partial and stale revisions, delete confirmation and concurrent writes.',
  );

  const section = (s) => s.sections.find((n) => n.id === target);
  const v = (s) => ({ ifVersion: s.version, designVersion: s.designVersion });
  const write = (client, base, changes) =>
    client.call('update_section', { page, id: target, ...v(base), changes });
  const sameBase = await get();
  await Promise.all([
    write(a, sameBase, { title: 'Shared title' }),
    write(b, sameBase, { body: 'Shared body' }),
  ]);
  const both = await get();
  assert.equal(section(both).title, 'Shared title');
  assert.equal(section(both).body, 'Shared body');
  await write(a, sameBase, { title: 'Shared title' });
  assert.equal(
    (await get()).version,
    both.version,
    'identical edits are idempotent',
  );
  await assert.rejects(
    write(b, sameBase, { title: 'Overwritten', name: 'Rejected' }),
    /changed.*title/,
  );
  assert.notEqual(section(await get()).name, 'Rejected');
  await assert.rejects(
    write(a, { ...both, version: both.version + 100 }, { padding: 22 }),
    /unavailable/,
  );
  const style = (client, styles) =>
    client.call('style_element', {
      page,
      ifVersion: both.version,
      selector: '[data-layer-id="' + target + '"]',
      styles,
    });
  await Promise.all([
    style(a, { color: '#135791' }),
    style(b, { 'font-size': '21px' }),
  ]);
  const css = (await get()).customCss;
  assert(css.includes('#135791') && css.includes('21px'));
  await assert.rejects(style(a, { color: '#987654' }), /changed.*color/);
  const indexBase = await get();
  const sidebar = (client, item) =>
    client.call('set_page_sidebar', {
      page,
      ifVersion: indexBase.version,
      enabled: true,
      items: [{ key: 'section:' + target, ...item }],
    });
  await Promise.all([
    sidebar(a, { label: 'My section' }),
    sidebar(b, { description: 'An excerpt' }),
  ]);
  const index = (await get()).pageIndex.settings.items[0];
  assert.equal(index.label, 'My section');
  assert.equal(index.description, 'An excerpt');
  await assert.rejects(sidebar(a, { label: 'Different' }), /changed.*label/);

  const beforeDesign = await get();
  const rule = (client, patch, version = beforeDesign.designVersion) =>
    client.call('update_template', {
      page,
      version,
      rule: { scope: page, target, ...patch },
    });
  await Promise.all([
    rule(a, { style: { color: '#445566' } }),
    rule(b, { style: { weight: 700 } }),
  ]);
  const design = () => a.call('get_template_structure', { page });
  const savedRule = () =>
    design().then((s) => s.design.rules.find((r) => r.target === target));
  const combined = await savedRule();
  assert.equal(combined.style.color, '#445566');
  assert.equal(combined.style.weight, 700);
  await assert.rejects(
    rule(a, { style: { color: '#556677' } }),
    /changed.*color/,
  );
  const styledVersion = (await design()).version;
  await Promise.all([
    rule(a, { style: { color: '#887766' } }, styledVersion),
    rule(b, { style: { weight: 400 } }, styledVersion),
  ]);
  assert.equal((await savedRule()).style.color, '#887766');
  assert.equal((await savedRule()).style.weight, 400);
  await write(limited, beforeDesign, { body: 'After unrelated design' });
  const formatted = await get();
  await rule(b, { text: 'Visible override' }, formatted.designVersion);
  await assert.rejects(
    write(a, formatted, { body: 'Overridden' }),
    /changed.*body/,
  );
  await write(a, formatted, { title: 'One more independent edit' });
  assert.equal(section(await get()).body, 'Visible override');
  const ui = await api('template-design', null, id);
  const other = structuredClone(ui.design);
  other.theme.heading = '#998877';
  await rule(b, { rotation: 25 }, ui.version);
  const preview = await api(
    'template-design',
    { action: 'preview', version: ui.version, design: other },
    id,
  );
  assert.equal(preview.design.theme.heading, '#998877');
  assert.equal(
    preview.design.rules.find((r) => r.target === target).rotation,
    25,
  );
  const applied = await api(
    'template-design',
    { action: 'apply', token: preview.token, version: preview.version },
    id,
  );
  assert.deepEqual(applied.design, preview.design);
  const lockedBase = await get();
  const lock = async (locked) =>
    a.call('set_layer_lock', {
      page,
      id: target,
      ifVersion: (await get()).version,
      locked,
    });
  await lock(true);
  await assert.rejects(write(b, lockedBase, { padding: 13 }), /locked/);
  await lock(false);
  console.log(
    'Passed automatic merges across two MCP clients and Studio, field-specific conflicts, same-value retries, nested styles, sidebar items, formatted overrides and locks.',
  );

  const header = (await api('content', null, id)).rows.find(
    (r) => r.id === 'site:header',
  );
  const updateHeader = (patch) =>
    api(
      'content',
      {
        id: 'site:header',
        version: header.version,
        value: JSON.stringify({ ...JSON.parse(header.value), ...patch }),
      },
      id,
    );
  await updateHeader({ name: 'Shared project' });
  const newerHeader = await updateHeader({ color: '#554422' });
  assert.equal(JSON.parse(newerHeader.value).name, 'Shared project');
  assert.equal(JSON.parse(newerHeader.value).color, '#554422');
  await assert.rejects(updateHeader({ name: 'Lost name' }), /changed.*name/);
  const menu = async () => (await a.call('get_site_overview')).menu;
  await a.call('create_page', { slug: 'design', title: 'Design' });
  await b.call('create_page', { slug: 'results', title: 'Results' });
  await a.call('set_menu', {
    ifVersion: (await menu()).version,
    groups: [{ label: 'Research', pages: ['design', 'results', 'guide'] }],
  });
  const originalMenu = await menu();
  const move = (client, slug) =>
    client.call('move_page_in_menu', {
      slug,
      group: null,
      ifVersion: originalMenu.version,
    });
  await Promise.all([move(a, 'design'), move(b, 'results')]);
  const updatedMenu = await menu();
  for (const slug of ['design', 'results'])
    assert(updatedMenu.notInMenu.includes(slug));
  console.log('Passed simultaneous header settings and menu edits.');

  const metadata = () => a.call('get_site_metadata');
  const old = await metadata();
  assert.equal(old.effectiveTitle, old.brand);
  assert(!viewer.names.includes('update_site_metadata'));
  assert(!limited.names.includes('update_site_metadata'));
  const tool = 'update_site_metadata';
  const settings = {
    ifVersion: old.version,
    title: 'Blue & Gold <Atlas>',
    description: 'Waves "in focus"',
  };
  for (const c of [limited, viewer])
    await assert.rejects(c.call(tool, settings), /Unknown tool/);
  await assert.rejects(a.call(tool, { title: 'missing version' }), /ifVersion/);
  await assert.rejects(
    a.call(tool, { ...settings, description: 'x'.repeat(501) }),
    /limits/,
  );
  assert.deepEqual(await metadata(), old);
  const updated = await a.call(tool, settings);
  assert.equal(updated.brand, old.brand);
  await assert.rejects(
    b.call(tool, { ...settings, title: 'Lost write' }),
    /Conflict/,
  );
  const combinedMetadata = await b.call(tool, {
    ifVersion: old.version,
    brand: 'A second author',
  });
  assert.equal(combinedMetadata.title, settings.title);
  assert.equal(combinedMetadata.brand, 'A second author');
  const saved = await viewer.call('get_site_metadata');
  assert.equal(saved.title, settings.title);
  assert.equal(saved.description, settings.description);
  const reset = await a.call(tool, {
    ifVersion: saved.version,
    brand: 'The team',
    title: '',
  });
  assert.equal(reset.effectiveTitle, 'The team');
  assert.equal(reset.description, settings.description);
  const draft = await b.call('start_website_draft');
  const invoke = (name, args = {}) =>
    b.call('edit_website_draft', {
      draft: draft.id,
      revision: draft.revision,
      tool: name,
      arguments: args,
    });
  const pageCopy = await invoke('get_page', { page });
  const md = await invoke('get_site_metadata');
  const staged = await invoke(tool, {
    ifVersion: md.version,
    title: 'Private',
  });
  assert.equal(staged.title, 'Private');
  const patchCopy = (changes) =>
    invoke('update_section', { page, id: target, ...v(pageCopy), changes });
  await patchCopy({ name: 'Draft label' });
  await write(a, await get(), { background: '#669988' });
  assert(!(await b.call('get_website_draft')).stale);
  await patchCopy({ padding: 33 });
  await assert.rejects(patchCopy({ padding: 44 }), /changed.*padding/);
  const latest = await b.call('get_website_draft');
  const copy = section(
    await b.call('edit_website_draft', {
      draft: latest.id,
      revision: latest.revision,
      tool: 'get_page',
      arguments: { page },
    }),
  );
  assert.equal(copy.background, '#669988');
  assert.equal(copy.name, 'Draft label');
  assert.equal(copy.padding, 33);
  assert.notEqual(section(await get()).name, 'Draft label');
  console.log(
    'Passed independent agent updates in one private draft and automatic rebase over a live edit.',
  );
  assert.equal((await metadata()).effectiveTitle, 'The team');
  console.log(
    'Passed metadata validation, scope, read-only access, partial updates, inheritance and private draft isolation.',
  );
} finally {
  server.close();
  server.closeAllConnections();
}
