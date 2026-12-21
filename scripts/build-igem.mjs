import { fromConfig } from './competition.mjs';
import { readFile, access, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './source-parts.mjs';
import {
  logArtifactSize,
  artifactSize,
  checkBudget,
} from './artifact-size.mjs';

// All build inputs are committed source. Nothing is fetched from the editor,
// its API, private media store, environment files or live database.
const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const arg = (key, fallback) => {
  const i = args.indexOf('--' + key);
  return i < 0 ? fallback : args[i + 1];
};
const local = (value) => {
  if (typeof value !== 'string' || !value || path.isAbsolute(value))
    throw Error('Publication input paths must be relative to the source root.');
  const resolved = path.resolve(root, value);
  const relative = path.relative(root, resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative))
    throw Error('Publication input must stay inside the source root.');
  return resolved;
};
const config = JSON.parse(
  await readFile(local(arg('config', 'publication/config.json')), 'utf8'),
);
const target = fromConfig(config);
if (process.env.CI_SERVER_HOST === 'gitlab.igem.org' && process.env.CI_PROJECT_PATH &&
    process.env.CI_PROJECT_PATH !== target.namespace)
  throw Error('This GitLab project does not match the competition year and team in publication/config.json.');
if (
  !Array.isArray(config.requiredPages) ||
  config.requiredPages.some(
    (slug) =>
      typeof slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug),
  )
)
  throw Error('requiredPages must list the selected awards’ exact page slugs.');
await access(path.join(root, 'LICENSE')).catch(() => {
  throw Error(
    'The source export must include its CC BY 4.0 LICENSE at the repository root. Re-export or use the current upload helper to add it.',
  );
});
await access(path.join(root, 'package-lock.json'));
const sourcePath = local(config.source);
await readSource(sourcePath);
const mediaMap = local(config.mediaMap);
await access(mediaMap);
const command = [
  path.join(root, 'scripts/export-static.mjs'),
  '--snapshot',
  sourcePath,
  '--base',
  `/${config.teamSlug}/`,
  '--out',
  local(arg('out', 'igem-build')),
  '--media-map',
  mediaMap,
  '--repository',
  config.repository,
  '--license-confirmed',
  '--required-pages',
  config.requiredPages.join(','),
  '--igem',
];
if (config.attributionUrl)
  command.push('--attribution-url', config.attributionUrl);
if (config.fontCss) command.push('--font-css', local(config.fontCss));
const result = spawnSync(process.execPath, command, {
  cwd: root,
  stdio: 'inherit',
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
if (result.status === 0) {
  const out = local(arg('out', 'igem-build'));
  const reportPath = path.join(out, 'publication-report.json');
  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  // The report itself is an artifact. Iterate until its final serialized
  // contents are included, and always measure the bytes we actually ship.
  try {
    const ready = report.submissionReady;
    report.contentReady = ready;
    report.submissionReady = false;
    // Reserve more digits than any passing measurement can use. This keeps
    // the reported safety bound conservative even after we fill in the results.
    report.artifact = checkBudget({
      compressedEstimate: 1e12,
      upperBound: 1e12,
    });
    const write = () =>
      writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
    await write();
    const first = checkBudget(await artifactSize(out));
    report.artifact = first;
    report.submissionReady = ready && first.fits;
    await write();
    const final = checkBudget(await logArtifactSize(out));
    console.log(
      'Pages size with ZIP overhead reserve:',
      final.conservativeBytes,
      'bytes. Strict ceiling:',
      final.limitExclusive,
      'bytes.',
    );
    if (!first.fits || !final.fits) {
      report.artifact = final;
      report.submissionReady = false;
      await write();
      console.error(
        'Pages artifact exceeds the 5 MiB safety check or configured budget. Reduce the largest files above. Use the latest export and upload all assets/runtime files including large HTML parts.',
      );
      process.exitCode = 2;
    }
  } catch (error) {
    report.submissionReady = false;
    report.artifact = { fits: false, reason: 'Size check failed' };
    await writeFile(reportPath, JSON.stringify(report, null, 2));
    console.error('Artifact size check unavailable:', error.message);
    process.exitCode = 2;
  }
}
