import assert from 'node:assert/strict';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
import { checkWebsiteLinks } from './portable-site.mjs';
await mkdir('work', { recursive: true });
const server = await localEditor(0, await mkdtemp('work/reliability-'));
const origin = 'http://127.0.0.1:' + server.address().port;
const { api, project, link } = studioFixture(origin);
try {
  const p = await project('regelerate'),
    other = await project('blank');
  const f = await link(p, 'standard'),
    { call } = f;
  const d = () => call('get_template_structure', { page: 'home' });
  const home = () => call('get_page', { page: 'home' });
  const rule = async (target, props, scope = '*') =>
    call('update_template', {
      page: 'home',
      version: (await d()).version,
      rule: { scope, target, ...props },
    });
  // The first edit also initializes header/footer order on other pages.
  const initial = await link(p, 'standard');
  const draftZero = await initial.call('start_website_draft');
  await initial.call('edit_website_draft', {
    draft: draftZero.id,
    revision: draftZero.revision,
    tool: 'add_section',
    arguments: { page: 'home', kind: 'text', body: 'First draft edit' },
  });
  await call('add_section', {
    page: 'design',
    kind: 'text',
    body: 'First live edit',
  });
  const reviewZero = await api(
    'mcp-links',
    { id: initial.connection.id, action: 'review-website' },
    p,
  );
  assert(!reviewZero.stale);
  assert(reviewZero.autoMerged);
  await api(
    'mcp-links',
    {
      id: initial.connection.id,
      action: 'discard-website',
      draft: reviewZero.id,
      revision: reviewZero.revision,
    },
    p,
  );
  const tree = (await d()).tree;
  const h = tree.find((t) => t.headerPart === 'header').key;
  const footer = tree.find((t) => t.footerPart === 'footer').key;
  await call('create_page', { slug: 'gone', title: 'Important page' });
  const section = await call('add_section', {
    page: 'gone',
    kind: 'text',
    body: 'Recover this',
  });
  await rule(h, {
    navigation: [
      {
        id: 'group',
        label: 'Menu',
        links: [{ id: 'art', label: 'Page', href: '/gone' }],
      },
    ],
  });
  await rule(footer, {
    footerLinks: [{ id: 'fart', text: 'Page', href: '/gone' }],
  });
  await call('create_component', {
    version: (await d()).version,
    component: {
      id: 'cta',
      name: 'Sample',
      blocks: [{ id: 'test', kind: 'button', text: 'Visit', href: '/gone' }],
    },
    placement: { id: 'atop', component: 'cta', scope: 'home', slot: 'start' },
  });
  assert.equal(
    (await call('delete_page', { slug: 'gone', inspectOnly: true })).count,
    3,
  );
  const impact = await call('delete_page', {slug:'gone',inspectOnly:true});
  await call('delete_page', { slug: 'gone', ifVersion: impact.version });
  assert(!JSON.stringify((await d()).design).includes('/gone'));
  await call('update_theme', {
    version: (await d()).version,
    theme: { accent: '#ab7633' },
  });
  const url = new URL((await call('export_website', { base: '/docs/' })).url);
  const resp = await fetch(origin + url.pathname + url.search);
  assert.equal(resp.status, 200);
  await resp.arrayBuffer();
  assert((await call('list_removed_pages')).pages.includes('gone'));
  await call('restore_page', { slug: 'gone' });
  assert(
    (await call('get_page', { page: 'gone' })).sections.some(
      (x) => x.id === section.id && x.body === 'Recover this',
    ),
  );
  assert.equal(JSON.stringify((await d()).design).split('/gone').length - 1, 3);
  assert.equal((await d()).design.theme.accent, '#ab7633');
  const zip = (ref) => [
    { name: 'index.html', data: Buffer.from('<a href="' + ref + '">read</a>') },
    { name: 'about/index.html', data: Buffer.from('<p id="one"></p>') },
  ];
  checkWebsiteLinks(zip('/docs/about/#one'), '/docs/');
  for (const ref of ['/gone', '/docs/gone/', '/docs/about/#missing'])
    assert.throws(() => checkWebsiteLinks(zip(ref), '/docs/'), /Broken/);
  console.log(
    'Passed link cleanup, export checks, page Trash and navigation recovery.',
  );
  const a = await call('add_section', {
    page: 'home',
    kind: 'text',
    body: 'base',
  });
  await rule(
    a.id,
    { text: 'Styled', textRuns: [{ text: 'Styled', style: { weight: 700 } }] },
    'home',
  );
  const scoped = await link(p, 'standard', 'home');
  const base = await home();
  const update = {
    id: a.id,
    page: 'home',
    changes: { body: 'Scoped' },
    ifVersion: base.version,
    designVersion: base.designVersion,
  };
  await scoped.call('update_section', update);
  assert.equal(
    (await home()).sections.find((n) => n.id === a.id).body,
    'Scoped',
  );
  await assert.rejects(
    scoped.call('update_section', { ...update, page: 'design' }),
    /only/,
  );
  await assert.rejects(
    call('update_section', { ...update, designVersion: undefined }),
    /designVersion/,
  );
  await call('update_section',update);
  await assert.rejects(call('update_section', {...update,changes:{body:'Competing'}}), /changed/);
  await assert.rejects(
    call('update_section', {
      id: a.id,
      page: 'home',
      changes: { body: 'No revision' },
    }),
    /designVersion/,
  );
  await call('delete_section', { page: 'home', id: a.id, ifVersion:(await home()).version });
  assert(!(await d()).design.rules.some((r) => r.target === a.id));
  console.log(
    'Passed scoped text edits, stale-write checks and deleted object cleanup.',
  );
  const legacy = await link(p, 'template');
  await legacy.call('preview_changes', {
    version: (await d()).version,
    page: 'home',
    theme: { accent: '#cc3355' },
  });
  await call('update_theme', {
    version: (await d()).version,
    theme: { heading: '#123456' },
  });
  const staged = await api(
    'mcp-links',
    { action: 'template-draft', recover: true, id: legacy.connection.id },
    p,
  );
  assert.equal(staged.design.theme.heading, '#123456');
  assert.equal(staged.design.theme.accent, '#cc3355');
  const second = await link(p, 'standard');
  const review = (action, extra = {}) =>
    api('mcp-links', { action, id: second.connection.id, ...extra }, p);
  const decision = (r) => ({
    draft: r.id,
    revision: r.revision,
    token: r.token,
  });
  const newSite = await second.call('create_project', {
    name: 'Independent',
    from: 'blank',
  });
  const draft = async (tool, args = {}) => {
    const cur = await second.call('get_website_draft');
    return second.call('edit_website_draft', {
      draft: cur.id,
      revision: cur.revision,
      tool,
      arguments: args,
    });
  };
  const mark = await draft('add_section', {
    page: 'home',
    kind: 'text',
    body: 'Still here',
  });
  await call('add_section', {
    page: 'design',
    kind: 'text',
    body: 'Other change',
  });
  assert(
    (await draft('get_page', { page: 'home' })).sections.some(
      (n) => n.id === mark.id,
    ),
  );
  await draft('arrange_objects', {
    operation: 'move',
    page: 'home',
    targets: [mark.id],
    dx: 2,
    version: (await draft('get_template_structure', { page: 'home' })).version,
  });
  for (const name of ['list_fonts', 'list_media'])
    assert(Array.isArray((await draft(name)).items));
  const reviewed = await review('review-website');
  assert.equal(reviewed.id, newSite.id);
  assert(!reviewed.stale);
  await review('approve-website', decision(reviewed));
  await second.call('start_website_draft');
  const stagedText = await draft('add_section', {
    page: 'home',
    kind: 'text',
    body: 'Local',
  });
  await call('add_section', { page: 'design', kind: 'text', body: 'Teammate' });
  const fresh = await review('review-website');
  assert(fresh.autoMerged);
  assert(!(await home()).sections.some(n=>n.id===stagedText.id),'Rebasing must never publish a draft');
  assert(!fresh.stale);
  await review('approve-website', decision(fresh));
  assert((await home()).sections.some((n) => n.id === stagedText.id));
  assert(
    (await call('get_page', { page: 'design' })).sections.some(
      (n) => n.body === 'Teammate',
    ),
  );
  await second.call('start_website_draft');
  const edit = (body, state) => ({
    ifVersion:state.version,designVersion:state.designVersion,
    page: 'home',
    id: stagedText.id,
    changes: { body },
  });
  await draft('update_section', edit('Proposal',await draft('get_page',{page:'home'})));
  await call('update_section', edit('Live',await home()));
  const overlap = await review('review-website');
  assert(overlap.conflicts.length);
  await assert.rejects(review('merge-website', decision(overlap)), /409/);
  const copy = await review('copy-website', {
    ...decision(overlap),
    name: 'Recovered copy',
  });
  assert((await home()).sections.some((n) => n.body === 'Live'));
  assert(
    (
      await (await link(copy.id, 'standard')).call('get_page', { page: 'home' })
    ).sections.some((n) => n.body === 'Proposal'),
  );
  console.log(
    'Passed persistent proposals, draft tools, independent sites, merge and conflict recovery.',
  );
  const templates = (operation, params = {}) =>
    api('projects', { action: 'team-template', operation, ...params });
  const saved = await templates('create', { projectId: p, name: 'Library' });
  const t = { id: saved.id, revision: 1 };
  await templates('rename', { ...t, name: 'New library' });
  await templates('replace', { ...t, projectId: other });
  await assert.rejects(templates('replace', { ...t, projectId: p }), /409/);
  assert.equal((await templates('history', t)).versions.length, 2);
  await templates('restore', { ...t, revision: 2, version: 1 });
  await templates('restore', { ...t, revision: 3, version: 1 });
  assert.equal((await templates('history', t)).versions.length, 3);
  assert.equal(
    (await templates('archive', { ...t, revision: 3 })).archivedTemplates
      .length,
    1,
  );
  assert.equal(
    (await templates('unarchive', { ...t, revision: 3 })).teamTemplates[0]
      .revision,
    3,
  );
  await api('projects', { action: 'delete', id: other, replacementId: p });
  await project('blank');
  const restored = await api('projects', { action: 'restore', id: other });
  assert.equal(
    restored.projects.find((t) => t.id === other).name,
    'Parity blank (restored)',
  );
  console.log('Passed template lifecycle and safe project name recovery.');
} finally {
  server.close();
  server.closeAllConnections();
}
