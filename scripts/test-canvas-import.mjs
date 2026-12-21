import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdtemp, mkdir, writeFile, readdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
import { createMcpMedia } from '../selfhost-dist/server/mcp-media.mjs';
import { bindCanvasCreation } from '../selfhost-dist/server/mcp-tools/create-elements.mjs';
import { emptyLayout } from '../selfhost-dist/server/shared.mjs';
import {
  mediaImporter,
  collectMedia,
} from '../selfhost-dist/server/mcp-tools/import-media.mjs';

const dir = await mkdtemp(path.resolve('work/test-elements-'));
const server = await localEditor(0, dir);
const { project, link } = studioFixture(
  'http://127.0.0.1:' + server.address().port,
);
const remote = 'https://example.org/pic.png';
try {
  const id = await project('blank');
  const { call, names } = await link(id, 'standard');
  const viewer = await link(id, 'readonly');
  const scoped = await link(id, 'standard', 'home');
  for (const tool of [
    'insert_canvas_elements',
    'import_external_media',
    'localize_page_media',
  ]) {
    assert(names.includes(tool));
    assert(!viewer.names.includes(tool));
  }
  const page = 'home';
  const read = () => call('get_page', { page });
  const version = (p) => ({
    page,
    ifVersion: p.version,
    designVersion: p.designVersion,
  });
  const before = version(await read());
  const request = {
    ...before,
    elements: [
      {
        key: 'card',
        kind: 'section',
        props: { name: 'Card', behavior: 'navigation' },
      },
      {
        key: 'heading',
        parent: 'card',
        kind: 'text',
        props: { title: 'Original' },
      },
      {
        key: 'back',
        parent: 'card',
        kind: 'button',
        props: { linkTo: '#{{card}}', linkLabel: 'Top' },
      },
      {
        key: 'search',
        parent: 'card',
        kind: 'button',
        props: { behavior: 'find-links', linkLabel: 'Find' },
      },
      { key: 'photo', parent: 'card', kind: 'image', props: { src: remote } },
    ],
    importExternal: false,
    css: '{{heading}} {color: #334455;}',
  };
  await assert.rejects(viewer.call('insert_canvas_elements', request));
  await assert.rejects(
    scoped.call('insert_canvas_elements', { ...request, page: 'other' }),
  );
  await assert.rejects(
    call('insert_canvas_elements', {
      ...request,
      elements: [
        ...request.elements,
        { key: 'x', kind: 'text', parent: 'missing' },
      ],
    }),
  );
  await assert.rejects(
    call('insert_canvas_elements', {
      ...request,
      elements: [...request.elements, request.elements[0]],
    }),
  );
  assert.deepEqual(version(await read()), before);
  const { ids, version: saved } = await call('insert_canvas_elements', request);
  assert.equal(new Set(Object.values(ids)).size, 5);
  assert.equal(saved, before.ifVersion + 1);
  await assert.rejects(call('insert_canvas_elements', request), /changed/);
  const current = await read();
  const get = (p, key) => p.sections.find((n) => n.id === ids[key]);
  assert.equal(get(current, 'heading').parentId, ids.card);
  assert(get(current, 'back').linkTo.endsWith(ids.card));
  assert.deepEqual(
    (await call('localize_page_media', { ...version(current), scanOnly: true }))
      .sources,
    [remote],
  );
  await call('update_section', {
    ...version(current),
    id: ids.heading,
    changes: { title: 'Changed' },
  });
  const edited = await read();
  assert.equal(get(edited, 'heading').title, 'Changed');
  assert.deepEqual(get(edited, 'back'), get(current, 'back'));
  await assert.rejects(
    call('import_external_media', { page, urls: ['http://example.org/a.png'] }),
    /HTTPS/,
  );
  await assert.rejects(
    call('insert_canvas_elements', {
      ...version(edited),
      elements: [
        {
          key: 'img',
          kind: 'image',
          props: { src: 'https://127.0.0.1/asset.png' },
        },
      ],
    }),
  );
  assert.deepEqual(version(await read()), version(edited));
} finally {
  server.close();
  server.closeAllConnections();
}

const dataDir = await mkdtemp(path.resolve('work/test-imports-'));
await mkdir(path.join(dataDir, 'media'));
const db = new DatabaseSync(':memory:');
const fail = (status, message) => Object.assign(Error(message), { status });
const uploads = createMcpMedia({ db, dataDir, fail });
const run = mediaImporter({
  db,
  dataDir,
  fail,
  environment: {},
  uploads,
  download: async (url, folder, options) => {
    assert.equal(options.mediaImport, true);
    const file = path.join(folder, path.basename(url));
    const bytes = url.endsWith('.svg')
      ? Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">' +
            (url.endsWith('unsafe.svg')
              ? '<script/>'
              : '<rect width="48" height="48"/>') +
            '</svg>',
        )
      : Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/0YQAAAAASUVORK5CYII=',
          'base64',
        );
    await writeFile(file, bytes);
    return { file, size: bytes.length };
  },
});
const owner = { id: 'test', project_id: 'p' };
const fetchFiles = (urls, user = owner) => run(urls, user, 'home', () => {});
const [first] = await fetchFiles([remote]);
assert.match(first.url, /^\/api\/media\/.*\.png$/);
const [second] = await fetchFiles([remote + '2.png']);
assert.equal(second.reused, true);
assert.equal(second.url, first.url);
assert.notEqual(
  (await fetchFiles([remote], { id: 'else', project_id: 'other' }))[0].url,
  first.url,
);
let vector;
const [converted] = await run(
  [remote + '.svg'],
  owner,
  'home',
  () => {},
  (url, drawing) => {
    assert.equal(url, remote + '.svg');
    vector = drawing;
  },
);
assert.equal(vector.parts.length, 1);
assert.equal(converted.convertedFrom, 'svg');
assert.equal(converted.type, 'image/webp');
// Run the actual MCP creation handlers with a local fixture download.
// Exercise SVG promotion, library deduplication, CSS and single-object calls.
let saved = { layout: structuredClone(emptyLayout), version: 0 };
const tools = {
  add_section: { inputSchema: { properties: { kind: { enum: [] } } } },
  update_section: { inputSchema: { properties: {} }, run: (args) => args },
};
bindCanvasCreation({
  tools,
  link: owner,
  fail,
  page: (slug) => slug,
  project: { select: { get: () => undefined } },
  mediaUploads: { importExternal: run },
  editableKeys: new Set(['src', 'alt', 'name', 'html', 'css']),
  readLayout: () => saved,
  writeLayout: (_, apply) => {
    saved = { layout: apply(saved.layout), version: saved.version + 1 };
  },
  guard: () => {},
  seen: () => {},
});
const result = await tools.insert_canvas_elements.run({
  page: 'home',
  ifVersion: 0,
  designVersion: 0,
  elements: [
    {
      key: 'badge',
      kind: 'image',
      props: { src: remote + '.svg', alt: 'Badge' },
    },
    {
      key: 'photo',
      kind: 'html',
      props: { html: '<img alt="Detail" src="' + remote + '">' },
    },
    {
      key: 'chart',
      kind: 'html',
      props: {
        html: '<canvas></canvas>',
        codeReason: 'Interactive diagram',
        css: 'canvas {background-image:url(' + remote + ')}',
      },
    },
  ],
});
assert.equal(result.imported.length, 2);
assert.equal(result.editability.vectorParts, 1);
assert.deepEqual(result.editability.externalMedia, []);
assert.equal(result.editability.codeDependent.length, 1);
const [badge, photo, chart] = saved.layout.nodes;
assert.equal(badge.kind, 'shape');
assert.equal(badge.alt, 'Badge');
assert.equal(badge.src, converted.url);
assert.equal(photo.kind, 'image');
assert.equal(photo.src, first.url);
assert(chart.css.includes(first.url));
const added = await tools.add_section.run({
  page: 'home',
  kind: 'image',
  src: remote,
});
assert.equal(added.imported[0].url, first.url);
const edited = await tools.update_section.run({
  page: 'home',
  ifVersion: saved.version,
  designVersion: 0,
  id: added.id,
  changes: { src: remote },
});
assert.equal(edited.changes.src, first.url);
await assert.rejects(fetchFiles([remote + 'unsafe.svg']), /convert/);
assert.deepEqual(await readdir(path.join(dataDir, 'mcp-uploads')), []);
const nodes = [
  { kind: 'image', src: remote },
  {
    kind: 'html',
    html:
      '<a href="' +
      remote +
      '"><img src="' +
      remote +
      '" srcset="' +
      remote +
      ' 1x"></a>',
    css: 'div{background:url(' + remote + ')}',
  },
];
const refs = collectMedia(nodes);
assert.deepEqual(refs.sources, [remote]);
refs.apply([first], fail);
assert.equal(nodes[0].src, first.url);
assert(nodes[1].html.includes('href="' + remote + '"'));
assert(nodes[1].html.includes('srcset="' + first.url + ' 1x"'));
assert(nodes[1].css.includes(first.url));
const markup = {
  kind: 'html',
  html:
    '<!-- <img src="https://example.org/comment"> --><img src=' +
    remote +
    ' title=\'test src="https://example.org/title"\'><script>const x="url(https://example.org/demo)"</script><video poster="' +
    remote +
    '"></video><style>p{background:url(' +
    remote +
    ')}</style>',
  css: '@font-face{src:url(https://example.org/type.woff2)}',
};
const resources = collectMedia([markup]);
assert.deepEqual(resources.sources, [remote]);
resources.apply([first], fail);
assert.equal(markup.html.split(first.url).length, 4);
assert(markup.html.includes('url(https://example.org/demo)'));
assert.throws(
  () => collectMedia([{ kind: 'video', src: remote }]).apply([first], fail),
  /not a video/,
);
let checks = 0;
await assert.rejects(
  run([remote], owner, 'home', () => {
    if (++checks === 3) throw fail(403, 'Revoked');
  }),
  /Revoked/,
);
assert.deepEqual(await readdir(path.join(dataDir, 'mcp-uploads')), []);
db.close();
console.log(
  'PASS independent canvas creation and edits, scopes, stale versions, atomic failure, library imports, deduplication, SVG conversion and reference rewriting.',
);
