import assert from 'node:assert/strict';

export async function testTeamBrief({
  api,
  create,
  call,
  rejects,
  rpc,
  ada,
  bob,
}) {
  const project = await create('regelerate', 'Shared requirements');
  const endpoint = (path, data, user = ada) =>
    api('/api/' + path, data, project, user);
  const post = (data, user) => endpoint('brief', data, user);
  const save = (notes, version, user) =>
    post({ action: 'save', version, notes }, user);
  const team = async () => (await post({ action: 'threads' })).json();
  const link = async (name, mode = 'template', user = ada) => {
    const created = await (
      await endpoint('mcp-links', { days: 1, name, mode }, user)
    ).json();
    return {
      id: created.link.id,
      key: new URL(created.url).searchParams.get('key'),
    };
  };
  const one = await link('All-team'),
    two = await link('Separate', 'template', bob),
    writer = await link('Writer', 'standard');
  const invoke = (tool, args = {}) => call(one.key, tool, args);
  const packet = () => invoke('get_edit_brief');
  const tools = (await rpc(one.key, 'tools/list', {})).tools;
  assert.ok(tools.find((t) => t.name === 'review_team_brief'));
  const { tree, version } = await invoke('get_template_structure', {
    page: 'home',
  });
  const target = tree.find((t) => t.text?.includes('A gel made')).key;
  const note = {
    id: 'same-id',
    team: true,
    body: 'Show the heading',
    page: 'home',
    element: target,
    label: 'Heading',
    instance: '',
    block: '',
    tag: 'h1',
    section: 'hidden section',
    excerpt: 'private draft',
    style: 'hidden style',
    viewport: [1000, 800],
    point: [0.25, 0.3],
    box: [0, 0, 20, 50],
    done: false,
    revision: version,
  };
  const privateNote = {
    ...note,
    id: 'mine-only',
    team: false,
    body: 'Private thoughts',
  };
  const closed = { ...note, id: 'finished', done: true, body: 'Resolved pin' };
  assert.equal((await save([note, privateNote, closed], 0, ada)).status, 200);
  const otherPage = {
    ...note,
    id: 'different-page',
    page: 'attributions',
    element: '',
    tag: 'page',
    body: 'Check mobile layout',
  };
  const second = { ...note, body: 'Hide the heading' };
  assert.equal(
    (await save([second, otherPage, privateNote], 0, bob)).status,
    200,
  );
  const threads = (await team()).threads;
  const add = (thread, body, user = bob) =>
    post({ action: 'reply', thread, body }, user);
  await add(threads[0].id, 'Try a compact heading.');
  await add(threads[0].id, 'Keep the full title.', ada);
  await add(threads[1].id, 'Finished.');
  const scope = async () => ({
    action: 'share',
    link: one.id,
    scope: 'team',
    teamRevision: (await team()).revision,
  });
  const req = await scope();
  assert.equal((await post({ ...req, teamRevision: 0 })).status, 409);
  assert.equal((await post({ ...req, link: writer.id })).status, 403);
  assert.equal((await post(req, bob)).status, 403);
  const original = await packet();
  assert.equal(original.scope, 'team');
  assert.equal(original.requests.length, 3);
  assert.equal(original.completed.length, 1);
  assert.equal(original.completed[0].replies[0].body, 'Finished.');
  assert.deepEqual(
    original.requests.map((r) => r.number),
    [1, 3, 4],
  );
  assert.deepEqual(
    original.requests[0].replies.map((r) => r.body),
    ['Try a compact heading.', 'Keep the full title.'],
  );
  assert.notEqual(original.requests[0].author, original.requests[1].author);
  assert.notEqual(original.requests[0].id, original.requests[1].id);
  assert.doesNotMatch(
    JSON.stringify(original),
    /Private thoughts|private draft|hidden style|hidden section/,
  );
  const other = await call(two.key, 'get_edit_brief', {});
  assert.deepEqual(other.requests, original.requests);
  assert.notEqual(other.review.id, original.review.id);
  assert.equal((await packet()).review.id, original.review.id);
  const writable = await call(writer.key, 'get_edit_brief', {});
  assert.deepEqual(writable.requests, original.requests);
  assert.doesNotMatch(
    JSON.stringify(writable),
    /Private thoughts|private draft|hidden style|hidden section/,
  );
  assert.equal(writable.review, undefined);
  assert.deepEqual(original.reviewGroups, [[1, 3]]);
  assert.deepEqual(original.review.conflicts[0].pins, [1, 3]);
  const preview = () =>
    invoke('preview_changes', {
      version,
      page: 'home',
      rule: { target, scope: 'home', text: 'Combined proposal' },
    });
  const assess = (reviewId, conflicts = [], reviewed = [1, 3, 4]) =>
    invoke('review_team_brief', { reviewId, conflicts, reviewed });
  await rejects(preview(), /review_team_brief/);
  await rejects(
    invoke('update_theme', { theme: { accent: '#123456' }, version }),
    /review_team_brief/,
  );
  await rejects(assess(original.review.id, [], [1, 3]), /every open pin/);
  await rejects(
    assess(original.review.id, [{ pins: [2], reason: 'Done' }]),
    /affected open/,
  );
  const result = await assess(original.review.id, [
    { pins: [1], reason: 'The replies disagree about title length.' },
  ]);
  assert.equal(result.state, 'conflicts');
  assert.equal(result.conflicts.length, 2);
  await rejects(assess(original.review.id), /complete/);
  await rejects(preview(), /Unresolved/);
  const decision = {
    action: 'clarify',
    link: one.id,
    reviewId: original.review.id,
    direction: 'Use the full heading on all devices.',
  };
  assert.equal((await post(decision, bob)).status, 403);
  assert.equal((await post(decision)).status, 200);
  const clarified = await packet();
  assert.equal(clarified.review.decisions[0].direction, decision.direction);
  await rejects(assess(original.review.id), /latest team brief/);
  await rejects(preview(), /review_team_brief/);
  assert.equal((await assess(clarified.review.id)).state, 'ready');
  const stage = async () => {
    await preview();
    const response = await endpoint('mcp-links', {
      action: 'template-draft',
      id: one.id,
    });
    const imported = await response.json();
    assert.equal(response.status, 200, JSON.stringify(imported).slice(0, 100));
    const staged = await endpoint('template-design', {
      action: 'preview',
      ...imported,
    });
    assert.equal(staged.status, 200);
    return (await staged.json()).token;
  };
  const token = await stage();
  const apply = (token) =>
    endpoint('template-design', { action: 'apply', version, token });
  await add(threads[0].id, 'New direction after review');
  assert.equal((await apply(token)).status, 409);
  const changed = await packet();
  assert.equal(changed.stale, false);
  assert.notEqual(changed.review.id, clarified.review.id);
  assert.equal(
    changed.requests[0].replies.at(-1).body,
    'New direction after review',
  );
  assert.equal(
    (await call(two.key, 'get_edit_brief', {})).requests[0].replies.length,
    3,
  );
  await rejects(assess(clarified.review.id), /latest team brief/);
  await rejects(preview(), /review_team_brief/);
  assert.equal(
    (
      await save(
        [{ ...second, body: 'Use a compact layout' }, otherPage, privateNote],
        1,
        bob,
      )
    ).status,
    200,
  );
  const refreshed = await packet();
  assert.equal(refreshed.requests[0].replies.length, 3);
  assert.deepEqual(refreshed.review.decisions, []);
  assert.equal((await assess(refreshed.review.id)).state, 'ready');
  const finalToken = await stage();
  assert.equal((await apply(finalToken)).status, 200);
  assert.equal((await packet()).stale, false);
  assert.equal((await packet()).designVersion, version + 1);
  assert.equal((await packet()).review.state, 'pending');
  // Conflicting replies in a single discussion still block an empty AI report.
  await save([{ ...note, body: 'Keep this heading' }], 1, ada);
  await add(threads[0].id, 'Hide this heading');
  await add(threads[0].id, 'Show this heading');
  await add(threads[0].id, 'Make the heading red');
  await add(threads[0].id, 'Make the heading blue');
  const replyConflict = await packet();
  const held = await assess(
    replyConflict.review.id,
    [],
    replyConflict.requests.map((r) => r.number),
  );
  assert.equal(held.state, 'conflicts');
  assert.deepEqual(
    held.conflicts.map((f) => f.pins),
    [[1], [1]],
  );
  assert.match(held.conflicts[0].reason, /visibility/);
  assert.match(held.conflicts[1].reason, /color/);
  await add(threads[0].id, 'Please update for the latest design');
  const updated = await packet();
  assert.equal(
    updated.requests[0].replies.at(-1).body,
    'Please update for the latest design',
  );
  assert.equal(updated.review.state, 'pending');
  await save([privateNote], 2, ada);
  await save([privateNote], 2, bob);
  const empty = await packet();
  assert.deepEqual(empty.requests, []);
  assert.deepEqual(empty.completed, []);
  assert.equal(empty.review.state, 'ready');
  assert.doesNotMatch(
    JSON.stringify(empty),
    /Private thoughts|Please update|compact/,
  );
  await invoke('start_website_draft');
  await save([note], 3, ada);
  const late = await packet();
  await rejects(
    invoke('create_page', { slug: 'arrival', title: 'Additional page' }),
    /review_team_brief/,
  );
  assert.equal((await assess(late.review.id, [], [1])).state, 'ready');
  await invoke('create_page', { slug: 'arrival', title: 'Additional page' });
  const proposal = async () =>
    endpoint('mcp-links', { action: 'review-website', id: one.id });
  const firstDraft = await (await proposal()).json();
  assert.ok(firstDraft.pages.includes('arrival'));
  await add((await team()).threads[0].id, 'Check the newly added page.');
  assert.equal(
    (
      await endpoint('mcp-links', {
        action: 'approve-website',
        id: one.id,
        draft: firstDraft.id,
        revision: firstDraft.revision,
        token: firstDraft.token,
      })
    ).status,
    409,
  );
  const again = await packet();
  assert.equal((await assess(again.review.id, [], [1])).state, 'ready');
  assert.equal(
    (await proposal()).status,
    409,
    'An old version still needs the new feedback',
  );
  await invoke('add_section', {
    page: 'arrival',
    kind: 'text',
    body: 'Updated after the reply',
  });
  const latest = await (await proposal()).json();
  assert.equal(latest.id, firstDraft.id);
  assert.ok(latest.revision > firstDraft.revision);
  assert.equal(
    (
      await endpoint('mcp-links', {
        action: 'discard-website',
        id: one.id,
        draft: latest.id,
        revision: latest.revision,
      })
    ).status,
    200,
  );
  console.log(
    'Passed live team MCP updates on multiple links, private exclusions, mandatory conflict review, owner decisions, stale reply checks and apply.',
  );
}
