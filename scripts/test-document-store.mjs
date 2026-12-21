import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createProjects } from '../selfhost-dist/server/projects.mjs';
import { createProjectPages } from '../selfhost-dist/server/project-pages.mjs';
import { createDocumentStore } from '../selfhost-dist/server/document-store.mjs';
import { newNode, validateLayout } from '../selfhost-dist/server/shared.mjs';

const db = new DatabaseSync(':memory:');
const fail = (status, message) => Object.assign(Error(message), { status });
try {
  db.exec(
    'CREATE TABLE blocks (id TEXT PRIMARY KEY, value TEXT, version INTEGER, author TEXT); CREATE TABLE presence (id TEXT PRIMARY KEY, name TEXT, seen INTEGER)',
  );
  const projects = createProjects(db);
  const pages = createProjectPages({ db, projects, fail });
  const store = createDocumentStore({ db, fail });
  const project = pages.projectContext(
    projects.create('Transactions', 'regelerate'),
  );
  const read = (id) => project.select.get(id);
  const original = read('layout:home');
  const other = read('layout:description');
  const brand = read('brand');
  const header = newNode('import-header-1', 'text', 'Shared heading');
  const layout = JSON.parse(original.value);
  layout.nodes.push(header);
  layout.order.push(header.id);
  assert.ok(validateLayout(layout));
  const edit = {
    id: 'layout:home',
    version: original.version,
    author: 'Test',
    layout,
    proposal: {
      expectedFields: { brand: { version: brand.version } },
      fields: [{ id: 'brand', value: 'Revised name' }],
    },
  };
  // Fail midway through shared-region propagation. The page, its history and
  // attached text must roll back together, even if earlier pages were updated.
  db.exec(
    "CREATE TRIGGER simulate_failure BEFORE UPDATE ON project_blocks WHEN OLD.id='layout:description' BEGIN SELECT RAISE(ABORT,'failed propagation'); END;",
  );
  assert.throws(() => store.commitLayout(project, edit), /failed propagation/);
  assert.ok(!db.isTransaction);
  assert.deepEqual(read('layout:home'), original);
  assert.deepEqual(read('layout:description'), other);
  assert.deepEqual(read('brand'), brand);
  assert.equal(
    db.prepare('SELECT count(*) AS n FROM layout_history').get().n,
    0,
  );
  db.exec('DROP TRIGGER simulate_failure');
  const earlier = project.snapshot();
  const changed = store.commitLayout(project, edit);
  assert.ok(changed.includes('layout:description'));
  assert.equal(read('brand').value, 'Revised name');
  const after = project.snapshot();
  assert.equal(after.brand, 'Revised name');
  assert.equal(earlier.brand, brand.value);
  assert.equal(after['layout:description'], read('layout:description').value);
  assert.equal(earlier['layout:description'], other.value);
  assert.equal(
    JSON.parse(read('layout:description').value).nodes.find(
      (n) => n.id === header.id,
    ).body,
    header.body,
  );
  assert.equal(store.commitLayout(project, edit), null, 'reject a stale write');
  assert.equal(read('layout:home').version, original.version + 1);
  assert.throws(
    () =>
      store.commitLayout(project, { ...edit, version: original.version + 1 }),
    { status: 409 },
  );
  assert.equal(read('layout:home').version, original.version + 1);
  const page = pages.createCustomPage(
    project,
    { slug: 'new-page', title: 'New page' },
    'Test',
  );
  assert.ok(page.ids.includes('layout:new-page'));
  assert.ok(
    JSON.parse(read('layout:new-page').value).nodes.some(
      (n) => n.id === header.id,
    ),
  );
  const localId = 'layout:new-page';
  const initial = JSON.parse(read(localId).value);
  const node = newNode('test-target', 'text', 'Undo target');
  const next = {
    ...initial,
    nodes: [...initial.nodes, node],
    order: [...initial.order, node.id],
  };
  const saveLayout = (layout) =>
    store.commitLayout(project, {
      id: localId,
      version: read(localId).version,
      layout,
      author: 'test',
    });
  saveLayout(next);
  const designRow = read('site:design');
  const design = {
    schema: 1,
    theme: {},
    rules: [{ scope: 'new-page', target: node.id, rotation: 12 }],
    components: [],
    placements: [],
    mounts: [
      {
        page: 'new-page',
        source: node.id,
        parent: '',
        x: 12,
        y: 22,
        w: 80,
        h: 24,
      },
    ],
  };
  project.update.run(
    JSON.stringify(design),
    'test',
    'site:design',
    designRow.version,
  );
  for (let i = 0; i < 3; i++) {
    saveLayout(initial);
    const removed = JSON.parse(read('site:design').value);
    assert.equal(removed.rules.length, 0);
    assert.equal(removed.mounts.length, 0);
    saveLayout(next);
    assert.deepEqual(JSON.parse(read('site:design').value), design);
  }
  console.log(
    'Passed repeated object cleanup and layout undo with original position and rotation.',
  );
  console.log(
    'PASS: shared layout, field, history and header updates are atomic across pages.',
  );
} finally {
  db.close();
}
