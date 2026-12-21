import assert from 'node:assert/strict';
import { temporaryWorkspace } from './test-scratch.mjs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { Writable } from 'node:stream';
import { createExportJournal } from '../selfhost-dist/server/export-journal.mjs';
import { createExportJobs } from '../selfhost-dist/server/export-jobs.mjs';
import { createBundleExports } from '../selfhost-dist/server/export-bundles.mjs';

const dataDir = await temporaryWorkspace('restart');
let clock = Date.now();
const now = () => clock;
const args = {
  userId: 'owner',
  project: { id: 'project', name: 'Snapshot' },
  values: { brand: 'Original content' },
  template: {
    pages: [
      'attributions',
      'contribution',
      'engineering',
      'human-practices',
    ].map((slug) => ({ slug, layers: [] })),
  },
  team: 'test-team',
};
const owner = { userId: args.userId, projectId: args.project.id };
const requestId = randomUUID();
function start() {
  const journal = createExportJournal(dataDir);
  const bundles = createBundleExports({
    dataDir,
    journal,
    now,
    clientDir: path.resolve('selfhost-dist/client'),
  });
  const jobs = createExportJobs({
    journal,
    now,
    prepare: (input) => bundles.prepare(input),
  });
  return {
    jobs,
    bundles,
    journal,
    close() {
      jobs.close();
      bundles.close();
      journal.close();
    },
  };
}
async function download(service, id, key, identity = owner) {
  const hash = createHash('sha256');
  const res = new Writable({
    write(chunk, encoding, done) {
      hash.update(chunk);
      done();
    },
  });
  res.writeHead = (status) => assert.equal(status, 200);
  await service.bundles.download({ ...identity, id, key, res });
  return hash.digest('hex');
}
let service = start();
try {
  const job = service.jobs.start(args, requestId);
  const status = () => service.jobs.get({ ...owner, id: job.id });
  for (
    let i = 0;
    i < 1200 && ['queued', 'preparing'].includes(status().state);
    i++
  )
    await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(status().state, 'ready', status().error);
  const plan = status().result.id;
  const source = await download(service, plan, 'source');
  const assets = await download(service, plan, 'assets');
  const pending = service.jobs.start(args, randomUUID());
  service.close();
  args.values.brand = 'Newer content';
  service = start();
  assert.equal(service.jobs.start(args, requestId).id, job.id);
  assert.equal(status().state, 'ready');
  assert.equal(service.jobs.get({ ...owner, id: pending.id }).state, 'failed');
  assert.equal(await download(service, plan, 'source'), source);
  assert.equal(await download(service, plan, 'assets'), assets);
  for (const identity of [
    { ...owner, userId: 'another' },
    { ...owner, projectId: 'another' },
  ]) {
    assert.throws(() => service.jobs.get({ ...identity, id: job.id }), {
      status: 404,
    });
    await assert.rejects(download(service, plan, 'source', identity), {
      status: 404,
    });
  }
  // Hold the first write across expiry. New requests must fail while the
  // first stream retains its files until it completes.
  let resume;
  const started = Promise.withResolvers();
  const slow = new Writable({
    write(_chunk, _encoding, done) {
      if (resume) return done();
      resume = done;
      started.resolve();
    },
  });
  slow.writeHead = (status) => assert.equal(status, 200);
  const streaming = service.bundles.download({
    ...owner,
    id: plan,
    key: 'source',
    res: slow,
  });
  await Promise.race([started.promise, streaming]);
  assert.ok(resume);
  clock += 1800001;
  assert.throws(status, { status: 404 });
  await assert.rejects(download(service, plan, 'assets'), { status: 404 });
  assert.equal(service.journal.hasPlan(plan), true);
  resume();
  await streaming;
  assert.equal(service.journal.hasPlan(plan), false);
  console.log(
    'PASS: frozen source and assets survive reopen, requests deduplicate, interrupted jobs fail cleanly, and permissions and expiry survive.',
  );
} finally {
  service.close();
}
