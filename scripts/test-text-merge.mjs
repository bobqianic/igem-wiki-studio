import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';
import {
  mergeText,
  mergeSnapshot,
  MergeReview,
} from '../selfhost-dist/server/shared.mjs';

const big = 'a'.repeat(100000);
for (const [base, l, r, want] of [
  ['red blue green', 'gold blue lime', 'red gold green', 'gold gold lime'],
  ['012345', '0AX345', '012BY5', '0AXBY5'],
  ['Hello', 'Hey Hello', 'Hello there', 'Hey Hello there'],
  ['abc', 'ac', 'ab!c', 'a!c'],
  ['abc', 'aXbc', 'aYc', 'aXYc'],
  ['ab', 'axb', 'axb', 'axb'],
  [
    '\u{1F332} A\r\nB',
    '\u{1F337} A\r\nB',
    '\u{1F332} A\r\nb',
    '\u{1F337} A\r\nb',
  ],
  ['abc xyz abc', 'abc DEF abc', 'abc xyz GHI', 'abc DEF GHI'],
  ['abcdefgh', 'AbCdEfgh', 'aBcdefgH', 'ABCdEfgH'],
  [big + '123', 'Z' + big + '123', big + '124', 'Z' + big + '124'],
]) {
  for (const pair of [
    [l, r],
    [r, l],
  ])
    assert.deepEqual(mergeText(base, ...pair), { text: want, conflicts: [] });
}
for (const [base, l, r] of [
  ['ab', 'axb', 'ayb'],
  ['abcde', 'ae', 'abXde'],
  ['abcde', 'ae', 'ab!cde'],
  ['abc', 'aXc', 'aYc'],
])
  assert(mergeText(base, l, r).conflicts.length);
for (const live of [true, false]) {
  const merged = mergeText('1 abc 2', 'A axc 2', '1 ayc B', live);
  assert.equal(merged.text, live ? 'A axc B' : 'A ayc B');
  assert.deepEqual(merged.conflicts, [{ from: 3, to: 4 }]);
}
for (const [base, live, local] of [
  ["Ada's title", 'Remote conflict', 'Local conflict'],
  ['Example text', 'Other text', 'Private text'],
  ['A red car', 'A blue car', 'A green car'],
]) {
  assert.equal(mergeText(base, live, local).text, local);
  assert.equal(mergeText(base, live, local, true).text, live);
}
assert.equal(mergeText('abc', 'AbC', 'Xbc').text, 'XbC');
const styled = (head, tail) => ({
  text: head + ' middle ' + tail,
  textRuns: [
    { text: head },
    { text: ' middle ', style: { weight: 700 } },
    { text: tail },
  ],
});
assert.deepEqual(
  mergeSnapshot(styled('a', 'b'), styled('A', 'b'), styled('a', 'B')),
  styled('A', 'B'),
);
const svg = (cx, cy) => ({
  artwork: { markup: '<svg><circle cx="' + cx + '" cy="' + cy + '"/></svg>' },
});
assert.deepEqual(mergeSnapshot(svg(3, 4), svg(12, 4), svg(3, 18)), svg(12, 18));
const phrase = (before, word, after) => ({
  text: before + word + after,
  textRuns: [
    { text: before },
    { text: word, style: { weight: 700 } },
    { text: after },
  ],
});
for (const prefer of [false, true]) {
  const conflicts = [];
  const merged = mergeSnapshot(
    phrase('Before ', 'phrase', ' after'),
    phrase('Before ', 'my phrase', ' after!'),
    phrase('Yes. Before ', 'your phrase', ' after'),
    conflicts,
    '',
    prefer,
  );
  assert.deepEqual(
    merged,
    phrase('Yes. Before ', prefer ? 'my phrase' : 'your phrase', ' after!'),
  );
  assert.equal(conflicts.length, 1);
}
assert.deepEqual(
  mergeText('one two three', 'one new two three', 'red one new two three'),
  { text: 'red one new two three', conflicts: [] },
);
assert(
  mergeText('one two three', 'one today two three', 'red one new two three')
    .conflicts.length,
);
const sampleCode = (a, b, c) =>
  'const x = ' + a + '; const y = ' + b + ';\nconst z = ' + c + ';';
const testValues = [
  { javascript: sampleCode(1, 2, 3), style: { weight: 400 } },
  { javascript: sampleCode(4, 5, 6) + '\n// saved', style: { weight: 500 } },
  { javascript: '// draft\n' + sampleCode(7, 8, 9), style: { weight: 700 } },
];
const compareCode = (choices) => {
  const review = new MergeReview(choices);
  const unresolved = [];
  const merged = mergeSnapshot(
    ...testValues,
    unresolved,
    '',
    false,
    undefined,
    review,
  );
  return { review, merged, unresolved };
};
const { items } = compareCode().review;
assert.deepEqual(
  items.map((i) => [i.original, i.mine, i.theirs, i.line]),
  [
    ['1', '7', '4', 1],
    ['2', '8', '5', 1],
    ['3', '9', '6', 2],
    ['400', '700', '500', undefined],
  ],
);
const chosen = {
  [items[0].id]: { side: 'theirs' },
  [items[1].id]: { side: 'mine' },
  [items[2].id]: { side: 'manual', text: '10' },
  [items[3].id]: { side: 'theirs' },
};
const replay = compareCode(chosen);
assert(replay.review.complete);
assert.equal(replay.unresolved.length, 0);
assert.deepEqual(replay.merged, {
  javascript: '// draft\n' + sampleCode(4, 8, 10) + '\n// saved',
  style: { weight: 500 },
});
assert(
  !compareCode({ ...chosen, [items[3].id]: { side: 'manual', text: 'abc' } })
    .review.complete,
);
const colors = new MergeReview();
mergeText('A red car', 'A blue car', 'A green car', false, colors);
assert.deepEqual(
  colors.items.map((i) => [i.original, i.mine, i.theirs]),
  [['red', 'green', 'blue']],
);
const richInputs = [
  phrase('Left ', 'A', ' right'),
  phrase('Left ', 'B', ' RIGHT'),
  phrase('LEFT ', 'C', ' right'),
];
const richReview = new MergeReview();
mergeSnapshot(...richInputs, [], '', false, undefined, richReview);
assert.deepEqual(
  mergeSnapshot(
    ...richInputs,
    [],
    '',
    false,
    undefined,
    new MergeReview({
      [richReview.items[0].id]: { side: 'manual', text: 'edited' },
    }),
  ),
  phrase('LEFT ', 'edited', ' RIGHT'),
);
const insertion = new MergeReview();
mergeText('Hello world', 'Hello my world', 'Hello our world', false, insertion);
assert.equal(insertion.items[0].original, '');
assert.equal(
  mergeText(
    'Hello world',
    'Hello my world',
    'Hello our world',
    false,
    new MergeReview({
      [insertion.items[0].id]: { side: 'manual', text: '' },
    }),
  ).text,
  'Hello world',
);
console.log(
  'Passed exact highlights, multiple same-line and multiline code decisions, manual edits, blank replacements and retained styles.',
);
const atomic = [];
mergeSnapshot({ href: '/abc' }, { href: '/xbc' }, { href: '/aby' }, atomic);
assert.deepEqual(atomic, ['/href']);
console.log(
  'Passed Unicode, same-line, multiline, adjacent and identical edits, conflict choices, rich text and atomic links.',
);

const server = await localEditor(0, await mkdtemp('work/text-merge-'));
const origin = 'http://127.0.0.1:' + server.address().port;
const { api, project, link } = studioFixture(origin);
const digest = (s) => createHash('sha256').update(s).digest('hex');
try {
  const site = await project('blank');
  const [a, b] = await Promise.all([
    link(site, 'standard'),
    link(site, 'standard'),
  ]);
  const page = 'home';
  const get = () => a.call('get_page', { page });
  const original = 'One small step. Two giant leaps.';
  const first = 'One short step. Two giant leaps.';
  const last = 'One small step. Two long leaps.';
  const combined = 'One short step. Two long leaps.';
  const { id } = await a.call('add_section', {
    page,
    kind: 'text',
    heading: 'Paragraph',
    body: original,
  });
  const sec = async () => (await get()).sections.find((n) => n.id === id);
  const update = (client, s, body) =>
    client.call('update_section', {
      page,
      id,
      changes: { body },
      ifVersion: s.version,
      designVersion: s.designVersion,
    });
  const start = await get();
  await Promise.all([update(a, start, first), update(b, start, last)]);
  assert.equal((await sec()).body, combined);
  await assert.rejects(
    update(a, start, original.replace('small', 'large')),
    /changed.*body.*line:column/,
  );
  assert.equal((await sec()).body, combined);
  const fieldId = 'home:summary';
  const field = async () =>
    (await get()).pageFields.find((f) => f.fieldId === fieldId);
  const write = (client, base, value) =>
    client.call('update_text', {
      page,
      fieldId,
      ifVersion: base.version,
      designVersion: start.designVersion,
      value,
    });
  await write(a, await field(), original);
  const baseField = await field();
  await write(a, baseField, first);
  assert.equal((await write(b, baseField, last)).value, combined);
  assert.equal((await field()).value, combined);
  await assert.rejects(
    write(a, baseField, 'One wide step. Two giant leaps.'),
    /changed.*line:column/,
  );
  const raw = (base, value) =>
    api('content', { id: fieldId, version: base.version, value }, site);
  const field2 = await field();
  await raw(field2, 'Before ' + combined);
  assert.equal(
    (await raw(field2, combined + ' After')).value,
    'Before ' + combined + ' After',
  );
  await assert.rejects(raw(field2, 'Disputed ' + combined), /409.*changed/);
  console.log(
    'Passed same-paragraph MCP edits, saved field history and overlapping Studio saves.',
  );

  const writeRule = (client, version, props) =>
    client.call('update_template', {
      page,
      version,
      rule: { target: id, scope: page, ...props },
    });
  const view = () => a.call('get_template_structure', { page });
  const before = (await view()).version;
  await writeRule(a, before, { text: 'Earlier ' + combined });
  await writeRule(b, before, { text: combined + ' Later' });
  assert.equal(
    (await sec()).body,
    'Earlier ' + combined + ' Later',
    'First edits must use the inherited text',
  );
  await writeRule(a, (await view()).version, styled('left', 'right'));
  const styleStart = await get();
  await update(a, styleStart, 'LEFT middle right');
  await update(b, styleStart, 'left middle RIGHT');
  const rule = (await view()).design.rules.find((r) => r.target === id);
  assert.equal(rule.text, 'LEFT middle RIGHT');
  assert.deepEqual(rule.textRuns, styled('LEFT', 'RIGHT').textRuns);
  console.log(
    'Passed first-time template overrides and formatted section edits with surviving word styles.',
  );

  const code = 'const a = 10; const b = 20;\nconsole.log(a, b);';
  const { id: component } = await a.call('add_section', {
    page,
    kind: 'html',
    heading: 'Demo',
    html: '<p>Example</p>',
    javascript: code,
  });
  const target = { page, id: component, field: 'javascript' };
  const read = () => a.call('get_section_code', target);
  const change = (client, s, find, replace) =>
    client.call('replace_section_text', {
      ...target,
      ifVersion: s.version,
      ifHash: s.sha256,
      find,
      replace,
      reviewedForUpload: true,
    });
  const c = await read();
  await change(a, c, '10', '15');
  const receipt = await change(b, c, '20', '25');
  const merged = code.replace('10', '15').replace('20', '25');
  assert.equal((await read()).content, merged);
  assert.equal(receipt.sha256, digest(merged));
  assert.equal(receipt.bytes, Buffer.byteLength(merged));
  await assert.rejects(
    change(a, c, '20', '26'),
    /changed.*javascript.*line:column/,
  );
  await assert.rejects(
    change(a, { ...c, sha256: '0'.repeat(64) }, '10', '13'),
    /changed/,
  );
  const uploadBase = await read();
  const uploaded = merged.replace('25', '2500');
  const ticket = await a.call('get_section_code_upload_url', {
    ...target,
    ifVersion: uploadBase.version,
    ifHash: uploadBase.sha256,
    reviewedForUpload: true,
    sha256: digest(uploaded),
    size: Buffer.byteLength(uploaded),
  });
  await change(b, uploadBase, '15', '1500');
  const url = new URL(ticket.url);
  const response = await fetch(origin + url.pathname + url.search, {
    method: 'POST',
    headers: ticket.headers,
    body: uploaded,
  });
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  assert.equal(result.sha256, digest(uploaded.replace('15', '1500')));
  assert.equal(result.bytes, Buffer.byteLength((await read()).content));
  const css = (client, version, value) =>
    client.call('set_page_css', { page, ifVersion: version, css: value });
  await css(a, (await get()).version, 'p{margin:10px;padding:20px}');
  const cssBase = (await get()).version;
  await css(a, cssBase, 'p{margin:17px;padding:20px}');
  await css(b, cssBase, 'p{margin:10px;padding:24px}');
  assert.equal((await get()).customCss, 'p{margin:17px;padding:24px}');
  const meta = await a.call('update_site_metadata', {
    ifVersion: (await a.call('get_site_metadata')).version,
    description: original,
  });
  await a.call('update_site_metadata', {
    ifVersion: meta.version,
    description: first,
  });
  assert.equal(
    (
      await b.call('update_site_metadata', {
        ifVersion: meta.version,
        description: last,
      })
    ).description,
    combined,
  );
  const updateLoading = (client, version, customJs) =>
    client.call('update_loading_animation', {
      ifVersion: version,
      settings: { customJs },
    });
  const loading = await updateLoading(
    a,
    (await a.call('get_loading_animation')).version,
    code,
  );
  await updateLoading(a, loading.version, code.replace('10', '15'));
  assert.equal(
    (await updateLoading(b, loading.version, code.replace('20', '25'))).settings
      .customJs,
    merged,
  );
  console.log(
    'Passed same-line JavaScript, authenticated uploads, final hashes, CSS, metadata and loading code.',
  );
  await raw(await field(), original);
  const draft = await b.call('start_website_draft');
  const inDraft = (tool, args) =>
    b.call('edit_website_draft', {
      draft: draft.id,
      revision: draft.revision,
      tool,
      arguments: args,
    });
  const preview = await inDraft('get_page', { page });
  const saved = await field();
  await inDraft('update_text', {
    page,
    fieldId,
    designVersion: preview.designVersion,
    ifVersion: preview.pageFields.find((f) => f.fieldId === fieldId).version,
    value: first,
  });
  await raw(saved, last);
  const review = await api(
    'mcp-links',
    {
      action: 'review-website',
      id: b.connection.id,
    },
    site,
  );
  assert(review.autoMerged && !review.stale);
  assert.equal((await field()).value, last, 'Review must stay private');
  await api(
    'mcp-links',
    {
      action: 'approve-website',
      id: b.connection.id,
      draft: review.id,
      revision: review.revision,
      token: review.token,
    },
    site,
  );
  assert.equal((await field()).value, combined);
  console.log(
    'Passed private website draft merge, review isolation and explicit approval.',
  );
  const seed = 'Set 1 with 2 and 3 points';
  await raw(await field(), seed);
  const conflictDraft = await b.call('start_website_draft');
  const invoke = (tool, args) =>
    b.call('edit_website_draft', {
      draft: conflictDraft.id,
      revision: conflictDraft.revision,
      tool,
      arguments: args,
    });
  const snap = await invoke('get_page', { page });
  await invoke('update_text', {
    page,
    fieldId,
    ifVersion: snap.pageFields.find((f) => f.fieldId === fieldId).version,
    designVersion: snap.designVersion,
    value: 'New Set 4 with 5 and 6 points',
  });
  await raw(await field(), 'Set 7 with 8 and 9 points now');
  const request = (action, extra = {}) =>
    api('mcp-links', { action, id: b.connection.id, ...extra }, site);
  const decision = (r) => ({
    draft: r.id,
    revision: r.revision,
    token: r.token,
  });
  const check = await request('review-website');
  assert(check.stale);
  assert.deepEqual(
    check.overlaps.map((i) => [i.mine, i.theirs]),
    [
      ['4', '7'],
      ['5', '8'],
      ['6', '9'],
    ],
  );
  const choices = {
    [check.overlaps[0].id]: { side: 'mine' },
    [check.overlaps[1].id]: { side: 'theirs' },
    [check.overlaps[2].id]: { side: 'manual', text: '10' },
  };
  await assert.rejects(
    request('merge-website', { ...decision(check), choices: {} }),
    /409/,
  );
  await assert.rejects(
    request('merge-website', {
      ...decision(check),
      choices: { ...choices, extra: { side: 'mine' } },
    }),
    /409/,
  );
  await raw(await field(), 'Set 7 with 8 and 9 points now!');
  await assert.rejects(
    request('merge-website', { ...decision(check), choices }),
    /409/,
  );
  const fresh = await request('review-website');
  await request('merge-website', { ...decision(fresh), choices });
  assert.equal((await field()).value, 'Set 7 with 8 and 9 points now!');
  const reviewed = await request('review-website');
  assert(!reviewed.stale);
  await request('approve-website', decision(reviewed));
  assert.equal((await field()).value, 'New Set 4 with 8 and 10 points now!');
  console.log(
    'Passed owner-only draft comparisons, stale and incomplete resolutions, private merge and fresh approval.',
  );
} finally {
  server.closeAllConnections();
  server.close();
}
