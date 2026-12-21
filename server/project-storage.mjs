import { gzipSync, gunzipSync } from 'node:zlib';
import { rmSync, unlinkSync, lstatSync, createReadStream } from 'node:fs';
import { link, lstat, rename, unlink } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

// Store only older, immutable revisions as gzip BLOBs. Active layouts and
// snapshots stay readable JSON. Importers without these connection-local
// triggers can still write ordinary text to the same database.
const threshold = 4096;
export function packHistory(text) {
  if (typeof text !== 'string' || text.length < threshold) return text;
  const zipped = gzipSync(text, { level: 1 });
  return zipped.length < Buffer.byteLength(text) * 0.9 ? zipped : text;
}
export function unpackHistory(value) {
  return value instanceof Uint8Array
    ? gunzipSync(value).toString('utf8')
    : value;
}
const registered = new WeakSet();
const histories = ['layout_history', 'studio_design_history'];
export function installHistoryCompression(db, table) {
  if (!histories.includes(table)) throw Error('Unknown history table');
  if (!registered.has(db)) {
    db.function('studio_pack_history', packHistory);
    registered.add(db);
  }
  db.exec(
    'CREATE TEMP TRIGGER IF NOT EXISTS compress_' +
      table +
      ' AFTER INSERT ON main.' +
      table +
      " WHEN typeof(NEW.value)='text' AND length(CAST(NEW.value AS BLOB)) >= " +
      threshold +
      ' BEGIN UPDATE ' +
      table +
      ' SET value=studio_pack_history(NEW.value) WHERE rowid=NEW.rowid; END;',
  );
}

// Migrate a couple of old rows per idle turn, without dropping a version or
// forcing an exclusive VACUUM. SQLite can reuse the released pages.
export function compactHistory(db) {
  let i = 0,
    last = 0,
    timer;
  const tasks = histories.map((table) => ({
    read: db.prepare(
      'SELECT rowid AS seq,value FROM ' +
        table +
        " WHERE rowid>? AND typeof(value)='text' AND length(CAST(value AS BLOB))>=? ORDER BY rowid LIMIT 2",
    ),
    update: db.prepare(
      'UPDATE ' + table + ' SET value=? WHERE rowid=? AND value=?',
    ),
  }));
  function step() {
    try {
      const task = tasks[i],
        rows = task.read.all(last, threshold);
      for (const row of rows) {
        last = row.seq;
        const packed = packHistory(row.value);
        if (packed !== row.value) task.update.run(packed, row.seq, row.value);
      }
      if (rows.length < 2) {
        i++;
        last = 0;
      }
      if (i < tasks.length) timer = setTimeout(step, 40).unref();
      else db.exec('PRAGMA wal_checkpoint(PASSIVE)');
    } catch (err) {
      console.warn('Revision compression deferred:', err.message);
    }
  }
  timer = setTimeout(step, 250).unref();
  return () => clearTimeout(timer);
}

const byProjectId = [
  'project_blocks',
  'project_presence',
  'template_previews',
  'template_changes',
  'project_source',
  'project_source_history',
  'project_source_locks',
  'studio_design_history',
  'mcp_media_uploads',
  'mcp_links',
  'studio_setting_history',
  'studio_media',
  'layout_history',
];
const byProject = [
  'studio_drafts',
  'studio_threads',
  'studio_notes',
  'studio_note_shares',
  'studio_discussion_versions',
  'studio_mcp_design_proposals',
  'studio_website_proposals',
  'page_trash',
  'detached_rules',
  'studio_direct_proposals',
  'website_versions',
  'website_messages',
  'website_counts',
  'website_hosts',
  'website_access',
  'igem_publish',
  'mcp_imports',
];

// A file can survive its original project via a paste, archived team template,
// older revision, restored page or pending proposal. Only collect known uploads
// from the explicitly confirmed projects. Never sweep the shared media folder.
const references = {
  blocks: ['value'],
  project_blocks: ['value'],
  studio_media: ['url'],
  layout_history: ['value'],
  studio_design_history: ['value'],
  studio_setting_history: ['value'],
  studio_drafts: ['value'],
  studio_templates: ['payload'],
  studio_template_versions: ['payload'],
  project_source: ['content'],
  project_source_history: ['content'],
  page_trash: ['payload'],
  detached_rules: ['payload'],
  studio_direct_proposals: ['data'],
  studio_mcp_design_proposals: ['design', 'original'],
  studio_website_proposals: ['metadata'],
  studio_threads: ['pin'],
  studio_notes: ['notes'],
  studio_note_shares: ['snapshot'],
  website_versions: ['options'],
  template_changes: ['before_theme', 'after_theme'],
};
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const filePattern = /^[a-f0-9-]{36}\.[a-z0-9]+$/i;
async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

// Finalized uploads are immutable. Share disk blocks for byte-identical files
// without changing their separate URLs, names or permissions. On filesystems
// without hard links the original remains untouched.
export async function shareUploadBytes(db, dataDir, project, key, size) {
  if (!project || !filePattern.test(key)) return;
  const folder = path.join(dataDir, 'media');
  const target = path.join(folder, key);
  const temp = path.join(folder, '.shared-' + randomUUID());
  let linked = false;
  try {
    const matches = db
      .prepare(`SELECT url FROM studio_media
      WHERE project_id=? AND bytes=? AND rowid < (SELECT rowid FROM studio_media WHERE project_id=? AND url=?)
      ORDER BY rowid DESC LIMIT 8`)
      .all(project, size, project, '/api/media/' + key);
    if (!matches.length) return;
    let fingerprint;
    for (const { url } of matches) {
      const name = url.slice(11);
      if (
        !url.startsWith('/api/media/') ||
        !filePattern.test(name) ||
        path.extname(name) !== path.extname(key)
      )
        continue;
      const original = path.join(folder, name);
      const info = await lstat(original).catch(() => null);
      if (!info?.isFile() || info.size !== size) continue;
      fingerprint ??= await digest(target);
      if (fingerprint !== (await digest(original))) continue;
      await link(original, temp);
      linked = true;
      if (
        !db.isOpen ||
        !db
          .prepare('SELECT 1 FROM studio_media WHERE project_id=? AND url=?')
          .get(project, '/api/media/' + key)
      )
        return;
      await rename(temp, target);
      return;
    }
  } catch {
    // Optimization only. The original upload is already complete.
  } finally {
    if (linked) await unlink(temp).catch(() => {});
  }
}
function excludeReferences(db, files, draft = false) {
  const tables = draft
    ? new Set(
        db
          .prepare("SELECT name FROM sqlite_schema WHERE type='table'")
          .all()
          .map((row) => row.name),
      )
    : null;
  if (draft && !tables.has('project_blocks'))
    throw Error('Incomplete proposal');
  for (const [table, columns] of Object.entries(
    draft ? { ...references, draft_base: ['value'] } : references,
  )) {
    if (tables && !tables.has(table)) continue;
    for (const row of db
      .prepare('SELECT ' + columns.join(',') + ' FROM ' + table)
      .iterate()) {
      for (const raw of Object.values(row)) {
        const text = unpackHistory(raw);
        if (typeof text !== 'string') continue;
        for (const [file] of text.matchAll(/[a-f0-9-]{36}\.[a-z0-9]+/gi))
          files.delete(file.toLowerCase());
        if (!files.size) return;
      }
    }
  }
}

function keepReferenced(db, dataDir, files) {
  if (!files.size) return;
  excludeReferences(db, files);
  // Drafts are private databases with their own history and base snapshots.
  // An unreadable draft defers cleanup until a later confirmed purge.
  for (const { id } of db
    .prepare('SELECT id FROM studio_website_proposals')
    .iterate()) {
    if (!files.size) return;
    let draft;
    try {
      if (!uuid.test(id)) throw Error('Invalid proposal');
      const folder = path.join(dataDir, 'website-proposals', 'draft-' + id);
      const file = path.join(folder, 'proposal.sqlite');
      if (lstatSync(folder).isSymbolicLink() || !lstatSync(file).isFile())
        throw Error('Missing proposal');
      draft = new DatabaseSync(file, { readOnly: true });
      excludeReferences(draft, files, true);
    } catch {
      files.clear();
      return;
    } finally {
      draft?.close();
    }
  }
}

function removeOwned(dataDir, folder, name, isDirectory = false) {
  const parent = path.resolve(dataDir, folder);
  const file = path.resolve(parent, name);
  if (path.dirname(file) !== parent) throw Error('Invalid storage path');
  try {
    if (lstatSync(parent).isSymbolicLink())
      throw Error('Unexpected storage link');
    const entry = lstatSync(file);
    if (entry.isSymbolicLink() || entry.isDirectory() !== isDirectory)
      throw Error('Unexpected file type');
    if (isDirectory)
      rmSync(file, { recursive: true, force: true, maxRetries: 2 });
    else unlinkSync(file);
    return true;
  } catch (e) {
    if (e.code === 'ENOENT') return true;
    console.warn(
      'Could not remove a retired Studio file:',
      e.code || e.message,
    );
    return false;
  }
}

// Validate the full selection under a write lock. A restore followed by a
// second trip to Trash invalidates even a confirmation with the same name.
export function purgeProjects(
  { db, dataDir, sites, mcp, igemPublisher, fail, estimates },
  user,
  targets,
) {
  if (!Array.isArray(targets) || !targets.length)
    throw fail(400, 'Select projects in Trash first.');
  const media = new Set(),
    releases = [],
    partials = [],
    drafts = [],
    selected = new Set();
  const find = db.prepare(
    'SELECT name,trash_token FROM projects WHERE id=? AND deleted=1',
  );
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const t of targets) {
      if (
        !t ||
        typeof t.id !== 'string' ||
        typeof t.name !== 'string' ||
        !t.trashToken ||
        selected.has(t.id)
      )
        throw fail(400, 'Confirm each project in Trash once.');
      const item = find.get(t.id);
      if (!item || item.name !== t.name || item.trash_token !== t.trashToken)
        throw fail(409, 'Trash changed. Refresh and review it again.');
      sites.check(t.id, user, 'owner');
      if (sites.building(t.id) || igemPublisher.busy(t.id))
        throw fail(409, 'Wait for publishing to finish.');
      selected.add(t.id);
    }
    for (const id of selected) {
      const links = db
        .prepare('SELECT id FROM mcp_links WHERE project_id=?')
        .all(id);
      for (const row of db
        .prepare('SELECT link,id FROM studio_website_proposals WHERE project=?')
        .all(id))
        drafts.push(row);
      mcp.checkPurge(links.map((l) => l.id));
      for (const { id: rid } of db
        .prepare('SELECT id FROM website_versions WHERE project=?')
        .all(id))
        if (uuid.test(rid)) releases.push(rid);
      for (const { url } of db
        .prepare('SELECT url FROM studio_media WHERE project_id=?')
        .all(id))
        if (url.startsWith('/api/media/') && filePattern.test(url.slice(11)))
          media.add(url.slice(11));
      for (const upload of db
        .prepare('SELECT id,ext,done FROM mcp_media_uploads WHERE project_id=?')
        .all(id)) {
        if (!uuid.test(upload.id)) continue;
        if (upload.done && /^[a-z0-9]+$/i.test(upload.ext))
          media.add(upload.id + '.' + upload.ext);
        else partials.push(upload.id + '.part');
      }
      db.prepare(
        'DELETE FROM studio_replies WHERE thread IN (SELECT id FROM studio_threads WHERE project=?)',
      ).run(id);
      if (id === 'main') db.exec('DELETE FROM blocks; DELETE FROM presence;');
      // Erasing a layout fires the normal history trigger, so erase history last.
      for (const table of byProjectId)
        db.prepare('DELETE FROM ' + table + ' WHERE project_id=?').run(id);
      for (const table of byProject)
        db.prepare('DELETE FROM ' + table + ' WHERE project=?').run(id);
      db.prepare('DELETE FROM projects WHERE id=? AND deleted=1').run(id);
    }
    // Recheck previously shared files when their last project disappears.
    // A failed unlink also remains eligible for a later retry.
    db.exec(
      'CREATE TABLE IF NOT EXISTS retired_uploads (file TEXT PRIMARY KEY)',
    );
    const retire = db.prepare(
      'INSERT OR IGNORE INTO retired_uploads VALUES (?)',
    );
    for (const name of media) retire.run(name);
    for (const { file } of db
      .prepare('SELECT file FROM retired_uploads')
      .iterate())
      if (filePattern.test(file)) media.add(file);
    keepReferenced(db, dataDir, media);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  for (const id of selected) estimates.delete(id);
  let pending = 0;
  for (const row of drafts) {
    mcp.releaseDraft(row.link);
    if (
      uuid.test(row.id) &&
      !removeOwned(dataDir, 'website-proposals', 'draft-' + row.id, true)
    )
      pending++;
  }
  for (const id of releases)
    if (!removeOwned(dataDir, 'website-releases', id, true)) pending++;
  for (const name of partials)
    if (!removeOwned(dataDir, 'mcp-uploads', name)) pending++;
  const done = db.prepare('DELETE FROM retired_uploads WHERE file=?');
  for (const file of media) {
    if (removeOwned(dataDir, 'media', file)) done.run(file);
    else pending++;
  }
  return { deleted: selected.size, cleanupPending: pending };
}
