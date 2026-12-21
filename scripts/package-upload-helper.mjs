import { upgrades } from '../upload-helper/publication-catalog.mjs';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
const targets = new Map(upgrades.map(({ file, target }) => [file, target]));
import { createWriteStream } from 'node:fs';
import { mkdir, stat, readdir, cp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { zipStream } from '../server/export-zip.mjs';

export async function packageUploadHelper(root, destination, integratedDir) {
  const names = [
    'package.json',
    'package-lock.json',
    'server.mjs',
    'workflow.mjs',
    'competition.mjs',
    'files.mjs',
    'sites.mjs',
    'gitlab.mjs',
    'cleanup.mjs',
    'index.html',
    'client.js',
    'style.css',
    'Start-helper.cmd',
    'start-helper.sh',
    'START-HERE.txt',
    'wiki-LICENSE.txt',
    'compiler/igem.gitlab-ci.yml',
    'publication-catalog.mjs',
    ...upgrades.map((entry) => entry.file),
  ];
  names.push(
    ...(await readdir(path.join(root, 'public/templates/fonts')))
      .filter((name) => /\.(ttf|txt)$/.test(name))
      .map((name) => 'fonts/' + name),
  );
  const entries = await Promise.all(
    names.map(async (name) => {
      const file =
        name === 'competition.mjs'
          ? path.join(root, 'scripts/competition.mjs')
          : name === 'wiki-LICENSE.txt'
          ? path.join(root, 'publication/wiki-LICENSE.txt')
          : name === 'compiler/igem.gitlab-ci.yml'
            ? path.join(root, 'ops/igem.gitlab-ci.yml')
            : targets.has(name)
              ? path.join(root, targets.get(name))
              : name.startsWith('fonts/')
                ? path.join(root, 'public/templates', name)
                : path.join(root, 'upload-helper', name);
      return {
        name: 'regelerate-upload-helper/' + name,
        file,
        size: (await stat(file)).size,
      };
    }),
  );
  // A versioned inventory of the exact compiler delivered to a user's machine.
  const files = {};
  for (const { file, target } of upgrades) {
    files[file] = createHash('sha256')
      .update(await readFile(path.join(root, target)))
      .digest('hex');
  }
  const version = JSON.parse(
    await readFile(path.join(root, 'upload-helper/package.json'), 'utf8'),
  ).version;
  const data = Buffer.from(
    JSON.stringify({ schema: 1, version, files }, null, 2) + '\n',
  );
  entries.push({
    name: 'regelerate-upload-helper/compiler-manifest.json',
    data,
    size: data.length,
  });
  // Reuse the exact compiler and browser adapter from the downloadable
  // helper. Studio never starts the helper HTTP server or its cleanup tools.
  if (integratedDir) {
    for (const { name, file } of entries) {
      if (!file) continue;
      const rel = name.slice('regelerate-upload-helper/'.length);
      if (
        !/^(?:compiler\/|fonts\/|search\/|(?:competition|files|sites|workflow|gitlab|publication-catalog)\.mjs$|wiki-LICENSE\.txt$)/.test(
          rel,
        )
      )
        continue;
      const target = path.join(integratedDir, rel);
      await mkdir(path.dirname(target), { recursive: true });
      await cp(file, target);
    }
    const packages = ['playwright', 'playwright-core', 'pend', 'yauzl'];
    for (const dep of packages) {
      const src = path.join(root, 'upload-helper/node_modules', dep);
      await cp(src, path.join(integratedDir, 'node_modules', dep), {
        recursive: true,
      });
    }
    await writeFile(
      path.join(integratedDir, 'package.json'),
      JSON.stringify({ private: true, type: 'module' }),
    );
  }
  await mkdir(path.dirname(destination), { recursive: true });
  await pipeline(
    Readable.from(zipStream(entries)),
    createWriteStream(destination),
  );
}
