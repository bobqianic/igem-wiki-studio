import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { createBundleExports } from '../selfhost-dist/server/export-bundles.mjs';
import {
  validateDesign,
  templates,
  templateDefaults,
  newNode,
  emptyLayout,
} from '../selfhost-dist/server/shared.mjs';
import { templateFonts } from '../selfhost-dist/server/export-media.mjs';
import { manifest } from '../upload-helper/files.mjs';

const dir = await mkdtemp(path.resolve('work/image-display-export-'));
await mkdir(path.join(dir, 'media'));
const sharp = createRequire(
  new URL(
    '../selfhost-dist/server/image-runtime/' +
      process.platform +
      '-' +
      process.arch +
      '/package.json',
    import.meta.url,
  ),
)('sharp');
const original = await sharp({
  create: { width: 2400, height: 3600, channels: 3, background: '#d4618a' },
})
  .jpeg()
  .toBuffer();
const source = '/api/media/aaaa-bbbb.jpg';
await writeFile(path.join(dir, 'media/aaaa-bbbb.jpg'), original);
const values = templateDefaults('notebook-white');
const node = {
  ...newNode('portrait', 'image'),
  src: source,
  alt: 'Quality portrait',
  imageCrop: { x: 0.1, y: 0.2, width: 0.6, height: 0.5 },
  imageAspect: 1.4,
  span: 4,
  minHeight: 360,
};
values['layout:home'] = JSON.stringify({
  ...emptyLayout,
  nodes: [node],
  order: [node.id],
});
values['site:design'] = JSON.stringify({
  schema: 1,
  theme: {},
  components: [
    {
      id: 'diagram-copy',
      name: 'Copied diagram',
      blocks: [
        {
          id: 'diagram',
          kind: 'svg',
          canvas: {
            x: 384.25,
            y: 269.75,
            w: 215.5,
            h: 110,
            styles: [
              {
                path: '',
                values: {
                  'padding-right': '7.25px',
                  'font-family': '"Libre Caslon Display", serif',
                  'animation-name': 'originalSlide',
                  'animation-duration': '3s',
                },
              },
            ],
            keyframes: [
              {
                name: 'originalSlide',
                steps: [
                  { offset: 0, values: { transform: 'translateX(12px)' } },
                  { offset: 1, values: { transform: 'translateX(0px)' } },
                ],
              },
            ],
          },
          motion: { preset: 'pulse', loop: true, duration: 1200 },
          artwork: {
            markup:
              '<svg viewBox="0 0 80 60"><circle cx="10" cy="10" r="8"/></svg>',
            javascript:
              "root.querySelector('circle').animate([{opacity:.4},{opacity:1}],{duration:500,iterations:Infinity})",
          },
        },
      ],
    },
  ],
  placements: [
    {
      id: 'graphic-copy',
      component: 'diagram-copy',
      scope: 'home',
      slot: 'top',
    },
  ],
  mounts: [
    {
      page: 'home',
      source: node.id,
      parent: '',
      x: 22,
      y: 55,
      w: 220,
      h: 180,
      styles: [
        {
          path: '',
          values: {
            'border-radius': '17.5px',
            'background-color': 'rgb(1, 2, 3)',
          },
        },
      ],
    },
  ],
  rules: [
    {
      target: node.id,
      scope: 'home',
      rotation: -37.5,
      flipX: true,
      compactBox: { rotation: 15, flipY: true },
    },
  ],
});
assert.deepEqual(
  templateFonts({
    'site:template': 'blank',
    'site:design': values['site:design'],
  }).map((font) => font.family),
  ['Libre Caslon Display'],
);
const checked = JSON.parse(values['site:design']);
validateDesign(checked);
checked.components[0].blocks[0].canvas.keyframes[0].steps[0].values.transform =
  'url(https://example.org)';
assert.throws(() => validateDesign(checked), /Invalid copied animation/);
const exporter = createBundleExports({
  dataDir: dir,
  clientDir: path.resolve('selfhost-dist/client'),
});
const input = {
  userId: 'quality',
  project: { id: 'quality', name: 'Quality test' },
  team: 'imperial-college',
  values,
  template: templates['notebook-white'],
};
const unpack = async (plan, key, output) => {
  const file = path.join(dir, key + '-' + path.basename(output) + '.zip');
  const stream = createWriteStream(file);
  stream.writeHead = () => {};
  await exporter.download({
    id: plan.id,
    key,
    userId: input.userId,
    projectId: input.project.id,
    res: stream,
  });
  const result = spawnSync('python', ['-m', 'zipfile', '-e', file, output], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
};
try {
  const plan = await exporter.prepare(input);
  const sourceDir = path.join(dir, 'source'),
    assetsDir = path.join(dir, 'assets');
  // Expiring the disposable cache cannot damage an already prepared export.
  await rm(path.join(dir, 'image-previews'), { recursive: true, force: true });
  await unpack(plan, 'source', sourceDir);
  await unpack(plan, 'assets', assetsDir);
  const rows = await manifest(sourceDir, { assets: assetsDir });
  const display = rows.filter((r) => r.source.startsWith(source + '?preview='));
  assert.equal(display.length, 2);
  for (const row of display) {
    const size = Number(/preview=(\d+)/.exec(row.source)[1]);
    const meta = await sharp(row.localFile).metadata();
    assert.equal(meta.height, size);
    assert.ok((await readFile(row.localFile)).length < 9_900_000);
  }
  const copiedOriginal = rows.find((r) => r.source === source);
  assert.deepEqual(await readFile(copiedOriginal.localFile), original);
  const repeated = await exporter.prepare(input);
  const repeatedDir = path.join(dir, 'again');
  await unpack(repeated, 'assets', repeatedDir);
  for (const row of display)
    assert.deepEqual(
      await readFile(row.localFile),
      await readFile(path.join(repeatedDir, row.file)),
    );
  const map = Object.fromEntries(
    rows.map((r) => [
      r.source,
      'https://static.igem.wiki/teams/6377/wiki/images/' +
        path.basename(r.file || 'external.svg'),
    ]),
  );
  const mapFile = path.join(dir, 'map.json');
  await writeFile(mapFile, JSON.stringify(map));
  const output = path.join(dir, 'published');
  const compiled = spawnSync(
    process.execPath,
    [
      'scripts/export-static.mjs',
      '--snapshot',
      path.join(sourceDir, 'publication/content.json'),
      '--media-map',
      mapFile,
      '--base',
      '/imperial-college/',
      '--out',
      output,
      '--igem',
    ],
    { encoding: 'utf8' },
  );
  assert.ok(
    [0, 2].includes(compiled.status),
    compiled.stdout + compiled.stderr,
  );
  const html = await readFile(path.join(output, 'public/index.html'), 'utf8');
  // The publisher extracts design rules to shared stylesheets.
  const links = [
    ...html.matchAll(
      /href="\/imperial-college\/(assets\/shared\/[^"]+\.css)"/g,
    ),
  ];
  const css = [
    html,
    ...(await Promise.all(
      links.map(([, file]) =>
        readFile(path.join(output, 'public', file), 'utf8'),
      ),
    )),
  ].join('\n');
  assert.ok(
    html.includes('data-canvas-moved="portrait"'),
    'moved image survives export',
  );
  assert.ok(html.includes('data-canvas-copy="1"'), 'copied object rendered');
  assert.match(css, /@keyframes studio-copy-graphic-copy-diagram-0/);
  assert.match(css, /animation-name:\s*studio-copy-graphic-copy-diagram-0/);
  assert.ok(
    html.includes('data-fx="pulse"') && html.includes('data-fx-repeat="yes"'),
    'copied effect repeats',
  );
  assert.ok(
    html.includes('ds-art-frame') && html.includes('iterations:Infinity'),
    'scripted artwork retained',
  );
  assert.match(css, /left:\s*384\.25px/, 'copied position');
  assert.match(css, /padding-right:\s*7\.25px/, 'copied styling');
  assert.match(css, /border-radius:\s*17\.5px/, 'appearance survives export');
  assert.match(css, /rotate:\s*-37\.5deg/, 'desktop rotation survives export');
  assert.match(css, /scale:\s*-1 1/, 'horizontal flip survives export');
  assert.match(css, /rotate:\s*15deg/, 'compact rotation survives export');
  assert.match(css, /scale:\s*1 -1/, 'vertical flip survives export');
  const tag = /<img\b[^>]*alt="Quality portrait"[^>]*>/.exec(html)?.[0];
  assert.ok(tag, 'portrait is exported');
  assert.match(
    tag,
    /object-view-box:\s*inset\(/,
    'non-destructive crop survives export',
  );
  assert.match(tag, /aspect-ratio:\s*1\.4/, 'image retains its frame ratio');
  assert.ok(tag.includes('data-image-small="' + map[display[0].source] + '"'));
  assert.ok(tag.includes('data-image-large="' + map[display[1].source] + '"'));
  assert.ok(
    tag.includes('srcSet="' + map[display[1].source] + ' 1x"') ||
      tag.includes('srcset="' + map[display[1].source] + ' 1x"'),
  );
  assert.ok(
    html.includes('href="' + map[source] + '"'),
    'original link remains original',
  );
  assert.ok(!tag.includes('/api/media/'), 'published display URLs are hosted');
  console.log(
    'PASS: upload helper accepts both display copies; cache eviction cannot break prepared exports; repeat exports reproduce bytes; original download retained; published image selects hosted display copies.',
  );
} finally {
  exporter.close();
}
