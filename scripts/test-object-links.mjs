import assert from 'node:assert/strict';
import { localEditor } from '../scripts/preview-studio.mjs';
import { studioFixture } from '../scripts/studio-mcp-fixture.mjs';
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
  const photo = await owner.call('upload_media', {
    page: 'home',
    name: 'figure.png',
    base64:
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXs8AAAAASUVORK5CYII=',
  });
  const { ids } = await insert('home', [
    {
      key: 'words',
      kind: 'text',
      props: {
        name: 'Feature heading',
        body: 'Explore our findings',
        fontSize: 24,
        span: 4,
        minHeight: 118,
        padding: 18,
        background: '#ebeafd',
      },
    },
    {
      key: 'badge',
      kind: 'shape',
      props: {
        name: 'Blue badge',
        shape: 'rectangle',
        span: 4,
        minHeight: 118,
        background: '#3763bd',
        objectLink: result.href,
      },
    },
    {
      key: 'photo',
      kind: 'image',
      props: {
        name: 'Photograph',
        alt: 'Team photo',
        span: 4,
        minHeight: 118,
        src: photo.url,
        objectLink: '#{{main}}',
      },
    },
    button('link', 'Description', 'https://example.org/description/'),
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

  const getNode = (data, key) => data.sections.find((n) => n.id === ids[key]);
  assert.equal(getNode(home, 'photo').objectLink, '#' + local.anchor);
  assert.equal(getNode(home, 'badge').objectLink, result.href);
  async function update(key, changes) {
    const { version, designVersion } = await read('home');
    return owner.call('update_section', {
      page: 'home',
      id: ids[key],
      ifVersion: version,
      designVersion,
      changes,
    });
  }
  const arrange = async (operation, targets, href) =>
    owner.call('arrange_objects', {
      page: 'home',
      version: (await read('home')).designVersion,
      operation,
      targets: targets.map((k) => ids[k]),
      href,
    });
  const external = 'https://example.org/news?edition=4';
  await update('words', { objectLink: external });
  await update('main', {
    objectLink: '/results',
    linkTo: external,
    linkLabel: 'More detail',
  });
  await owner.call('create_component', {
    page: 'home',
    version: (await read('home')).designVersion,
    component: {
      id: 'caption',
      name: 'Feature card',
      blocks: [
        { id: 'card', kind: 'stack', objectLink: result.href },
        { id: 'label', parent: 'card', kind: 'text', text: 'Card body' },
        {
          id: 'action',
          parent: 'card',
          kind: 'button',
          text: 'Card action',
          href: local.href,
        },
      ],
    },
    placement: {
      id: 'feature',
      component: 'caption',
      scope: 'home',
      slot: 'end',
    },
  });
  const copy = await owner.call('arrange_objects', {
    page: 'home',
    version: (await read('home')).designVersion,
    operation: 'duplicate',
    targets: [ids.words],
    boxes: [{ source: ids.words, x: 0, y: 0, w: 200, h: 118 }],
  });
  const { design } = await owner.call('get_template_structure', {
    page: 'home',
  });
  const placement = design.placements.find((p) => p.id === copy.instance);
  const duplicate = design.components.find((c) => c.id === placement.component)
    .blocks[0];
  assert.equal(duplicate.objectLink, external);
  assert.equal(duplicate.kind, 'text');
  await assert.rejects(update('badge', { objectLink: 'javascript:alert(1)' }));
  await assert.rejects(update('words', { objectLink: '/missing-page' }));
  await arrange('group', ['words', 'badge']);
  await assert.rejects(arrange('link_group', ['words'], 'javascript:alert(1)'));
  await assert.rejects(arrange('link_group', ['words'], '/missing-page'));
  await arrange('link_group', ['words'], local.href);
  const grouped = await read('home');
  for (const key of ['words', 'badge'])
    assert.equal(getNode(grouped, key).groupLink, local.href);
  async function exported(name) {
    const release = new URL(
      (
        await owner.call('export_website', {
          format: 'portable',
          base: '/team/',
        })
      ).url,
    );
    const res = await fetch(origin + release.pathname + release.search);
    assert.equal(res.status, 200);
    const zip = path.join(dir, name + '.zip'),
      folder = path.join(dir, name);
    await writeFile(zip, Buffer.from(await res.arrayBuffer()));
    await extractZip(zip, folder);
    const html = await readFile(path.join(folder, 'index.html'), 'utf8');
    const tagForBlock = (id) =>
      html.match(new RegExp('<[^>]*data-design-block="' + id + '"[^>]*>'))?.[0];
    assert(
      tagForBlock('card')?.includes(
        'data-object-href="/team/results/#' + result.anchor + '"',
      ),
      tagForBlock('card'),
    );
    assert(
      tagForBlock('action')?.includes('href="/team/#' + local.anchor + '"'),
      tagForBlock('action'),
    );
    assert(
      tagForBlock(duplicate.id)?.includes(
        'data-object-href="' + external + '"',
      ),
    );
    assert(
      html.includes('More detail') && html.includes('href="' + external + '"'),
    );
    return (key) => {
      const at = html.indexOf('data-layer-id="' + ids[key] + '"');
      assert(at >= 0, 'Missing exported layer ' + key);
      return html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
    };
  }
  const linked = await exported('linked');
  for (const key of ['words', 'badge']) {
    const tag = linked(key);
    assert(tag.includes('data-object-href="/team/#' + local.anchor + '"'), tag);
    assert(tag.includes('role="link"') && /tabindex="0"/i.test(tag), tag);
  }
  assert(
    linked('photo').includes('data-object-href="#' + local.anchor + '"'),
    linked('photo'),
  );
  await arrange('link_group', ['badge'], '');
  assert(!getNode(await read('home'), 'words').groupLink);
  await arrange('link_group', ['words'], '/results');
  await arrange('ungroup', ['badge']);
  const restored = await exported('restored');
  assert(
    restored('words').includes('data-object-href="' + external + '"'),
    restored('words'),
  );
  assert(
    restored('badge').includes(
      'data-object-href="/team/results/#' + result.anchor + '"',
    ),
    restored('badge'),
  );
  await update('words', { objectLink: null });
  assert(!getNode(await read('home'), 'words').objectLink);
  console.log(
    'PASS object and group destinations, removal, validation, ungrouping, subpath exports and preserved individual links.',
  );
} finally {
  server.close();
  server.closeAllConnections();
}
