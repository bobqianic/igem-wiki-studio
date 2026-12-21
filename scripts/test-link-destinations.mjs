import assert from 'node:assert/strict';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { extractZip } from '../upload-helper/files.mjs';
import path from 'node:path';
const dir = await mkdtemp(path.resolve('work/links-'));
const server = await localEditor(0, dir);
const origin = 'http://127.0.0.1:' + server.address().port;
const fixture = studioFixture(origin),
  id = await fixture.project('blank'),
  owner = await fixture.link(id, 'standard');
const read = (page) => owner.call('get_page', { page });
const insert = async (page, elements) => {
  const { version, designVersion } = await read(page);
  return owner.call('insert_canvas_elements', {
    page,
    ifVersion: version,
    designVersion,
    elements,
  });
};
const chapter = (key, title) => ({
  key,
  kind: 'section',
  props: {
    name: title,
    title,
    body: 'Section content for ' + title,
    padding: 44,
    minHeight: 325,
    layoutMode: 'flow',
  },
});
const group = Array.from({ length: 7 }, (_, i) =>
  chapter('chapter' + i, 'Chapter ' + (i + 1)),
);
const button = (key, label, linkTo) => ({
  key,
  kind: 'button',
  props: { name: label, linkLabel: label, linkTo },
});
try {
  await owner.call('create_page', { title: 'Results', slug: 'results' });
  const other = await insert('results', [
    ...group,
    chapter('goal', 'Conclusions'),
    ...group.slice(0, 4).map((v, i) => ({ ...v, key: 'tail' + i })),
  ]);
  const result = (await read('results')).linkTargets.find(
    (n) => n.label === 'Conclusions',
  );
  assert.equal(result.href, '/results#section-' + other.ids.goal);
  const { ids } = await insert('home', [
    button(
      'link',
      'Description',
      'https://example.org/description/',
    ),
    button('out', 'Go to results', result.href),
    ...group,
    chapter('main', 'Why bees matter'),
    chapter('later', 'Discussion'),
    chapter('summary', 'Summary'),
    chapter('end', 'Related work'),
  ]);
  const home = await read('home');
  const local = home.linkTargets.find((n) => n.label === 'Why bees matter');
  assert.equal(local.href, '/#section-' + ids.main);

  await owner.call('update_section', {
    page: 'home',
    ifVersion: home.version,
    designVersion: home.designVersion,
    id: ids.link,
    changes: { linkTo: local.href },
  });
  const verify = await read('home');
  assert.equal(
    verify.sections.find((n) => n.id === ids.link).linkTo,
    local.href,
  );
  assert.equal(
    verify.sections.find((n) => n.id === ids.out).linkTo,
    result.href,
  );
  const target = await read('results');
  await owner.call('update_section', {
    page: 'results',
    ifVersion: target.version,
    designVersion: target.designVersion,
    id: other.ids.goal,
    changes: { title: 'Renamed heading' },
  });
  assert.equal(
    (await read('results')).linkTargets.find(
      (n) => n.label === 'Renamed heading',
    ).href,
    result.href,
  );
  const release = new URL(
    (await owner.call('export_website', { format: 'portable', base: '/team/' }))
      .url,
  );
  const res = await fetch(origin + release.pathname + release.search);
  assert.equal(res.status, 200);
  const zip = path.join(dir, 'links.zip'),
    folder = path.join(dir, 'out');
  await writeFile(zip, Buffer.from(await res.arrayBuffer()));
  await extractZip(zip, folder);
  const html = await readFile(path.join(folder, 'index.html'), 'utf8');
  const destination = await readFile(
    path.join(folder, 'results', 'index.html'),
    'utf8',
  );
  assert(html.includes('id="' + local.anchor + '"'));
  assert(destination.includes('id="' + result.anchor + '"'));
  assert(
    html.includes('href="/team/#' + local.anchor + '"'),
    html.match(/href="[^"]*#section-[^"]*"/g)?.join(' '),
  );
  assert(
    html.includes('href="/team/results/#' + result.anchor + '"'),
    html.match(/href="[^"]*#section-[^"]*"/g)?.join(' '),
  );
  console.log(
    'PASS same-page and cross-page button links, MCP readback, renamed headings and nested portable export',
  );
} finally {
  server.close();
  server.closeAllConnections();
}
