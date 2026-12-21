import { readdir, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createDeflateRaw } from 'node:zlib';
import path from 'node:path';

// Estimate the runner's ZIP without allocating an archive or loading files into
// memory. Runner compression/ZIP metadata can differ; this is not its exact size.
export async function artifactSize(out) {
  const files = [];
  let directoryBytes = 0;
  async function walk(dir) {
    // Include directory records and generous room for runner timestamps,
    // descriptors, ZIP64 extras and the implicit Pages publish path.
    directoryBytes += 512 + 2 * Buffer.byteLength(path.relative(out, dir));
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(file);
      else if (entry.isFile()) files.push(file);
      else throw Error('Unsupported artifact entry: ' + entry.name);
    }
  }
  await walk(path.join(out, 'public'));
  files.push(path.join(out, 'publication-report.json'));
  const entries = [];
  let compressedEstimate = 22;
  for (const file of files) {
    const bytes = (await stat(file)).size;
    let compressed = 0;
    await pipeline(
      createReadStream(file),
      createDeflateRaw({ level: 9 }),
      new Writable({
        write(chunk, encoding, done) {
          compressed += chunk.length;
          done();
        },
      }),
    );
    const name =
      'igem-build/' + path.relative(out, file).split(path.sep).join('/');
    compressedEstimate += compressed + 76 + 2 * Buffer.byteLength(name);
    entries.push({ name, bytes, compressed });
  }
  const bytes = entries.reduce((n, e) => n + e.bytes, 0);
  const reservedBytes =
    65536 +
    directoryBytes +
    entries.reduce(
      (n, e) =>
        n + 512 + 2 * Buffer.byteLength(e.name) + Math.ceil(e.bytes * 0.01),
      0,
    );
  return {
    upperBound: bytes + reservedBytes,
    files: entries.length,
    bytes,
    compressedEstimate,
    largest: entries.sort((a, b) => b.bytes - a.bytes).slice(0, 5),
  };
}

export async function logArtifactSize(out) {
  const result = await artifactSize(out);
  const mib = (bytes) => (bytes / 1048576).toFixed(2) + ' MiB';
  console.log(
    `Pages artifact: ${result.files} files, ${mib(result.bytes)} uncompressed; estimated compressed ZIP ${mib(result.compressedEstimate)} (runner size may differ).`,
  );
  for (const entry of result.largest)
    console.log(`  ${mib(entry.bytes)}  ${entry.name}`);
  console.log(
    'A later HTTP 413 means the GitLab coordinator/proxy rejected the artifact upload. Its limit is separate from the static uploader per-file limit and your Studio VPS memory.',
  );
  return result;
}

export const pagesLimit = 5 * 1024 * 1024;
export const defaultBudget = 4_800_000;
export function checkBudget(
  size,
  raw = process.env.IGEM_ARTIFACT_BUDGET_BYTES,
) {
  const configured = Number(raw || defaultBudget);
  if (!Number.isSafeInteger(configured) || configured < 0)
    throw Error('Invalid IGEM_ARTIFACT_BUDGET_BYTES. Use a positive integer.');
  // A local override may make the test stricter, never override the ceiling.
  const budget = Math.min(configured || defaultBudget, defaultBudget);
  const fits =
    size.compressedEstimate <= budget && size.upperBound < pagesLimit;
  return {
    fits,
    budget,
    limitExclusive: pagesLimit,
    estimatedBytes: size.compressedEstimate,
    conservativeBytes: size.upperBound,
    remainingBytes: Math.min(
      budget - size.compressedEstimate,
      pagesLimit - 1 - size.upperBound,
    ),
  };
}
