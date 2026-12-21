import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

// Short-lived download cache, separate from wiki.sqlite. Store only completed
// plans and status records. Never replay an interrupted export against newer
// project data. Original media remain file references, checked again at download.
export function createExportJournal(dataDir) {
  const directory = path.resolve(dataDir, 'export-cache', 'jobs');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(directory, 'downloads.sqlite'));
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, state TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS bundles (id TEXT PRIMARY KEY, summary TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS entries (
      bundle TEXT REFERENCES bundles(id) ON DELETE CASCADE,
      kind TEXT NOT NULL, position INTEGER NOT NULL,
      metadata TEXT NOT NULL, bytes BLOB,
      PRIMARY KEY(bundle, kind, position)
    );
  `);
  const writeJob = db.prepare(
    'INSERT INTO jobs VALUES(?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state',
  );
  const writePlan = db.prepare('INSERT INTO bundles VALUES(?,?)');
  const writeEntry = db.prepare('INSERT INTO entries VALUES(?,?,?,?,?)');
  const dropJob = db.prepare('DELETE FROM jobs WHERE id=?');
  const dropPlan = db.prepare('DELETE FROM bundles WHERE id=?');
  const planExists = db.prepare('SELECT 1 FROM bundles WHERE id=?');
  const readEntries = db.prepare(
    'SELECT metadata, bytes FROM entries WHERE bundle=? AND kind=? ORDER BY position',
  );

  return {
    directory,
    jobs() {
      const result = new Map();
      for (const row of db
        .prepare('SELECT id,state FROM jobs ORDER BY rowid')
        .all()) {
        const job = JSON.parse(row.state);
        if (job.state === 'queued' || job.state === 'preparing') {
          job.state = 'failed';
          job.errorStatus = 409;
          job.error = job.message =
            'Export interrupted by server restart. Prepare a fresh export.';
          writeJob.run(row.id, JSON.stringify(job));
        }
        result.set(row.id, job);
      }
      return result;
    },
    saveJob(job) {
      writeJob.run(job.id, JSON.stringify(job));
    },
    deleteJob(id) {
      dropJob.run(id);
    },
    hasPlan(id) {
      return Boolean(planExists.get(id));
    },
    plans() {
      // Reopen just the summaries. Do not read all retained files into RAM.
      return new Map(
        db
          .prepare('SELECT id,summary FROM bundles ORDER BY rowid')
          .all()
          .map(({ id, summary }) => [id, JSON.parse(summary)]),
      );
    },
    savePlan(id, { entries, ...summary }) {
      db.exec('BEGIN IMMEDIATE');
      try {
        writePlan.run(id, JSON.stringify(summary));
        for (const [kind, list] of Object.entries(entries)) {
          list.forEach(({ data, ...metadata }, i) => {
            writeEntry.run(id, kind, i, JSON.stringify(metadata), data ?? null);
          });
        }
        db.exec('COMMIT');
        return summary;
      } catch (error) {
        if (db.isTransaction !== false) db.exec('ROLLBACK');
        throw error;
      }
    },
    entries(id, kind) {
      const list = [];
      for (const { metadata, bytes } of readEntries.iterate(id, kind)) {
        const entry = JSON.parse(metadata);
        if (bytes !== null)
          entry.data = Buffer.from(
            bytes.buffer,
            bytes.byteOffset,
            bytes.byteLength,
          );
        list.push(entry);
      }
      return list;
    },
    deletePlan(id) {
      dropPlan.run(id);
    },
    close() {
      db.close();
    },
  };
}
