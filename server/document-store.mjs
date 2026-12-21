import { isDeepStrictEqual } from 'node:util';
import {
  mergeSnapshot,
  sameSnapshot,
  applyChrome,
  extractChrome,
  sameChrome,
  linkAllowed,
  validateLayout,
  validateDesign,
  nodeLocked,
  parseSavedLayout as parseLayout,
  cssError,
} from './shared.mjs';

// Keep transactions synchronous. The HTTP and MCP adapters notify peers only
// after this returns, so observers never see half of a multi-page change.
export function transaction(db, operation) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = operation();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction !== false) db.exec('ROLLBACK');
    throw error;
  }
}

export { parseLayout };

// The same rebase runs for JSON saves and MCP operations. Check the resulting
// graph against current locks even if the original edit passed its lock check.
export function mergePage(base, live, proposed, fail, review, field='') {
  const conflicts = [];
  const next = mergeSnapshot(base, live, proposed, conflicts, field,false,undefined,review);
  if (conflicts.length)
    throw Object.assign(fail(
      409,
      'Conflict. These page properties changed: ' +
        conflicts.slice(0, 8).join(', ') +
        '. Read the current page before retrying.',
    ), {pageOverlap:true});
  const after = new Map(next.nodes.map((n) => [n.id, n]));
  for (const node of live.nodes) {
    if (!nodeLocked(live, node.id)) continue;
    const original = base.nodes.find((n) => n.id === node.id);
    if (original && nodeLocked(base, node.id)) continue;
    if (!sameSnapshot(node, after.get(node.id)))
      throw fail(423, 'The section is now locked in Studio.');
  }
  if (JSON.stringify({ ...next, customCss: '' }).length > 1024 * 1024)
    throw fail(413, 'The combined page is too large to save.');
  if (!validateLayout(next) || cssError(next.customCss || ''))
    throw fail(
      409,
      'The page structure changed. Refresh before saving these edits together.',
    );
  return next;
}

// Header and footer are shared by every page of a template project: after a
// page saves a different header/footer, copy it to every other page.
function syncChrome(project, fromId, before, after, author, force = false) {
  if (!project.templateId || !after) return [];
  const chrome = extractChrome(after);
  if (!force && !chrome.nodes.length) return [];
  if (!force && before && sameChrome(extractChrome(before), chrome)) return [];
  const ids = [];
  const defaults = project.defaults();
  for (const id of Object.keys(defaults)) {
    if (!id.startsWith('layout:') || id === fromId) continue;
    const row = project.select.get(id);
    const layout = parseLayout(row?.value ?? defaults[id]);
    if (!layout) continue;
    const next = applyChrome(layout, chrome);
    const value = JSON.stringify(next);
    if (
      value === JSON.stringify(layout) ||
      !validateLayout(next) ||
      cssError(next.customCss || '')
    )
      continue;
    const result = row
      ? project.update.run(value, author, id, row.version)
      : project.insert.run(id, value, author);
    if (result.changes) ids.push(id);
  }
  return ids;
}
// New or restored pages start with the project's current header/footer.
export function withSharedChrome(project, value) {
  const home = parseLayout(project.select.get('layout:home')?.value || '');
  const layout = parseLayout(value);
  if (!project.templateId || !home || !layout) return value;
  const chrome = extractChrome(home);
  return chrome.nodes.length
    ? JSON.stringify(applyChrome(layout, chrome))
    : value;
}

// Transport-specific request checks stay at the boundary. All three writers
// use this same version check and transaction for layouts and shared regions.
export function createDocumentStore({ db, fail }) {
  // Keep a bounded cache for layout undo without bloating the active design.
  db.exec(
    'CREATE TABLE IF NOT EXISTS detached_rules (project TEXT, page TEXT, target TEXT, payload TEXT, saved INTEGER, PRIMARY KEY(project,page,target))',
  );
  function syncRules(p, page, before, layout, author, ids) {
    if (!before || !p.templateId) return;
    const oldIds = new Set(before.nodes.map((n) => n.id)),
      nextIds = new Set(layout.nodes.map((n) => n.id));
    const removed = new Set([...oldIds].filter((id) => !nextIds.has(id)));
    const added = new Set([...nextIds].filter((id) => !oldIds.has(id)));
    if (!removed.size && !added.size) return;
    const row = p.select.get('site:design');
    if (!row?.value) return;
    const design = JSON.parse(row.value);
    const belongs = (id, set) =>
      typeof id === 'string' && set.has(id.split(':')[0]);
    const keep = [];
    for (const rule of design.rules) {
      if (rule.scope !== page || !belongs(rule.target, removed)) {
        keep.push(rule);
        continue;
      }
      db.prepare('INSERT OR REPLACE INTO detached_rules VALUES(?,?,?,?,?)').run(
        p.id,
        page,
        rule.target,
        JSON.stringify(rule),
        Date.now(),
      );
    }
    design.rules = keep;
    for (const key of ['mounts', 'stacking']) {
      if (!design[key]) continue;
      design[key] = design[key].filter((entry) => {
        if (
          entry.page !== page ||
          !(belongs(entry.source, removed) || belongs(entry.parent, removed))
        )
          return true;
        db.prepare(
          'INSERT OR REPLACE INTO detached_rules VALUES(?,?,?,?,?)',
        ).run(
          p.id,
          page,
          '@' + key + '/' + entry.source,
          JSON.stringify({ key, entry }),
          Date.now(),
        );
        return false;
      });
    }
    if (added.size)
      for (const r of db
        .prepare(
          'SELECT target,payload FROM detached_rules WHERE project=? AND page=?',
        )
        .all(p.id, page)) {
        if (r.target.startsWith('@')) {
          const { key, entry } = JSON.parse(r.payload);
          if (!belongs(entry.source, added) && !belongs(entry.parent, added))
            continue;
          const list = (design[key] ??= []);
          if (!list.some((x) => x.page === page && x.source === entry.source))
            list.push(entry);
        } else {
          if (!belongs(r.target, added)) continue;
          if (
            !keep.some(
              (rule) => rule.scope === page && rule.target === r.target,
            )
          )
            keep.push(JSON.parse(r.payload));
        }
        db.prepare(
          'DELETE FROM detached_rules WHERE project=? AND page=? AND target=?',
        ).run(p.id, page, r.target);
      }
    db.prepare(
      'DELETE FROM detached_rules WHERE project=? AND page=? AND rowid NOT IN (SELECT rowid FROM detached_rules WHERE project=? AND page=? ORDER BY saved DESC,rowid DESC LIMIT 512)',
    ).run(p.id, page, p.id, page);
    const value = JSON.stringify(design);
    if (value === row.value) return;
    validateDesign(design);
    p.rememberDesign?.(row);
    p.update.run(value, author, 'site:design', row.version);
    ids.push('site:design');
  }
  const brokenLink = (href, destinations) =>
    Boolean(href) && !linkAllowed(href, destinations);
  function checkLayout(project, layout) {
    if (!validateLayout(layout)) throw fail(400, 'Invalid layout');
    const destinations = project.destinations();
    if (
      layout.nodes.some(
        (n) =>
          brokenLink(n.linkTo, destinations) ||
          brokenLink(n.objectLink, destinations) ||
          Object.values(n.links || {}).some((href) =>
            brokenLink(href, destinations),
          ),
      )
    )
      throw fail(400, 'A linked page does not exist.');
  }

  function commitLayout(
    project,
    { id, version, author, layout, serialized, proposal, allowMerge = false },
  ) {
    checkLayout(project, layout);
    return transaction(db, () => {
      const previous = project.select.get(id);
      const before = previous ? parseLayout(previous.value) : null;
      if ((previous?.version ?? 0) !== version) {
        if (!allowMerge || proposal || !before) return null;
        const base = parseLayout(project.layoutRevision(id, version));
        if (!base) return null;
        layout = mergePage(base, before, layout, fail);
        if (sameSnapshot(layout, before)) return [];
        checkLayout(project, layout);
        serialized = JSON.stringify(layout);
        version = previous.version;
      }
      if (proposal) {
        for (const [fieldId, field] of Object.entries(
          proposal.expectedFields,
        )) {
          if ((project.select.get(fieldId)?.version || 0) !== field.version)
            throw fail(
              409,
              'Page text changed. Generate a new proposal before applying.',
            );
        }
        const saved = previous ? before : parseLayout(proposal.fallback);
        if (!saved)
          throw fail(409, 'The original page layout could not be read.');
        for (const locked of saved.nodes.filter((n) =>
          nodeLocked(saved, n.id),
        )) {
          if (
            !isDeepStrictEqual(
              locked,
              layout.nodes.find((n) => n.id === locked.id),
            )
          )
            throw fail(409, 'A locked layer changed. Generate a new proposal.');
        }
      }
      const value = serialized ?? JSON.stringify(layout);
      const result = previous
        ? project.update.run(value, author, id, version)
        : project.insert.run(id, value, author);
      if (!result.changes) return null;
      const ids = [id];
      syncRules(project, id.slice(7), before, layout, author, ids);
      for (const field of proposal?.fields ?? []) {
        const old = project.select.get(field.id);
        const change = old
          ? project.update.run(field.value, author, field.id, old.version)
          : project.insert.run(field.id, field.value, author);
        if (!change.changes)
          throw fail(
            409,
            'Page text changed. Generate a new proposal before applying.',
          );
        ids.push(field.id);
      }
      const baseline =
        before ?? (proposal ? parseLayout(proposal.fallback) : null);
      ids.push(...syncChrome(project, id, baseline, layout, author));
      return ids;
    });
  }

  function shareChrome(project, page, author) {
    return transaction(db, () => {
      const id = 'layout:' + page;
      const layout = parseLayout(project.select.get(id)?.value);
      if (!layout) throw fail(404, 'Save this page first, then try again.');
      return syncChrome(project, id, null, layout, author, true);
    });
  }
  return { commitLayout, shareChrome, checkLayout };
}
