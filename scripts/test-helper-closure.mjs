import { createHash } from 'node:crypto';
import { upgrades } from '../upload-helper/publication-catalog.mjs';
import assert from 'node:assert/strict';
import {
  mkdtemp,
  readFile,
  writeFile,
  mkdir,
  symlink,
  cp,
} from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { extractZip } from '../upload-helper/files.mjs';
const root = await mkdtemp(path.resolve('work/helper-closure-'));
await extractZip('selfhost-dist/client/upload-helper.zip', root);
const installed = path.resolve('upload-helper/node_modules');
const dependencies = path.join(root, 'regelerate-upload-helper/node_modules');
try {
  await symlink(installed, dependencies, 'junction');
} catch (error) {
  if (!['EACCES', 'EPERM', 'ENOTSUP'].includes(error.code)) throw error;
  await cp(installed, dependencies, { recursive: true, dereference: true });
}
await import(
  pathToFileURL(path.join(root, 'regelerate-upload-helper/sites.mjs'))
);
const { publicationSources } = await import(
  pathToFileURL(path.join(root, 'regelerate-upload-helper/files.mjs'))
);
const source = JSON.parse(
  await readFile('selfhost-dist/server/export-source.json', 'utf8'),
);
source['publication/pdf-parts.json'] = '{}';
const base = path.join(root, 'regelerate-upload-helper');
const manifest = JSON.parse(
  await readFile(path.join(base, 'compiler-manifest.json'), 'utf8'),
);
assert.equal(manifest.schema, 1);
assert.equal(
  manifest.version,
  JSON.parse(await readFile(path.join(base, 'package.json'), 'utf8')).version,
);
for (const { file, target } of upgrades) {
  const content = await readFile(path.join(base, file), 'utf8');
  assert.equal(
    createHash('sha256').update(content).digest('hex'),
    manifest.files[file],
    file,
  );
  assert.equal(content, source[target], target);
  // Simulate a previous release missing the upgraded files.
  delete source[target];
}
for (const [name, data] of Object.entries(source)) {
  const file = path.join(root, 'source', name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
}
const files = await publicationSources(path.join(root, 'source'));
const names = new Set(files.map((f) => f.path));
for (const { target } of upgrades) assert.ok(names.has(target), target);
for (const file of files.filter((f) => f.path.startsWith('scripts/'))) {
  for (const match of file.content.matchAll(
    /(?:from\s*|import\s*)['"](\.\.?\/[^'"]+\.mjs)['"]/g,
  )) {
    const target = path.posix.normalize(
      path.posix.join(path.posix.dirname(file.path), match[1]),
    );
    assert.ok(names.has(target), `${file.path} is missing ${target}`);
  }
}
for (const name of [
  'scripts/publication-cache.mjs',
  'app/export-cache-worker.js',
  'app/export-cache-client.js',
  'app/site-search.ts',
  'app/site-search.css',
  'app/site-search-index.ts',
  'app/custom-html-block.tsx',
  'app/html-document.ts',
  'app/pdf-reader.css',
  'scripts/pdf-parts.mjs',
  'scripts/image-export.mjs',
  'publication/pdf-parts.json',
  'publication/katex-LICENSE.txt',
  'publication/pdf-processing-LICENSES.txt',
])
  assert.ok(names.has(name), name);
console.log(
  'PASS: packaged helper publishes all compiler modules, PDF manifest and licences.',
);
const imports = spawnSync(
  process.execPath,
  ['--test', '--test-name-pattern=Local HTTP', 'upload-helper/test.mjs'],
  {
    env: {
      ...process.env,
      HELPER_TEST_ROOT: path.join(root, 'regelerate-upload-helper'),
    },
    stdio: 'inherit',
  },
);
assert.equal(
  imports.status,
  0,
  'The extracted release helper must import both source formats over HTTP.',
);
