import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
import { temporaryWorkspace } from './test-scratch.mjs';
import { writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { extractZip } from '../upload-helper/files.mjs';
const dir = await temporaryWorkspace('builder');
const server = await localEditor(0, dir),
  origin = 'http://127.0.0.1:' + server.address().port;
const { api, project, link } = studioFixture(origin);
export const exported = dir;
console.log(dir);
try {
  const seed = await project('blank');
  const control = await link(seed, 'standard', undefined, true);
  const read = await link(seed, 'readonly');
  const basic = await link(seed, 'standard');
  assert(!basic.names.includes('manage_website_release'));
  assert(!read.names.includes('update_website_settings'));
  assert(read.names.includes('get_website_settings'));
  assert(
    !(await link(seed, 'standard', 'home')).names.includes(
      'get_website_settings',
    ),
  );
  const { id } = await control.call('create_starter_website', {
    name: 'Northlight',
    starter: 'business',
  });
  const { call } = await link(id, 'standard', undefined, true);
  const state = () => call('get_website_settings');
  const ui = (name, args) => api('website', { name, args }, id);
  let s = await state();
  assert.equal(s.metadata.title, 'Northlight');
  assert.equal(s.role, 'owner');
  assert.equal(s.pages.length, 3);
  for (const starter of ['portfolio', 'research']) {
    const x = await api('projects', {
      action: 'starter',
      starter,
      name: 'Test ' + starter,
    });
    assert.equal((await api('website', null, x.id)).pages.length, 3);
  }
  for (const slug of ['test-kitchen', 'scratch-cooking', 'safety', 'draft'])
    await call('create_page', { title: slug, slug, menuGroup: 'Menu' });
  for (const slug of ['about-', 'a--b'])
    await assert.rejects(call('create_page', { title: slug, slug }));
  s = await state();
  const settings = {
    ...s.settings,
    language: 'fr',
    analytics: true,
    collections: [
      {
        name: 'Blog',
        page: 'services',
        entries: [
          { slug: 'first', title: 'First article', body: 'Hello <everyone>' },
        ],
      },
    ],
    pages: {
      draft: { draft: true },
      services: {
        path: 'what-we-do',
        description: 'About us',
        footerText: 'Different footer',
      },
    },
  };
  await ui('update_website_settings', { settings, ifVersion: s.version });
  await assert.rejects(
    call('update_website_settings', { settings, ifVersion: s.version }),
  );
  assert.equal((await state()).settings.language, 'fr');
  await assert.rejects(
    call('create_page', { title: 'Colliding path', slug: 'what-we-do' }),
  );
  for (const pattern of s.sections) {
    const home = (await state()).pages[0];
    await call('insert_website_section', {
      pattern,
      page: 'home',
      ifVersion: home.version,
    });
  }
  const check = await call('check_website');
  assert.equal(
    check.pages.find((r) => r.page === 'services').relativePath,
    '/what-we-do/',
  );
  assert(
    check.redirects.some(
      (r) => r.from === '/services/' && r.to === '/what-we-do/',
    ),
  );
  assert.equal(check.entries[0].relativePath, '/what-we-do/items/first/');
  assert(!check.heavy.some((f) => f.file.includes('pdf.worker')));
  console.log('Checked', check.pages);
  assert(!check.pages.some((p) => p.page === 'draft'));
  const prepare = () => call('prepare_website_release');
  const release = (operation, id, ifLive = '') =>
    call('manage_website_release', { operation, id, ifLive });
  const first = await prepare();
  assert((await (await fetch(first.preview)).text()).includes('Northlight'));
  const pub = await release('publish', first.id);
  const html = async (url) => {
    const r = await fetch(url);
    assert.equal(r.status, 200, url);
    return r.text();
  };
  const main = await html(pub.url);
  assert.match(main, /lang="fr"/);
  assert.equal((main.match(/<h1\b/g) || []).length, 1);
  assert(main.includes('what-we-do/'));
  for (const p of [
    'safety/',
    'test-kitchen/',
    'scratch-cooking/',
    'sitemap.xml',
    'robots.txt',
  ])
    await html(pub.url + p);
  assert.equal((await fetch(pub.url + 'draft/')).status, 404);
  const services = await html(pub.url + 'what-we-do/');
  assert(
    services.includes('Different footer') && services.includes('items/first/'),
  );
  assert(
    (await html(pub.url + 'what-we-do/items/first/')).includes(
      'Hello &lt;everyone&gt;',
    ),
  );
  const detail = await html(pub.url + 'what-we-do/items/first/');
  assert.match(detail, /<meta property="og:title" content="First article">/);
  assert(detail.includes('<footer') && detail.includes('<header'));
  const submit = async (u) =>
    fetch(u + 'contact/_contact', {
      method: 'POST',
      headers: { origin },
      body: new URLSearchParams({
        name: 'North',
        email: 'n@example.com',
        message: 'Test note',
      }),
    });
  assert.equal((await submit(first.preview)).status, 405);
  assert.equal((await submit(pub.url)).status, 200);
  const inbox = await call('website_inbox');
  assert.equal(inbox.messages[0].message, 'Test note');
  assert(inbox.traffic.length > 0);
  const meta = (await state()).metadata;
  await call('update_site_metadata', {
    title: 'Next version',
    ifVersion: meta.version,
  });
  await assert.rejects(release('publish', first.id, first.id));
  assert(!(await html(pub.url)).includes('Next version'));
  const second = await prepare();
  await release('publish', second.id, first.id);
  assert((await html(pub.url)).includes('Next version'));
  await release('rollback', first.id, second.id);
  assert(!(await html(pub.url)).includes('Next version'));
  await release('unpublish', first.id, first.id);
  assert.equal((await fetch(pub.url)).status, 404);
  await release('remove', first.id);
  const change = async (patch) => {
    const s = await state();
    return call('update_website_settings', {
      settings: { ...s.settings, ...patch },
      ifVersion: s.version,
    });
  };
  await change({
    footerLinks: [
      { href: '/services/', label: 'Services' },
      { href: '/contact/', label: 'Contact' },
    ],
  });
  const opts = (await state()).settings.pages;
  await change({
    pages: { ...opts, services: { ...opts.services, draft: true } },
  });
  const hidden = await call('check_website');
  assert(!hidden.pages.some((x) => x.page === 'services'));
  assert.equal(hidden.entries.length, 0);
  await change({ pages: opts });
  for (const slug of ['contact', 'services']) {
    const impact = await call('delete_page', { slug, inspectOnly: true });
    assert(impact.locations.includes('site:website'));
    await call('delete_page', { slug, ifVersion: impact.version });
    const after = (await state()).settings;
    assert(!after.footerLinks.some((x) => x.href === '/' + slug));
    assert(!after.form || after.form.page !== slug);
    assert(!after.collections.some((c) => c.page === slug));
    await call('check_website');
    await change({ language: 'es' });
    await call('restore_page', { slug });
    const restored = (await state()).settings;
    assert.equal(restored.form.page, 'contact');
    assert.equal(restored.collections[0].page, 'services');
    assert.equal(restored.footerLinks.length, 2);
    assert.equal(restored.language, 'es');
    await call('check_website');
  }
  console.log(
    'PASS starter CTA drafts, form and collection cleanup, redirects and Trash recovery.',
  );
  console.log(
    'Passed settings, permissions, checks, CMS, contact, analytics, preview, publish, stale protection and rollback.',
  );
  for (const starter of [
    'blank',
    'regelerate',
    'swiss',
    'notebook-purple',
    'notebook-white',
    'luca',
  ]) {
    const p = starter === 'blank' ? seed : await project(starter),
      c = (await link(p, 'standard')).call;
    await c('create_page', {
      slug: 'our-services',
      title: 'Our services',
      menuGroup: 'Studio',
    });
    await c('add_section', {
      page: 'our-services',
      kind: 'text',
      heading: 'Design consultation',
      body: 'Plan a new product launch.',
    });
    const u = new URL(
      (await c('export_website', { format: 'portable', base: '/portfolio/' }))
        .url,
    );
    const r = await fetch(origin + u.pathname + u.search);
    if (!r.ok) throw Error(starter + ' ' + (await r.text()));
    const zip = path.join(dir, starter + '.zip'),
      folder = path.join(dir, starter);
    await writeFile(zip, Buffer.from(await r.arrayBuffer()));
    await extractZip(zip, folder);
    const home = await readFile(path.join(folder, 'index.html'), 'utf8');
    const page = await readFile(
      path.join(folder, 'our-services/index.html'),
      'utf8',
    );
    assert(home.includes('href="/portfolio/our-services/"'), starter + ' menu');
    assert(page.includes('href="/portfolio/"'), starter + ' return');
    assert(
      page.includes('Plan a new product launch.') &&
        !page.includes('Write this page'),
      starter + ' placeholder',
    );
    assert.match(page, /<h1\b/);
    console.log('Passed portable navigation and content', starter);
  }
} finally {
  server.close();
  server.closeAllConnections();
}
