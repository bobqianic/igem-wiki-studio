import { draftKinds, validDraft } from './shared.mjs';
import { transaction } from './document-store.mjs';

// Private recovery records never enter project snapshots, previews, exports or MCP.
// Keep a revision even for a cleared slot so an older device cannot revive it.
export function createDrafts({ db, fail }) {
  db.exec(`CREATE TABLE IF NOT EXISTS studio_drafts (
    project TEXT NOT NULL, owner TEXT NOT NULL, template TEXT NOT NULL,
    kind TEXT NOT NULL, version INTEGER NOT NULL, mutation TEXT NOT NULL,
    value TEXT, updated INTEGER NOT NULL,
    PRIMARY KEY (project, owner, template, kind))`);
  const list =
    db.prepare(`SELECT kind,version,mutation,value,updated FROM studio_drafts
    WHERE project=? AND owner=? AND template=?`);
  const get = db.prepare(`SELECT version,mutation,value FROM studio_drafts
    WHERE project=? AND owner=? AND template=? AND kind=?`);
  const put = db.prepare(`INSERT OR REPLACE INTO studio_drafts
    (project,owner,template,kind,version,mutation,value,updated) VALUES(?,?,?,?,?,?,?,?)`);
  function read(p, user) {
    const rows = list.all(p.id, user.userId, p.templateId);
    return {
      template: p.templateId,
      account: user.userId,
      drafts: Object.fromEntries(
        rows.map(({ kind, value, ...meta }) => [
          kind,
          { ...meta, value: value === null ? null : JSON.parse(value) },
        ]),
      ),
    };
  }
  function write(p, user, body) {
    const { kind, version, mutation, value, template, account } = body || {};
    // The client echoes the expected identity to detect a sign-in change.
    // Only the authenticated server identity is ever used as the owner.
    if (account !== user.userId || template !== p.templateId)
      throw fail(409, 'Account or template changed. Reopen this project.');
    if (
      !draftKinds.includes(kind) ||
      !Number.isSafeInteger(version) ||
      version < 0 ||
      typeof mutation !== 'string' ||
      !/^[a-zA-Z0-9_-]{16,80}$/.test(mutation)
    )
      throw fail(400, 'Invalid draft version or type.');
    try {
      if (value !== null && !validDraft(kind, value)) throw Error();
    } catch {
      throw fail(400, 'Invalid draft. Check your settings.');
    }
    const raw = value === null ? null : JSON.stringify(value);
    const key = [p.id, user.userId, p.templateId, kind];
    return transaction(db, () => {
      const row = get.get(...key);
      if (row?.mutation === mutation && row.value === raw)
        return { version: row.version, mutation };
      if ((row?.version ?? 0) !== version || row?.mutation === mutation)
        throw fail(409, 'A newer draft is saved on another device.');
      put.run(...key, version + 1, mutation, raw, Date.now());
      return { version: version + 1, mutation };
    });
  }
  return { read, write };
}
