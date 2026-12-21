import { randomUUID } from 'node:crypto';
import { transaction } from './document-store.mjs';

// A published pin is a projection of one saved annotation. Never publish the
// notebook, the captured draft excerpt/styles, or the user's unfinished text.
export function createDiscussions({ db, fail, live }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS studio_discussion_versions (
      project TEXT PRIMARY KEY, revision INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS studio_threads (
      id TEXT PRIMARY KEY, project TEXT NOT NULL, owner TEXT NOT NULL,
      note TEXT NOT NULL, author TEXT NOT NULL, created INTEGER NOT NULL,
      pin TEXT NOT NULL, UNIQUE(project,owner,note));
    CREATE TABLE IF NOT EXISTS studio_replies (
      id INTEGER PRIMARY KEY, thread TEXT NOT NULL, owner TEXT NOT NULL,
      author TEXT NOT NULL, created INTEGER NOT NULL, body TEXT NOT NULL,
      FOREIGN KEY(thread) REFERENCES studio_threads(id) ON DELETE CASCADE);
    CREATE INDEX IF NOT EXISTS studio_replies_thread ON studio_replies(thread,id);
  `);
  const advance = db.prepare(
    'INSERT INTO studio_discussion_versions(project,revision) VALUES(?,1) ON CONFLICT(project) DO UPDATE SET revision=revision+1',
  );
  const version = db.prepare(
    'SELECT revision FROM studio_discussion_versions WHERE project=?',
  );
  const revision = (project) => version.get(project)?.revision ?? 0;
  // Read only the published projection. The private notebooks and server
  // drafts are deliberately unavailable to a team connection.
  function snapshot(project) {
    return all.all(project).map(({ id, author, created, pin }) => ({
      ...JSON.parse(pin),
      id,
      author,
      created,
      replies: messages
        .all(id)
        .map(({ id, author, created, body }) => ({
          id,
          author,
          created,
          body,
        })),
    }));
  }
  const existing = db.prepare(
    'SELECT id,note,pin FROM studio_threads WHERE project=? AND owner=?',
  );
  const upsert =
    db.prepare(`INSERT INTO studio_threads (id,project,owner,note,author,created,pin) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(project,owner,note) DO UPDATE SET pin=excluded.pin,author=excluded.author`);
  const remove = db.prepare('DELETE FROM studio_threads WHERE id=?');
  const clear = db.prepare('DELETE FROM studio_replies WHERE thread=?');
  const all = db.prepare(`SELECT t.id,t.owner,t.author,t.created,t.pin,
    (SELECT count(*) FROM studio_replies r WHERE r.thread=t.id) AS count
    FROM studio_threads t WHERE t.project=? ORDER BY t.created,t.rowid`);
  const find = db.prepare(
    'SELECT id FROM studio_threads WHERE project=? AND id=?',
  );
  const messages = db.prepare(
    'SELECT id,owner,author,created,body FROM studio_replies WHERE thread=? ORDER BY id',
  );
  const append = db.prepare(
    'INSERT INTO studio_replies(thread,owner,author,created,body) VALUES(?,?,?,?,?)',
  );
  const erase = db.prepare(
    'DELETE FROM studio_replies WHERE thread=? AND id=? AND owner=?',
  );
  // Called inside the same transaction as the private notebook revision.
  function sync(project, user, notes) {
    const prior = new Map(
      existing.all(project, user.userId).map((t) => [t.note, t]),
    );
    let changed = false;
    for (const note of notes) {
      if (!note.team) continue;
      const {
        id,
        body,
        page,
        element,
        instance,
        block,
        label,
        tag,
        point,
        viewport,
        revision,
        done,
      } = note;
      const pin = JSON.stringify({
        id,
        body,
        page,
        element,
        instance,
        block,
        label,
        tag,
        point,
        viewport,
        revision,
        done,
        team: true,
        excerpt: '',
        section: '',
        style: '',
        box: [],
      });
      const previous = prior.get(id);
      prior.delete(id);
      if (pin === previous?.pin) continue;
      upsert.run(
        randomUUID(),
        project,
        user.userId,
        id,
        user.displayName,
        Date.now(),
        pin,
      );
      changed = true;
    }
    for (const { id } of prior.values()) {
      clear.run(id);
      remove.run(id);
      changed = true;
    }
    if (changed) advance.run(project);
    return changed;
  }
  function run(project, user, body) {
    const { action, thread } = body;
    const present = ({ owner, ...row }) => ({
      ...row,
      mine: owner === user.userId,
    });
    if (action === 'threads')
      return {
        revision: revision(project),
        threads: all.all(project).map(({ pin, ...row }) => ({
          ...present(row),
          note: JSON.parse(pin),
        })),
      };
    const result = transaction(db, () => {
      if (typeof thread !== 'string' || !find.get(project, thread))
        throw fail(404, 'This team annotation is no longer available.');
      if (action === 'reply') {
        const text = typeof body.body === 'string' && body.body.trim();
        if (!text || text.length > 3000)
          throw fail(400, 'Write a reply of up to 3,000 characters.');
        append.run(thread, user.userId, user.displayName, Date.now(), text);
      } else if (action === 'remove-reply') {
        if (
          !Number.isSafeInteger(body.id) ||
          !erase.run(thread, body.id, user.userId).changes
        )
          throw fail(403, 'You can only remove your own replies.');
      } else if (action !== 'replies')
        throw fail(400, 'Unknown discussion action.');
      if (action !== 'replies') advance.run(project);
      return { replies: messages.all(thread).map(present) };
    });
    if (action !== 'replies') live.discussion(project);
    return result;
  }
  return { sync, run, revision, snapshot };
}
