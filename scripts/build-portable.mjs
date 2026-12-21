// Compile once at release time. Portable downloads never run user code,
// a package manager or a bundler on the Studio server.
import { build } from 'vite';
import { cp, mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { common, root } from './build-options.mjs';

export async function buildPortable(out) {
  const server = path.join(out, 'server');
  const compiler = path.join(server, 'portable');
  const site = path.join(compiler, 'public');
  await mkdir(server, { recursive: true });
  await build({
    ...common,
    ssr: { noExternal: true },
    build: {
      ssr: path.join(root, 'scripts/static-renderer.tsx'),
      outDir: compiler,
      emptyOutDir: true,
      rolldownOptions: { output: { entryFileNames: 'renderer.mjs' } },
    },
  });
  await build({
    ...common,
    base: './',
    build: {
      outDir: site,
      emptyOutDir: true,
      cssCodeSplit: false,
      rolldownOptions: {
        input: path.join(root, 'scripts/static-runtime.ts'),
        output: { entryFileNames: 'assets/wiki.js' },
      },
    },
  });
  await cp(
    path.join(root, 'scripts/portable-site.mjs'),
    path.join(server, 'portable-site.mjs'),
  );
  await cp(
    path.join(root, 'app/site-loading.js'),
    path.join(compiler, 'site-loading.mjs'),
  );
  for (const name of ['katex-LICENSE.txt', 'pdf-processing-LICENSES.txt'])
    await cp(path.join(root, 'publication', name), path.join(site, name));
  // PDF.js resolves decoder assets at runtime. Ship them only with PDF sites.
  for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs'])
    await cp(
      path.join(root, 'node_modules/pdfjs-dist', dir),
      path.join(compiler, 'pdf-assets', dir),
      {
        recursive: true,
        filter: (file) => path.basename(file) !== 'quickjs-eval.wasm',
      },
    );
  const modelLicenses = [];
  for (const name of [
    '@google/model-viewer',
    'three',
    'lit',
    'lit-html',
    'lit-element',
    '@lit/reactive-element',
    '@monogrid/gainmap-js',
    'promise-worker-transferable',
  ])
    modelLicenses.push(
      name +
        '\n' +
        (await readFile(
          path.join(root, 'node_modules', name, 'LICENSE'),
          'utf8',
        )),
    );
  await writeFile(
    path.join(site, 'model-viewer-LICENSES.txt'),
    modelLicenses.join('\n\n'),
  );
  // Deployments may keep older hashed assets to serve already-open tabs.
  // Only this build's files belong to newly generated websites.
  const paths = (await readdir(site, { recursive: true, withFileTypes: true }))
    .filter((e) => e.isFile())
    .map((e) =>
      path
        .relative(site, path.join(e.parentPath, e.name))
        .split(path.sep)
        .join('/'),
    )
    .sort();
  await writeFile(
    path.join(compiler, 'public-files.json'),
    JSON.stringify(paths),
  );
  return compiler;
}
