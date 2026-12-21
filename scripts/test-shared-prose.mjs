import { build } from 'esbuild-wasm';
import assert from 'node:assert/strict';
await build({
  bundle: true,
  entryPoints: ['app/document/shared-prose.ts'],
  platform: 'node',
  format: 'esm',
  outfile: 'work/check-shared-prose.mjs',
  packages: 'external',
});
const { createProse, checkedTextFrame } =
  await import('../work/check-shared-prose.mjs');
const raw = (t) => [{ text: t }];
const get = (d) =>
  d
    .runs()
    .map((r) => r.text)
    .join('');
const at = (n) => ({ start: n, end: n });
const change = (d, s) =>
  d.edit(d.runs(), raw(s), at(get(d).length), at(s.length));
const msg = (d) =>
  checkedTextFrame({
    seed: d.seed,
    page: 'home',
    target: 'foo',
    update: d.snapshot(),
    ...at(0),
  });
let failures = 0;
const make = (s, n) => createProse(raw(s), n, [], () => failures++);
for (const base of ['', '\u{1F60A}漢字', 'é text']) {
  const a = make(base, 12),
    b = make(base, 12);
  change(a, base + '弹');
  change(b, '文' + base);
  const frame = msg(a);
  a.receive(msg(b), at(0));
  b.receive(frame, at(0));
  if (base) assert.equal(get(a), '文' + base + '弹');
  assert.equal(get(a), get(b));
  a.history(false, at(0));
  b.receive(msg(a), at(0));
  assert.equal(get(b), '文' + base);
  a.destroy();
  b.destroy();
}
assert.equal(failures, 0);
const a = make('AB', 4),
  b = make('AB', 4);
change(a, 'ABxy');
change(b, 'uvAB');
a.receive(msg(b), at(1));
assert.equal(failures, 1);
assert.equal(get(a), 'ABxy');
a.history(false, at(0));
a.receive(msg(b), at(0));
assert.equal(get(a), 'uvAB');
console.log(
  'Passed empty and multilingual text, concurrent insertions, local undo, over-limit merge protection and recovery.',
);
a.destroy();
b.destroy();
const shared = createProse([{ text: 'Draft' }], 12000, [], () => {
  throw Error('overflow');
});
const pos = { start: 0, end: 0 };
let size = 0;
for (let i = 0; i < 100; i++) {
  const text = (i % 2 === 0 ? 'x' : 'y').repeat(4096);
  shared.edit(shared.runs(), [{ text }], pos, {
    start: text.length,
    end: text.length,
  });
  shared.boundary();
  const update = shared.snapshot();
  size = update.length;
  checkedTextFrame({
    page: 'home',
    target: 'a',
    seed: shared.seed,
    update,
    start: 0,
    end: 0,
  });
}
assert.ok(size < 32000);
shared.history(false, pos);
assert.equal(get(shared), 'x'.repeat(4096));
shared.history(true, pos);
assert.equal(get(shared), 'y'.repeat(4096));
shared.destroy();
console.log(
  'Passed 100 long text replacements, bounded checkpoints, undo and redo.',
);
