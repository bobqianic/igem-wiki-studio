import assert from 'node:assert/strict';
import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  symlink,
  access,
} from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { createWriteStream } from 'node:fs';
import { extractZip } from '../upload-helper/files.mjs';
import { createBundleExports } from '../selfhost-dist/server/export-bundles.mjs';
import {
  templateDefaults,
  templates,
} from '../selfhost-dist/server/shared.mjs';
import {
  igemURL,
  externalResources,
  withoutGoogleFontImports,
} from './igem-resources.mjs';

assert.ok(igemURL('https://teams.igem.org/wiki/6377/attributions'));
assert.ok(!igemURL('https://igem.org.evil.example/file'));
assert.ok(!igemURL('https://igem.org@evil.example/file'));
assert.deepEqual(
  externalResources(
    '<a href="https://example.org/paper">Citation</a><img src="https://elsewhere.example/p.png"><iframe src="https://www.youtube.com/embed/x"></iframe><style>@import "https://external.example/font.css";</style>',
  ),
  [
    'https://elsewhere.example/p.png',
    'https://www.youtube.com/embed/x',
    'https://external.example/font.css',
  ],
);
assert.equal(
  withoutGoogleFontImports(
    '@import url("https://fonts.googleapis.com/css2?family=Test:wght@400;500&display=swap"); h1 {color: purple}',
  ).trim(),
  'h1 {color: purple}',
);

// Exercise the actual server ZIP before simulating changes to the checkout.
const scratch = await mkdtemp(path.resolve('work/igem-source-build-'));
const checkout = path.join(scratch, 'checkout');
const bundles = createBundleExports({
  dataDir: scratch,
  clientDir: path.resolve('selfhost-dist/client'),
  fontFetcher: async () => {
    throw Error('Unexpected font request');
  },
  remoteDownloader: async () => {
    throw Error('Unexpected external asset');
  },
});
const zip = path.join(scratch, 'source.zip');
try {
  const userId = 'source-check',
    projectId = 'test',
    team = 'imperial-college';
  const values = templateDefaults('notebook-purple');
  const plan = await bundles.prepare({
    userId,
    project: { id: projectId, name: 'Source test' },
    values,
    template: templates['notebook-purple'],
    team: 'https://2027.igem.wiki/' + team + '/',
  });
  const stream = createWriteStream(zip);
  stream.writeHead = () => {};
  await bundles.download({
    id: plan.id,
    key: 'source',
    userId,
    projectId,
    res: stream,
  });
  await extractZip(zip, checkout);
} finally {
  bundles.close();
}
await access(path.join(checkout, 'LICENSE'));
await access(path.join(checkout, 'scripts/source-parts.mjs'));
await access(path.join(checkout, 'scripts/competition.mjs'));
const exportedTarget = JSON.parse(await readFile(path.join(checkout, 'publication/config.json'),'utf8'));
assert.equal(exportedTarget.year,'2027');
assert.equal(exportedTarget.repository,'https://gitlab.igem.org/2027/imperial-college');
// Use the already-installed locked dependencies locally; the CI job runs npm ci.
await symlink(
  path.resolve('node_modules'),
  path.join(checkout, 'node_modules'),
  process.platform === 'win32' ? 'junction' : 'dir',
);
// Exercise edits made directly in the source as well as the original files.
const values = templateDefaults('notebook-purple');
values['site:header'] = JSON.stringify({
  loading: {
    enabled: true,
    animation: 'vector',
    customHtml: '<svg><desc>' + 'Loading '.repeat(1700) + '</desc></svg>',
  },
});
assert.ok(values['site:header'].length > 12000);
const layout = JSON.parse(values['layout:home']);
layout.nodes.push({
  id: 'audio-test',
  kind: 'audio',
  title: 'Interview recording',
  body: '',
  src: '/api/media/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.mp3',
  caption: '',
  alt: '',
  span: 12,
  align: 'left',
  background: '',
  padding: 0,
  hidden: false,
});
layout.order.push('audio-test');
values['layout:home'] = JSON.stringify(layout);
const input = { format: 'prion-wiki-source', version: 1, values };
await writeFile(
  path.join(checkout, 'publication/content.json'),
  JSON.stringify(input),
);
const template = JSON.parse(await readFile('app/template-data.json', 'utf8'))[
  'notebook-purple'
];
const map = {};
const { source: searchSource } = JSON.parse(
  await readFile(path.join(checkout, 'publication/search.json'), 'utf8'),
);
map[searchSource] =
  'https://static.igem.wiki/teams/6377/test-fixture/' +
  path.basename(searchSource);

function walk(n) {
  if (!n || typeof n !== 'object') return;
  if (n.a?.src?.startsWith('/templates/'))
    map[n.a.src] =
      'https://static.igem.wiki/teams/6377/test-fixture/' +
      path.basename(n.a.src);
  n.c?.forEach(walk);
}
template.pages.forEach((p) => p.layers.forEach((l) => walk(l.ast)));
const { publicationRuntime } = await import('./publication-runtime.mjs');
for (const asset of publicationRuntime)
  map[asset.source] =
    'https://static.igem.wiki/teams/6377/runtime/' +
    path.basename(asset.source);
const { templateFonts, siteIcon } = await import('./export-media.mjs');
map[siteIcon(values)] = 'https://static.igem.wiki/teams/6377/icons/favicon.svg';
for (const font of templateFonts(values))
  map[font.source] =
    'https://static.igem.wiki/teams/6377/test-fixture/' +
    path.basename(font.source);
map[layout.nodes.at(-1).src] = 'https://video.igem.org/videos/embed/test-audio';
await writeFile(
  path.join(checkout, 'publication/media-map.json'),
  JSON.stringify(map),
);
await writeFile(
  path.join(checkout, 'publication/fonts.css'),
  '@font-face {font-family: "DM Sans";src:url("https://static.igem.wiki/teams/6377/test-fixture/dm-sans.woff2")}',
);
await writeFile(
  path.join(checkout, 'publication/config.json'),
  JSON.stringify({
    teamSlug: 'imperial-college',
    year: exportedTarget.year,
    repository: exportedTarget.repository,
    source: 'publication/content.json',
    mediaMap: 'publication/media-map.json',
    review: 'publication/review.json',
    attributionUrl: 'https://teams.igem.org/wiki/6377/attributions',
    requiredPages: [],
    fontCss: 'publication/fonts.css',
  }),
);
const run = () =>
  spawnSync(process.execPath, ['scripts/build-igem.mjs'], {
    cwd: checkout,
    encoding: 'utf8',
  });
let result = run();
assert.equal(result.status, 0, result.stdout + result.stderr);
const report = JSON.parse(
  await readFile(
    path.join(checkout, 'igem-build/publication-report.json'),
    'utf8',
  ),
);
assert.equal(report.pageCount, 20);
assert.ok(report.artifact.fits && report.artifact.conservativeBytes < 5242880);
await assert.rejects(
  access(path.join(checkout, 'igem-build/public/assets/pdfjs')),
);
await access(path.join(checkout, 'igem-build/public/assets/site-loading.js'));
assert.deepEqual(report.issues, []);
assert.equal(report.submissionReady, false);
assert.equal(report.recordingTodos.length, 1);
const html = await readFile(
  path.join(checkout, 'igem-build/public/index.html'),
  'utf8',
);
assert.match(html, /data-recording-todo="audio"/);
assert.ok(
  html.includes(
    '<link rel="icon" href="https://static.igem.wiki/teams/6377/icons/favicon.svg">',
  ),
);
assert.ok(!html.includes('fonts.googleapis.com'));
assert.ok(!/src="\/api\/media\//.test(html));
assert.ok(!html.includes('<audio'));
assert.match(html, /href="\/imperial-college\/engineering\//);
await assert.rejects(access(path.join(checkout, 'public')));
assert.equal(
  await readFile(path.join(checkout, 'igem-build/public/LICENSE'), 'utf8'),
  await readFile('publication/wiki-LICENSE.txt', 'utf8'),
);
const ci = await readFile(
  path.join(checkout, 'igem-build/.gitlab-ci.yml'),
  'utf8',
);
assert.match(ci, /npm ci --include=dev/);
assert.match(ci, /node scripts\/build-igem.mjs/);
assert.match(ci, /publish: igem-build\/public/);
assert.match(ci, /CI_COMMIT_BRANCH == "main"/);
// A valid project with unhosted, distinct large blocks must fail even
// outside CI. Use highly compressible data to exercise the raw size guard.
const { partitionSource } = await import('./source-parts.mjs');
const large = structuredClone(input);
large.values['layout:home'] = JSON.stringify({
  ...layout,
  nodes: [],
  order: [],
});
for (const [i, key] of Object.keys(large.values)
  .filter((k) => k.startsWith('layout:'))
  .slice(0, 14)
  .entries()) {
  const page = JSON.parse(large.values[key]);
  const id = 'oversize-' + i;
  page.nodes.push({
    id,
    kind: 'html',
    html: '<div>' + i + 'a'.repeat(400000) + '</div>',
    title: '',
    body: '',
    src: '',
    alt: '',
    caption: '',
    span: 12,
    align: 'left',
    background: '',
    padding: 0,
    hidden: false,
  });
  page.order.push(id);
  large.values[key] = JSON.stringify(page);
}
for (const file of partitionSource(large)) {
  const dest = path.join(checkout, file.path);
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, file.content);
}
const over = spawnSync(
  process.execPath,
  ['scripts/build-igem.mjs', '--out', 'large-build'],
  {
    cwd: checkout,
    encoding: 'utf8',
    env: { ...process.env, IGEM_ARTIFACT_BUDGET_BYTES: '0' },
  },
);
assert.equal(over.status, 2, over.stdout + over.stderr);
const blocked = JSON.parse(
  await readFile(
    path.join(checkout, 'large-build/publication-report.json'),
    'utf8',
  ),
);
assert.deepEqual(blocked.issues, []);
assert.equal(blocked.contentReady, true);
assert.equal(blocked.submissionReady, false);
assert.equal(blocked.artifact.fits, false);
console.log(
  'Passed long loading header, no unused PDF resources and strict local artifact ceiling.',
);
input.media = {};
await writeFile(
  path.join(checkout, 'publication/content.json'),
  JSON.stringify(input),
);
result = run();
assert.notEqual(result.status, 0);
assert.match(result.stderr, /portable\/private snapshot/);
console.log(
  'PASS: clean source-only 20-page build with CC BY 4.0 LICENSE, mapped static media and recording TODOs; font replacement, resource checks, build without review checkboxes and private-snapshot rejection. No real uploads or credentials used.\n' +
    checkout,
);
