// Node 24 can type-strip these pure modules without running the Studio server.
import assert from 'node:assert/strict';
import {
  trackWindow,
  changeWindow,
  resetWindow,
  clippedFrames,
  arrangeTracks,
  eased,
  timed,
  timeLabel,
  playbackPosition,
  interpolate,
  validScenes,
  applicable,
} from '../app/document/scenes.ts';
import {
  translate,
  resize,
  shape,
  angleDelta,
  writePose,
  times,
  minus,
  plus,
  lengthOf,
} from '../app/editor/motion-keys.ts';
import {
  copyFrames,
  pasteFrames,
  slideFrames,
  deleteFrames,
  interval,
  localFrames,
  projectFrames,
  trackEnd,
} from '../app/editor/timeline-operations.ts';

const base = { x: 0, y: 0, rotate: 0, scale: 1, opacity: 1 };
const timedOptions = { duration: 2, trigger: 'load' };
assert.equal(timed(), 0);
assert.equal(timed({ trigger: 'scroll' }), 0);
assert.equal(timed({ trigger: 'enter' }), 3);
assert.equal(timeLabel(25, 4), '1s');
assert.equal(timeLabel(25, 0), '25%');
assert.equal(playbackPosition(timedOptions, 3, 4), 100);
assert.equal(playbackPosition({ ...timedOptions, reverse: true }, 0.5, 4), 75);
assert.equal(playbackPosition({ ...timedOptions, loop: true }, 2.5, 4), 25);
assert.equal(
  playbackPosition({ ...timedOptions, loop: true, reverse: true }, 2.5, 4),
  75,
);
assert.equal(
  playbackPosition({ ...timedOptions, loop: true, alternate: true }, 2.5, 4),
  75,
);
assert.equal(
  playbackPosition(
    { ...timedOptions, loop: true, alternate: true, reverse: true },
    2.5,
    4,
  ),
  25,
);
assert.equal(playbackPosition({ trigger: 'scroll', reverse: true }, 3, 4), 25);
for (const trigger of ['scroll', 'load', 'enter', 'hover', 'click'])
  assert(validScenes({ kind: 'image', playback: { trigger } }));
for (const playback of [
  {},
  { trigger: 'bad' },
  null,
  { ...timedOptions, loop: 'yes' },
  { ...timedOptions, duration: Infinity },
  { ...timedOptions, duration: 0 },
  { ...timedOptions, duration: 601 },
  { trigger: 'scroll', loop: true },
  { ...timedOptions, alternate: true },
]) {
  assert(!validScenes({ kind: 'text', playback }));
}
const short = trackEnd(2, 4);
const long = trackEnd(4, 4);
const testFrames = [{ at: 0 }, { at: 50, y: 40 }, { at: 100, rotate: 20 }];
const mixed = new Map([
  ['a', projectFrames(testFrames, short)],
  ['b', projectFrames(testFrames, long)],
]);
const caps = new Map([
  ['a', short],
  ['b', long],
]);
assert.deepEqual(
  mixed.get('a').map((k) => k.at),
  [0, 25, 50],
);
const retimed = slideFrames(
  mixed,
  [
    { id: 'a', at: 25 },
    { id: 'b', at: 50 },
  ],
  12.5,
  caps,
).changes;
assert.equal(localFrames(retimed.get('a'), short)[1].at, 75);
assert.equal(localFrames(retimed.get('b'), long)[1].at, 62.5);
assert.equal(slideFrames(mixed, [{ id: 'a', at: 50 }], 20, caps).shift, 0);
const intervalClip = copyFrames(
  mixed,
  [
    { id: 'a', at: 25 },
    { id: 'a', at: 50 },
  ],
  4,
);
assert.deepEqual(
  pasteFrames(mixed, intervalClip, 'b', 10, caps, 8).keys.map((k) => k.at),
  [10, 22.5],
);
assert.throws(
  () => pasteFrames(mixed, intervalClip, 'a', 40, caps, 4),
  /earlier/,
);
assert.deepEqual(writePose(undefined, 0, base, [], short), [
  { at: 0 },
  { at: 50 },
]);
assert.deepEqual(
  localFrames(
    projectFrames(testFrames, trackEnd(0.5, 6)),
    trackEnd(0.5, 6),
    testFrames,
  ),
  testFrames,
);
console.log(
  'PASS seconds ruler, mixed-duration retiming and paste, playback modes, loops and reverse',
);
const axis = {
  origin: { x: 120, y: 60 },
  width: 200,
  height: 100,
  u: { x: 200, y: 0 },
  v: { x: 0, y: 100 },
};
const first = writePose(
  undefined,
  100,
  translate(axis, base, { x: 100, y: -24 }),
  ['x', 'y'],
);
assert.deepEqual(first, [{ at: 0 }, { at: 100, x: 50, y: -24 }]);
assert.deepEqual(
  writePose(undefined, 0, { ...base, rotate: -45 }, ['rotate']),
  [{ at: 0, rotate: -45 }, { at: 100 }],
);
assert.equal(interpolate(first, 50).x, 25);
const existing = [
  { at: 0, x: 10, opacity: 0.25, z: 2 },
  { at: 100, rotate: 90, scale: 2, opacity: 0.75, z: 8 },
];
const mid = interpolate(existing, 50);
const next = writePose(existing, 50, translate(axis, mid, { x: 10, y: 20 }), [
  'x',
  'y',
]);
assert.deepEqual(next[1], {
  at: 50,
  x: 10,
  y: 20,
  rotate: 45,
  scale: 1.5,
  opacity: 0.5,
  z: 5,
});
const changed = writePose(next, 50, { ...mid, rotate: 135 }, ['rotate']);
assert.deepEqual(changed[1], { ...next[1], rotate: 135 });
assert.equal(changed.length, 3);
assert.equal(next[1].rotate, 45);
const desktop = { desktop: existing };
const phone = writePose(
  applicable(desktop, 'mobile'),
  25,
  interpolate(existing, 25),
  [],
);
assert(
  validScenes({ kind: 'image', track: { desktop: existing, mobile: phone } }),
);
assert.equal(desktop.desktop.length, 2);
assert.equal(phone.length, 3);
assert.equal(angleDelta(176, -179), 5);
assert.equal(angleDelta(-179, 179), -2);

for (const axes of [
  axis,
  { ...axis, u: { x: 0, y: 100 }, v: { x: -50, y: 0 } },
  { ...axis, u: { x: -150, y: 60 }, v: { x: 30, y: 75 } },
]) {
  const delta = plus(times(axes.u, 0.3), times(axes.v, -0.4));
  const moved = translate(axes, base, delta);
  assert.deepEqual([moved.x, moved.y], [30, -40]);
  for (const rotate of [-80, 0, 38, 135]) {
    const p = { ...base, rotate };
    const points = shape(axes, p, axes.origin).points;
    for (let i = 0; i < 4; i++) {
      const anchor = (i + 2) % 4;
      const diag = minus(points[i], points[anchor]);
      const saved = resize(axes, p, diag, times(diag, 0.25), false);
      const center = plus(
        axes.origin,
        plus(times(axes.u, saved.x / 100), times(axes.v, saved.y / 100)),
      );
      assert.equal(saved.scale, 1.25);
      assert(
        lengthOf(
          minus(shape(axes, saved, center).points[anchor], points[anchor]),
        ) < 0.001,
      );
      const alt = resize(axes, p, diag, times(diag, 0.25), true);
      assert.deepEqual([alt.x, alt.y, alt.scale], [0, 0, 1.5]);
    }
  }
}
const full = Array.from({ length: 80 }, (_, at) => ({ at }));
assert.throws(() => writePose(full, 91, base, []), /80 keyframes/);
assert.equal(
  writePose(full, 23, { ...base, rotate: 5 }, ['rotate']).length,
  80,
);
console.log(
  'PASS canvas auto-key, interpolated channels, responsive inheritance, rotated and mirrored parents, fixed and centered resize, key limits',
);

const bezier = [0.42, 0, 1, 1];
assert.equal(eased(undefined, 0.25), 0.25);
assert.equal(eased('linear', 0.25), 0.25);
assert(Math.abs(eased(bezier, 0.5) - 0.3153568) < 1e-6);
assert.equal(eased('ease-in', 0.5), eased(bezier, 0.5));
assert(Math.abs(eased('ease-out', 0.5) + eased('ease-in', 0.5) - 1) < 1e-6);
assert.equal(eased('ease-in-out', 0.5), 0.5);
assert.equal(eased([1, 0, 0, 1], 0.5), 0.5);
const card = [
  { at: 0, easing: 'hold' },
  { at: 20, x: 10, rotate: 15, easing: bezier },
  { at: 50, x: 40 },
  { at: 100 },
];
const label = [
  { at: 0 },
  { at: 35, x: 50, opacity: 0.8, easing: 'ease-out' },
  { at: 100 },
];
assert.equal(interpolate(card, 19.9).x, 0);
assert.equal(interpolate(card, 20).x, 10);
assert(Math.abs(interpolate(card, 35).x - 19.4607) < 0.001);
assert.equal(interpolate(card, 75).x, 20);
assert.deepEqual(
  writePose(card, 35, interpolate(card, 35), [])[2].easing,
  bezier,
);
assert.equal(interval(card, 20).left, card[1]);
assert.equal(interval(card, 100).left, card[2]);
assert.equal(interval([], 0), undefined);
assert(validScenes({ kind: 'text', track: { desktop: card, mobile: label } }));
for (const easing of [
  'bad',
  'constructor',
  null,
  [0, 1, 2, 0],
  [0, 0, 0],
  ['0', 0, 0, 0],
  [0, 0, 0, NaN],
]) {
  assert(
    !validScenes({
      kind: 'image',
      track: { desktop: [{ at: 0, easing }, { at: 100 }] },
    }),
  );
}
const rows = new Map([
  ['a', card],
  ['b', label],
  ['c', []],
]);
const picks = [
  { id: 'a', at: 20 },
  { id: 'b', at: 35 },
];
const start = structuredClone(rows);
const shifted = slideFrames(rows, picks, 10.5);
assert.deepEqual(shifted.keys, [
  { id: 'a', at: 30.5 },
  { id: 'b', at: 45.5 },
]);
assert.deepEqual(shifted.changes.get('a')[1], { ...card[1], at: 30.5 });
assert.equal(slideFrames(rows, picks, 80).changes.get('a')[1].at, 49.9);
assert.equal(slideFrames(rows, picks, -90).changes.get('b')[1].at, 15.1);
assert.equal(
  slideFrames(rows, [...picks, { id: 'a', at: 50 }], 40).changes.get('a')[2].at,
  90,
);
assert.throws(() => slideFrames(rows, [{ id: 'b', at: 62 }], 1), /changed/);
const clips = copyFrames(rows, picks);
const pasted = pasteFrames(rows, clips, 'c', 55);
assert.deepEqual(pasted.keys, [
  { id: 'a', at: 55 },
  { id: 'b', at: 70 },
]);
assert.equal(pasted.changes.get('b')[2].opacity, 0.8);
assert.deepEqual(pasted.changes.get('a')[3].easing, bezier);
assert.equal(pasted.changes.has('c'), false);
assert.deepEqual(pasteFrames(rows, [clips[0]], 'c', 60).changes.get('c'), [
  { at: 0 },
  { ...card[1], at: 60 },
]);
const replaced = pasteFrames(rows, [clips[0]], 'b', 35).changes.get('b');
assert.equal(replaced.length, 3);
assert.deepEqual(replaced[1], { ...card[1], at: 35 });
replaced[1].easing[0] = 0;
assert.equal(clips[0].frame.easing[0], 0.42);
assert.throws(() => pasteFrames(rows, clips, 'c', 90), /earlier/);
assert.throws(
  () => pasteFrames(new Map([['a', card]]), clips, 'a', 20),
  /source/,
);
assert.throws(
  () => pasteFrames(new Map([['a', full]]), [clips[0]], 'a', 91),
  /80/,
);
assert.deepEqual(deleteFrames(rows, picks).get('b'), [label[0], label[2]]);
assert.throws(
  () => deleteFrames(rows, [...picks, { id: 'b', at: 0 }]),
  /two keys/,
);
assert.deepEqual(rows, start);
console.log(
  'PASS shared timing, collision limits, retiming, clipboard, deletion, easing and custom Bézier validation',
);
const initial = { trigger: 'load', duration: 4 };
for (const duration of [0.1, 1.35, 4, 120.1, 330, 590.7, 600]) {
  let playback = { ...initial, duration };
  for (const [edge, value] of [
    ['move', 2.12],
    ['left', 4.39],
    ['right', 0],
    ['left', 1],
    ['right', 0],
  ]) {
    playback = changeWindow(playback, edge, value);
    assert(validScenes({ kind: 'text', playback }), JSON.stringify(playback));
  }
}
const cropped = changeWindow(changeWindow(initial, 'left', 1), 'right', 3.5);
assert.deepEqual(cropped, { ...initial, start: 1, trimIn: 25, trimOut: 87.5 });
const movedWindow = changeWindow(cropped, 'move', 3);
assert.equal(trackWindow(movedWindow).end, 5.5);
assert.equal(playbackPosition(movedWindow, 1, 8), 25);
assert.equal(playbackPosition(movedWindow, 4, 8), 50);
assert.equal(playbackPosition(movedWindow, 7, 8), 87.5);
assert.equal(playbackPosition({ ...movedWindow, loop: true }, 6, 8), 37.5);
assert.equal(playbackPosition({ ...movedWindow, reverse: true }, 2, 8), 87.5);
assert.equal(
  playbackPosition({ ...movedWindow, loop: true, alternate: true }, 6, 8),
  75,
);
assert.equal(changeWindow(movedWindow, 'left', 2).trimIn, 0);
assert.equal(changeWindow(movedWindow, 'right', 6).trimOut, 100);
assert.equal(trackWindow(changeWindow(cropped, 'right', 6, true)).end, 6);
assert.deepEqual(resetWindow(movedWindow), { ...initial, start: 2 });
const seq = arrangeTracks(
  [
    { ...movedWindow, loop: true },
    { trigger: 'hover', duration: 2 },
    { trigger: 'click', duration: 1 },
  ],
  0.25,
);
assert.deepEqual(
  seq.map((p) => p.start),
  [0, 2.75, 5],
);
assert(seq.every((p) => p.trigger === 'load' && !p.loop));
const scrolling = arrangeTracks(
  [{ trigger: 'scroll' }, { trigger: 'scroll' }],
  10,
  true,
);
assert.deepEqual(
  scrolling.map((p) => p.start),
  [0, 55],
);
assert.equal(playbackPosition(scrolling[1], 77.5, 100), 50);
assert.equal(playbackPosition(scrolling[1], 10, 100), 0);
const staggered = arrangeTracks([cropped, { trigger: 'scroll' }], 10, true);
assert.equal(trackWindow(staggered[0]).end + 10, staggered[1].start);
assert.equal(trackWindow(staggered[1]).end, 100);
assert.equal(staggered[0].trimIn, cropped.trimIn);
assert.equal(staggered[0].trimOut, cropped.trimOut);
assert(staggered.every((playback) => validScenes({ kind: 'svg', playback })));
assert.throws(() => arrangeTracks([initial, initial], -1));
assert.throws(() => arrangeTracks([initial, initial], 100, true));
const origins = new Map([['a', 30]]),
  limits = new Map([['a', 80]]);
const projection = projectFrames(testFrames, 50, 30);
assert.equal(
  localFrames([{ at: 100 }], 33.33333333, [], 66.66666666)[0].at,
  100,
);
assert.deepEqual(
  projection.map((f) => f.at),
  [30, 55, 80],
);
assert.deepEqual(localFrames(projection, 50, testFrames, 30), testFrames);
const delayed = new Map([['a', projection]]);
assert.equal(
  slideFrames(delayed, [{ id: 'a', at: 30 }], -5, limits, origins).shift,
  0,
);
assert.throws(
  () =>
    pasteFrames(
      delayed,
      [{ id: 'a', frame: { at: 20 } }],
      'a',
      15,
      limits,
      0,
      origins,
    ),
  /start/,
);
for (const easing of ['hold', 'linear', 'ease-in-out', [0.8, 0.1, 0.1, 1]]) {
  const source = [
    { at: 0, x: 0, easing },
    { at: 65, x: 70, rotate: 80, easing },
    { at: 100, x: 100 },
  ];
  const cut = clippedFrames(source, cropped);
  assert.equal(cut[0].at, 0);
  assert.equal(cut.at(-1).at, 100);
  for (let i = 0; i <= 100; i++) {
    const sample = interpolate(source, 25 + i * 0.625),
      actual = interpolate(cut, i);
    assert(
      Math.abs(sample.x - actual.x) < 0.0001 &&
        Math.abs(sample.rotate - actual.rotate) < 0.0001,
      JSON.stringify({ easing, i, sample, actual }),
    );
  }
  assert.equal(source.length, 3);
}
console.log(
  'PASS trim, restoration, mixed tracks, stagger, reverse and cropped easing curves',
);
