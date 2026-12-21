import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { artifactSize } from './artifact-size.mjs';
const root = await mkdtemp(path.resolve('work/artifact-size-'));
await mkdir(path.join(root, 'public/nested'), { recursive: true });
const html = '<p>Repeatable text with Unicode: αβγ</p>'.repeat(10000);
await writeFile(path.join(root, 'public/nested/index.html'), html);
await writeFile(path.join(root, 'publication-report.json'), '{}');
await writeFile(path.join(root, 'excluded.bin'), 'not published');
const result = await artifactSize(root);
assert.equal(result.files, 2);
assert.equal(result.bytes, Buffer.byteLength(html) + 2);
assert.ok(result.compressedEstimate < result.bytes / 10);
assert.equal(result.largest[0].name, 'igem-build/public/nested/index.html');
console.log(
  'PASS: recursive artifact measurement excludes non-artifacts and estimates compressed UTF-8 files.',
);

const { checkBudget, pagesLimit } = await import('./artifact-size.mjs');
assert.equal(checkBudget(result).fits, true);
for (const budget of ['0', undefined, '9999999']) {
  assert.equal(
    checkBudget({ compressedEstimate: 40, upperBound: pagesLimit }, budget)
      .fits,
    false,
  );
  assert.equal(
    checkBudget({ compressedEstimate: 4800001, upperBound: 5000000 }, budget)
      .fits,
    false,
  );
}
assert.equal(
  checkBudget({ compressedEstimate: 50, upperBound: pagesLimit - 1 }, '50')
    .fits,
  true,
);
assert.equal(checkBudget(result, '1').fits, false);
assert.throws(() => checkBudget(result, 'bad'));

// Validate hidden asset selection and scope precedence with the same source
// consumed by both the CI compiler and the server-side upload manifest.
const { exportMedia, publicationLiterals } = await import('./export-media.mjs');
const pdf = '/api/media/00000000-0000-4000-8000-000000000000.pdf';
const hidden = {
  'site:design': JSON.stringify({
    rules: [{ scope: '*', target: 'doc', hidden: true }],
    components: [],
    placements: [],
  }),
  'layout:home': JSON.stringify({
    nodes: [
      { id: 'doc', kind: 'pdf', src: pdf },
      { id: 'child', parentId: 'doc', kind: 'html', html: 'a'.repeat(18000) },
    ],
  }),
};
const flagged = new Set();
assert(
  !exportMedia(hidden, undefined, undefined, undefined, [], flagged).has(pdf),
);
assert.deepEqual([...flagged], ['home']);
assert.equal(publicationLiterals(hidden).size, 0);
hidden['site:design'] = JSON.stringify({
  rules: [
    { scope: '*', target: 'doc', hidden: true },
    { scope: 'home', target: 'doc', hidden: false },
  ],
  components: [],
  placements: [],
});
assert(exportMedia(hidden).has(pdf));
assert.equal(publicationLiterals(hidden).size, 1);
