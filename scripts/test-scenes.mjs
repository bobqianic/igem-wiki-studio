import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { extractZip } from '../upload-helper/files.mjs';
import path from 'node:path';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
import {
  importVector,
  validVector,
  interpolate,
} from '../selfhost-dist/server/shared.mjs';

const svg =
  '<svg viewBox="0 0 120 80"><g fill="#112233"><path d="M0 0H100V30Z"/><circle cx="25" cy="25" r="8"/></g></svg>';
const v = importVector(svg);
assert(validVector(v));
assert.equal(v.parts[1].parent, v.parts[0].id);
for (const bad of [
  '<image href="url"/>',
  '<script/>',
  '<path d="M1 2" onload="foo"/>',
  '<path d="M1 2" fill="url(#remote)"/>',
])
  assert.throws(() =>
    importVector(svg.replace('<circle cx="25" cy="25" r="8"/>', bad)),
  );
assert.equal(
  interpolate(
    [
      { at: 0, x: -10 },
      { at: 100, x: 30 },
    ],
    50,
  ).x,
  10,
);
const dir = await mkdtemp(path.resolve('work/test-scenes-'));
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
try {
  const fixture = studioFixture(origin),
    id = await fixture.project('blank'),
    owner = await fixture.link(id, 'standard'),
    viewer = await fixture.link(id, 'readonly'),
    scoped = await fixture.link(id, 'standard', 'home');
  const page = 'home';
  const read = () => owner.call('get_page', { page });
  const version = async () => {
    const s = await read();
    return { page, ifVersion: s.version, designVersion: s.designVersion };
  };
  const scene = { distance: 130, mobileDistance: 80, pin: true };
  const track = {
    desktop: [
      { at: 0, x: 20, easing: [0.42, 0, 1, 1] },
      { at: 36.5, rotate: 20, easing: 'hold' },
      { at: 100, x: 0, scale: 1.3, opacity: 0.5 },
    ],
  };
  const constraints = {
    desktop: { right: 4, width: 42 },
    mobile: { left: 4, width: 90, ratio: 1.25 },
  };
  const { ids } = await owner.call('insert_canvas_elements', {
    ...(await version()),
    elements: [
      { key: 'panel', kind: 'section', props: { scene } },
      { key: 'drawing', parent: 'panel', kind: 'html', props: { html: svg } },
      {
        key: 'note',
        parent: 'panel',
        kind: 'text',
        props: {
          title: 'Hello',
          constraints,
          track,
          playback: { trigger: 'hover', duration: 2.5 },
        },
      },
    ],
  });
  assert.deepEqual(
    (await read()).sections.find((n) => n.id === ids.note).playback,
    { trigger: 'hover', duration: 2.5 },
  );
  const playback = {
    trigger: 'load',
    duration: 4,
    start: 1.25,
    trimIn: 12.5,
    trimOut: 80,
    reverse: true,
    loop: true,
    alternate: true,
  };
  const args = {
    ...(await version()),
    updates: [
      { id: ids.drawing, importSvg: true, track, constraints, playback },
      {
        id: ids.note,
        playback: { trigger: 'enter', duration: 1.5 },
        track: {
          mobile: [
            { at: 0, easing: 'ease-in-out' },
            { at: 100, rotate: 90 },
          ],
        },
      },
    ],
  };
  await assert.rejects(viewer.call('update_scene_objects', args));
  await assert.rejects(
    scoped.call('update_scene_objects', { ...args, page: 'secondary' }),
  );
  await owner.call('update_scene_objects', args);
  await assert.rejects(owner.call('update_scene_objects', args));
  const readDrawing = async () =>
    (await read()).sections.find((n) => n.id === ids.drawing);
  const art = await readDrawing();
  assert.deepEqual(art.track, track);
  assert.deepEqual(art.playback, playback);
  assert.deepEqual(
    (await read()).sections.find((n) => n.id === ids.note).track,
    args.updates[1].track,
  );
  assert.deepEqual(art.vector, v);
  assert.deepEqual(art.constraints, constraints);
  const secondsTrack = {
    desktop: [
      { seconds: 0, opacity: 0.25 },
      { seconds: 1.5, x: 40, easing: 'ease-in' },
      { seconds: 4, x: 20 },
    ],
  };
  await owner.call('update_scene_objects', {
    ...(await version()),
    updates: [{ id: ids.drawing, track: secondsTrack }],
  });
  assert.deepEqual((await readDrawing()).track.desktop, [
    { at: 0, opacity: 0.25 },
    { at: 37.5, x: 40, easing: 'ease-in' },
    { at: 100, x: 20 },
  ]);
  const patch = {
    id: ids.drawing,
    partId: 'part2',
    partChanges: { fill: '#112244' },
  };
  await owner.call('update_scene_objects', {
    ...(await version()),
    updates: [patch],
  });
  assert.equal((await readDrawing()).vector.parts[1].fill, '#112244');
  const base = await version();
  for (const invalid of [
    { playback: { trigger: 'load', start: -1 } },
    { playback: { trigger: 'load', trimIn: 90, trimOut: 60 } },
    { playback: { trigger: 'scroll', scrollSpan: 51, start: 50 } },
    { track: { desktop: [{ seconds: 0 }, { seconds: 4.01 }] } },
    { track: { desktop: [{ seconds: 0, at: 0 }, { seconds: 4 }] } },
    { track: secondsTrack, playback: null },
    { track: secondsTrack, playback: { trigger: 'scroll' } },
    { playback: { trigger: 'click', duration: -1 } },
    { playback: { trigger: 'scroll', loop: true } },
    { playback: { trigger: 'other' } },
    { track: { desktop: [{ at: 50 }, { at: 30 }] } },
    { track: { desktop: [{ at: 0, easing: 'not-a-curve' }, { at: 100 }] } },
    { track: { desktop: [{ at: 0, easing: [0, 1, 2, 3] }, { at: 100 }] } },
    { constraints: { tablet: { right: 10, left: 10, width: 150 } } },
    { vector: { ...v, parts: [{ id: 'x', tag: 'script' }] } },
    { scene },
  ])
    await assert.rejects(
      owner.call('update_scene_objects', {
        ...base,
        updates: [
          { ...patch, partChanges: { fill: '#bea540' } },
          { id: ids.drawing, ...invalid },
        ],
      }),
    );
  assert.deepEqual(await version(), base);
  const release = new URL(
    (
      await owner.call('export_website', {
        format: 'portable',
        base: '/motion/',
      })
    ).url,
  );
  const responseZip = await fetch(origin + release.pathname + release.search);
  assert.equal(responseZip.status, 200);
  const zip = path.join(dir, 'motion.zip'),
    folder = path.join(dir, 'export');
  await writeFile(zip, Buffer.from(await responseZip.arrayBuffer()));
  await extractZip(zip, folder);
  const home = await readFile(path.join(folder, 'index.html'), 'utf8');
  const exported = Array.from(
    home.matchAll(/data-track-playback="([^"]+)"/g),
    (m) => JSON.parse(m[1].replaceAll('&quot;', '"')),
  );
  assert.deepEqual(
    exported.find((p) => p.trigger === 'load'),
    playback,
  );
  assert.deepEqual(
    exported.find((p) => p.trigger === 'enter'),
    { trigger: 'enter', duration: 1.5 },
  );
  assert(home.includes('37.5'));
  console.log(
    'PASS MCP keyframes in seconds, trigger settings, invalid-time rejection and portable animation export',
  );
  const check = await viewer.call('start_visual_check', { page });
  const ticket = check.ticket;
  await assert.rejects(owner.call('get_visual_report', { ticket }));
  const url = new URL(check.url);
  url.port = String(server.address().port); // The fixture advertises port 0 before listen().
  url.pathname = '/mcp/visual-report';
  url.searchParams.set('ticket', ticket);
  const post = async (data) =>
    fetch(url, {
      method: 'POST',
      headers: { origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        page,
        version: base.ifVersion,
        designVersion: base.designVersion,
        ...data,
      }),
    });
  assert.equal((await post({ rows: [] })).status, 400);
  const report = {
    width: 390,
    height: 844,
    scrollY: 0,
    pageWidth: 390,
    pageHeight: 1510,
    rows: [
      { id: ids.drawing, x: 40, y: 35, width: 270, height: 150, issues: [] },
    ],
  };
  assert.equal((await post(report)).status, 200);
  assert.deepEqual(
    (await viewer.call('get_visual_report', { ticket })).rows,
    report.rows,
  );
  assert.equal((await post({ image: 'invalid' })).status, 400);
  assert.equal((await post({ image: '/9j/2Q==' })).status, 200);
  const response = await viewer.rpc('tools/call', {
    name: 'get_visual_report',
    arguments: { ticket, image: true },
  });
  assert.equal(response.content[1].data, '/9j/2Q==');
  await owner.call('update_section', {
    ...base,
    id: ids.note,
    changes: { track: null },
  });
  await assert.rejects(viewer.call('get_visual_report', { ticket }));
  console.log(
    'PASS SVG conversion, sanitized parts, responsive tracks, version checks, atomic updates, scope, live report ownership and freshness',
  );
} finally {
  server.close();
  server.closeAllConnections();
}
