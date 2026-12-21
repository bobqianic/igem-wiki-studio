import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { extractZip } from '../upload-helper/files.mjs';
const dir = await mkdtemp(path.resolve('work/journey-mcp-fixture-'));
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const { project, link } = studioFixture(origin);
console.log(dir);
try {
  const seed = await project('blank');
  const admin = await link(seed, 'standard', undefined, true);
  const { id } = await admin.call('create_starter_website', {
    starter: 'portfolio',
    name: 'Northwind Arts',
    accent: '#115566',
  });
  const ai = await link(id, 'standard', undefined, true),
    c = ai.call;
  const state = () => c('get_website_settings');
  const save = async (patch) => {
    const s = await state();
    return c('update_website_settings', {
      ifVersion: s.version,
      settings: { ...s.settings, ...patch },
    });
  };
  const inspect = () => c('check_website');
  const stage = () => c('prepare_website_release');
  const release = (operation, id, ifLive = '') =>
    c('manage_website_release', { operation, id, ifLive });
  const request = async (url, status = 200) => {
    if (new URL(url).origin !== origin) throw Error('Non fixture URL');
    const r = await fetch(url);
    assert.equal(r.status, status);
    return r.text();
  };
  const events = [];
  const ok = (message) => {
    console.log('PASS', message);
    events.push({ message, pass: true });
  };
  const see = (pass, message, details = '') => {
    events.push({ pass, message, details });
    console.log(
      pass ? 'PASS' : 'ISSUE',
      message,
      pass ? '' : String(details).slice(0, 240),
    );
  };
  const get = (page) => c('get_page', { page });
  const update = async (page, id, changes) => {
    const now = await get(page);
    await c('update_section', {
      page,
      id,
      changes,
      ifVersion: now.version,
      designVersion: now.designVersion,
    });
  };
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const upload = await c('upload_media', {
    page: 'home',
    name: 'brand-pixel.png',
    base64: png,
  });
  assert(upload.url);
  const media = (await c('list_media', { query: 'brand-pixel' })).items;
  assert(media.some((i) => i.url === upload.url));
  ok(
    'Create portfolio starter over MCP, connect to new project, upload and list image',
  );
  const state1 = await state();
  assert.equal(state1.pages.length, 3);
  const read = await link(id, 'readonly'),
    edit = await link(id, 'standard'),
    scoped = await link(id, 'standard', 'work');
  for (const l of [read, edit, scoped])
    assert(!l.names.includes('prepare_website_release'));
  assert(!read.names.includes('update_website_settings'));
  assert(!scoped.names.includes('update_media'));
  assert(!read.names.includes('update_media'));
  assert(!scoped.names.includes('get_website_settings'));
  assert.equal(
    (await read.call('get_website_settings')).metadata.title,
    'Northwind Arts',
  );
  ok('Read-only, scoped and workspace-limited MCP tool separation');
  for (const page of ['home', 'work']) {
    const p = await get(page);
    for (const obj of p.sections) {
      if (obj.kind === 'image')
        await update(page, obj.id, {
          src: upload.url,
          alt: 'Northwind project gallery ' + obj.name,
        });
      else if (obj.kind === 'text')
        await update(page, obj.id, {
          title: 'Our design practice',
          body: 'We design quietly beautiful everyday spaces.',
        });
    }
  }
  await c('update_site_metadata', {
    ifVersion: state1.metadata.version,
    title: 'Northwind Arts Collective',
    description: 'Illustrations and objects by independent makers.',
    brand: 'Northwind',
  });
  const add = async (slug, title, body) => {
    await c('create_page', { slug, title, menuGroup: 'Studio' });
    await c('add_section', { page: slug, kind: 'text', heading: title, body });
  };
  await add('test-kitchen', 'Test Kitchen', 'Our experiments in porcelain.');
  await add('internal', 'For staff', 'PRIVATE-SEASON-REHEARSAL');
  const s2 = await save({
    analytics: true,
    language: 'en-GB',
    logo: upload.url,
    icon: upload.url,
    socialImage: upload.url,
    footerText: 'Northwind Arts 2026',
    footerLinks: [
      { label: 'Email us', href: 'mailto:hello@example.test' },
      { label: 'Our gallery', href: '/work' },
    ],
    pages: {
      work: {
        path: 'gallery',
        title: 'Selected works',
        description: 'Selected works this year.',
      },
      contact: {
        path: 'enquiries',
        footerText: 'We aim to reply within one day.',
      },
      internal: { draft: true },
    },
    collections: [
      {
        name: 'Recent commissions',
        page: 'work',
        entries: [
          {
            slug: 'alpine',
            title: 'Alpine sketchbook',
            body: 'Snow studies from an alpine winter.',
            image: upload.url,
          },
        ],
      },
    ],
  });
  await assert.rejects(
    c('update_website_settings', {
      ifVersion: state1.version,
      settings: state1.settings,
    }),
  );
  ok(
    'Edit starter text and all image slots, add pages, rewrite paths, global + local footers, collection, draft, stale settings protection',
  );
  const report = await inspect();
  see(
    !report.warnings.length,
    'Clean report after completing starter',
    JSON.stringify(report.warnings),
  );
  see(
    report.entries.some(
      (p) =>
        p.relativePath === '/gallery/items/alpine/' &&
        p.path.endsWith('/gallery/items/alpine/') &&
        p.title === 'Alpine sketchbook' &&
        p.reachable,
    ),
    'Check includes collection detail URL',
    JSON.stringify(report.pages),
  );
  see(
    report.redirects.some((r) => r.from === '/work/' && r.to === '/gallery/'),
    'Check identifies previous route redirects',
    JSON.stringify(report.pages),
  );
  assert(!report.pages.some((p) => p.page === 'internal'));
  const first = await stage();
  const initial = await request(first.preview);
  assert(initial.includes('Our design practice'));
  assert(!initial.includes('PRIVATE-SEASON-REHEARSAL'));
  assert(
    (await request(first.preview + 'enquiries/')).includes('fieldset disabled'),
  );
  assert(!initial.includes('/api/media/'));
  const asImage = async (base) => {
    const r = await fetch(base + 'assets/media/' + upload.url.split('/').pop());
    assert.equal(r.status, 200);
    assert.equal(
      (await r.arrayBuffer()).byteLength,
      Buffer.from(png, 'base64').length,
    );
  };
  await asImage(first.preview);
  ok('Preview opens saved snapshot, disabled contact and bundled image');
  const pub = await release('publish', first.id);
  const live = pub.url;
  const main = await request(live);
  assert(
    main.includes('Our design practice') &&
      main.includes('Northwind Arts Collective') &&
      main.includes('lang="en-GB"'),
  );
  assert(main.includes('href="' + new URL(live).pathname + 'gallery/"'));
  assert(
    !(await request(live + 'assets/site-search.js')).includes(
      'PRIVATE-SEASON-REHEARSAL',
    ),
  );
  await asImage(live);
  await request(live + 'test-kitchen/');
  await request(live + 'internal/', 404);
  const old = await request(live + 'work/');
  assert(old.includes('gallery/'));
  const gallery = await request(live + 'gallery/');
  const detail = await request(live + 'gallery/items/alpine/');
  const contact = await request(live + 'enquiries/');
  assert(gallery.includes('items/alpine/') && detail.includes('Snow studies'));
  assert(contact.includes('We aim to reply within one day.'));
  assert(
    (await request(live + 'sitemap.xml')).includes('gallery/items/alpine/'),
  );
  ok(
    'Publish locally, follow renamed route, visitor access, collection detail, sitemap and SEO, no staff text in public search',
  );
  see(
    detail.includes('property="og:title" content="Alpine sketchbook"'),
    'Detail page social share reflects item title',
    detail.match(/property="og:title" content="[^"]+"/)?.[0],
  );
  see(
    detail.includes('class="ws-region ws-bar"') && detail.includes('ws-foot'),
    'Detail page uses website menu and footer',
  );
  see(
    (await request(live + 'assets/site-search.js')).includes(
      'Alpine sketchbook',
    ),
    'Site search includes collection detail',
  );
  const send = async (data) =>
    fetch(live + 'enquiries/_contact', {
      method: 'POST',
      headers: { origin },
      body: new URLSearchParams(data),
    });
  const payload = {
    name: 'Ana',
    email: 'ana@example.test',
    message: 'Could I arrange a tour?',
  };
  assert.equal((await send({ ...payload, email: 'broken' })).status, 400);
  assert.equal((await send(payload)).status, 200);
  const inbox = await c('website_inbox');
  assert(inbox.messages.some((m) => m.message === payload.message));
  assert(inbox.traffic.some((x) => x.route === 'gallery/'));
  await c('website_inbox', { deleteId: inbox.messages[0].id });
  assert.equal((await c('website_inbox')).messages.length, 0);
  ok(
    'Invalid form refused and valid submission received, visitor metrics, inbox deletion',
  );
  const dl = await c('export_website', {
    format: 'portable',
    base: '/atelier/',
  });
  const u = new URL(dl.url);
  const zip = await fetch(origin + u.pathname + u.search);
  if (!zip.ok) throw Error((await zip.text()).slice(0, 220));
  await writeFile(
    path.join(dir, 'site.zip'),
    Buffer.from(await zip.arrayBuffer()),
  );
  const extract = path.join(dir, 'site');
  await extractZip(path.join(dir, 'site.zip'), extract);
  const root = await readFile(path.join(extract, 'index.html'), 'utf8');
  assert(root.includes('/atelier/gallery/'));
  const offline = await readFile(
    path.join(extract, 'enquiries/index.html'),
    'utf8',
  );
  see(
    !offline.includes('Contact form unavailable offline.') &&
      !offline.includes('data-website-contact=') &&
      offline.includes('mailto:hello@example.test'),
    'Standalone ZIP keeps the contact link and excludes the server-only form',
  );
  ok('Portable ZIP with active navigation at /atelier/');
  const stale = await stage();
  const settings2 = await state();
  await save({
    pages: {
      ...settings2.settings.pages,
      work: { ...settings2.settings.pages.work, path: 'selected' },
    },
  });
  await assert.rejects(release('publish', stale.id, first.id));
  assert((await request(live)).includes('gallery/'));
  const next = await stage();
  await release('publish', next.id, first.id);
  assert((await request(live + 'gallery/')).includes('selected/'));
  await assert.rejects(release('unpublish', first.id, first.id));
  await release('rollback', first.id, next.id);
  assert((await request(live + 'gallery/')).includes('items/alpine/'));
  await release('unpublish', first.id, first.id);
  await request(live, 404);
  await release('remove', first.id);
  await request(first.preview, 404);
  ok(
    'Live release unchanged while editing, stale release protection, second publication, renamed redirect, rollback, unpublish, delete build',
  );
  await writeFile(
    path.join(dir, 'checks.json'),
    JSON.stringify(events, null, 2),
  );
  assert.deepEqual(
    events.filter((x) => !x.pass),
    [],
  );
} finally {
  server.close();
  server.closeAllConnections();
}
