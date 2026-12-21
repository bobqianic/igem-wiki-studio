import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
for (const [file, command] of [
  ['node_modules/typescript/bin/tsc', 'npm ci'],
  [
    'upload-helper/node_modules/yauzl/package.json',
    'npm ci --prefix upload-helper',
  ],
  ['selfhost-dist/server/app.mjs', 'npm run build'],
]) {
  if (!existsSync(new URL('../' + file, import.meta.url))) {
    console.error('Missing ' + file + '. Run ' + command + ' before npm test.');
    process.exit(1);
  }
}
mkdirSync(new URL('../work/', import.meta.url), { recursive: true });

// Use the same Node executable on every platform. Run sequentially because
// some tests build into the same scratch directory and collect size metrics.
const checks = [
  [
    'node_modules/typescript/bin/tsc',
    '--noEmit',
    '--incremental',
    'false',
    '--pretty',
    'false',
  ],
  ['scripts/test-studio.mjs'],
  ['scripts/test-access.mjs'],
  ['scripts/test-deployment.mjs'],
  ['--test', 'upload-helper/test.mjs', 'upload-helper/gitlab.test.mjs'],
  ['scripts/test-pdf-repeatability.mjs', '--built'],
  ...[
    'runtime-upload',
    'share-publication-assets',
    'artifact-size',
    'competition',
    'igem-source-build',
    'studio-performance',
    'site-loading',
    'helper-closure',
    'document-store',
    'projects',
    'project-source',
    'source-locks',
    'live',
    'layout-history',
    'layout-safety',
    'mcp-only',
    'canvas-import',
    'scenes',
    'mcp',
    'mcp-search',
    'mcp-collaboration',
    'text-merge',
    'shared-prose',
    'direct-proposals',
    'templates',
    'template-change-api',
    'template-design',
    'website-drafts',
    'website-builder',
    'website-roles',
    'proposal-restart',
    'audit-regressions',
    'export-jobs',
    'export-request',
    'export-restart',
  ].map((name) => ['scripts/test-' + name + '.mjs']),
];

for (const args of checks) {
  console.log('\n> node ' + args.join(' '));
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log('\nPassed all ' + checks.length + ' workspace checks.');
