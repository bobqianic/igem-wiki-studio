import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { currentYear, destination, fromConfig } from './competition.mjs';
import { publicationComplete } from '../upload-helper/gitlab.mjs';
import { localEditor } from './preview-studio.mjs';
import { studioFixture } from './studio-mcp-fixture.mjs';

const team = 'sample-team';
const url = 'https://2027.igem.wiki/' + team + '/';
const parsed = destination(url);
assert.equal(parsed.year, '2027');
assert.equal(parsed.repository, 'https://gitlab.igem.org/2027/sample-team');
assert.equal(destination(team).year, currentYear());
assert.equal(destination('igem.wiki/sample-team', 2028).year, '2028');
assert.deepEqual(destination('  2027.IGEM.WIKI/Sample-Team/Results?q=1#abc  '), parsed);
assert.deepEqual(destination(team, 2027), parsed);
assert.deepEqual(fromConfig({ teamSlug: team, repository: parsed.repository }), parsed);
assert.throws(() => fromConfig({ teamSlug: 'wrong', repository: parsed.repository }));
assert.throws(() => fromConfig({ teamSlug: team, year: 2029, repository: parsed.repository }));
assert.throws(() => destination(url, 2029));
for (const bad of ['2027.igem.wiki', 'https://2027.igem.wiki@invalid.example/team',
  'https://2027.igem.wiki.invalid.example/team', 'https://2027.igem.wiki/../team',
  '2027.igem.wiki/too--many', 'http://invalid.example/team', 'a'.repeat(81)])
  assert.throws(() => destination(bad));
for (const bad of ['', null, [], {}, '20', '2037/other', '2e03', 20000])
  assert.throws(() => destination(team, bad));
assert(publicationComplete({ url: parsed.repository + '/-/merge_requests/73' }));
assert(!publicationComplete({ url: parsed.repository + '/-/tree/main' }));
console.log('PASS exact wiki hosts, year selection, legacy config, review links and mismatches.');

const dir = await mkdtemp(path.resolve('work/competition-'));
const server = await localEditor(0, dir);
try {
  const { project, link } = studioFixture('http://127.0.0.1:' + server.address().port);
  const id = await project('regelerate');
  const ai = await link(id, 'developer');
  assert(ai.schema('export_website').year);
  const requestId = randomUUID();
  const start = (args) => ai.call('export_website', { format: 'igem', requestId, ...args });
  const { job } = await start({ team: url });
  assert.equal((await start({ team, year: '2027' })).job, job);
  await assert.rejects(start({ team, year: '2028' }), /different team or competition year/);
  await assert.rejects(start({ team: url, year: '2028' }), /does not match/);
  for (let i = 0; i < 180; i++) {
    const status = await ai.call('get_export_job', { job });
    if (status.state === 'ready') {
      assert.equal(status.result.wiki, url);
      assert.equal(status.result.repository, parsed.repository);
      assert.equal(status.result.year, parsed.year);
      assert.equal(status.result.downloads.length, 2);
      console.log('PASS real MCP year-aware export and cross-year retry protection.');
      break;
    }
    assert.notEqual(status.state, 'failed', status.error);
    assert(i < 179, 'Export timed out');
    await wait(300);
  }
} finally {
  server.close();
  server.closeAllConnections();
}
