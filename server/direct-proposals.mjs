import { createHash, randomUUID } from 'node:crypto';
import {
  MergeReview,
  mergeDesign,
  mergeSnapshot,
  mergeText,
  sameSnapshot,
  nodeLocked,
  validHeader,
  validLoading,
  validMenu,
  defaultLoading,
  HEADER_FIELD,
  SITE_MENU,
  cssError,
} from './shared.mjs';
import { metadataTools } from './mcp-tools/metadata.mjs';
import { checkSectionCode } from './mcp-section-code.mjs';

const hash = (value) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
const labels = {
  layout: 'Page layout',
  design: 'Template design',
  text: 'Page text',
  metadata: 'Website details',
  loading: 'Loading animation',
  menu: 'Navigation',
};
const titles = {
  update_section: 'Section',
  update_text: 'Text',
  replace_section_text: 'Component code',
  upload_section_code: 'Component code',
  set_page_css: 'Page CSS',
  update_theme: 'Theme',
  update_template_artwork: 'Artwork',
  set_page_sidebar: 'Sidebar',
};

// An approval preview includes the independent changes in a mixed edit too.
// Do not omit code, or render any user-supplied content as markup.
function changes(before, after) {
  const rows = [];
  function visit(a, b, path) {
    if (sameSnapshot(a, b)) return;
    if (
      a &&
      b &&
      typeof a === 'object' &&
      typeof b === 'object' &&
      ((!Array.isArray(a) && !Array.isArray(b)) ||
        (Array.isArray(a) &&
          Array.isArray(b) &&
          a.length === b.length &&
          a.every((x, i) => x?.id === b[i]?.id)))
    ) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const part = Array.isArray(a)
          ? a[key]?.name || a[key]?.title || 'Item ' + (Number(key) + 1)
          : key;
        visit(a[key], b[key], [...path, String(part).slice(0, 70)]);
      }
      return;
    }
    const show = (x) =>
      x === undefined
        ? 'Removed'
        : typeof x === 'string'
          ? x
          : JSON.stringify(x, null, 2);
    rows.push({
      field: path.join(' / ') || 'Text',
      before: show(a),
      after: show(b),
    });
  }
  visit(before, after, []);
  return rows;
}

// Only trusted, already-authorized merge paths produce these snapshots.
// Never store raw commands, credentials, a review ticket, or source-file edits.
export function directProposals({
  db,
  fail,
  projectContext,
  readLayout,
  pageList,
  commitLayout,
  checkLayout,
  designService,
  live,
  briefs,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS studio_direct_proposals(
   id TEXT PRIMARY KEY, project TEXT NOT NULL, owner TEXT NOT NULL, link TEXT NOT NULL,
   name TEXT NOT NULL, title TEXT NOT NULL, page TEXT, created INTEGER NOT NULL,
   dedup TEXT NOT NULL, data TEXT NOT NULL, approval TEXT,
   UNIQUE(project,owner,link,dedup))`);
  const query = db.prepare(
    'SELECT * FROM studio_direct_proposals WHERE project=? AND owner=? AND id=?',
  );
  const listing = db.prepare(
    'SELECT id,name,title,page,created FROM studio_direct_proposals WHERE project=? AND owner=? ORDER BY created DESC',
  );
  const remove = db.prepare(
    'DELETE FROM studio_direct_proposals WHERE id=? AND project=? AND owner=?',
  );
  const get = (p, key) => p.select.get(key)?.value ?? p.defaults()[key] ?? '';
  function inspect(p, edit, choices, author) {
    const { kind, page, base, desired } = edit;
    if (page && !pageList(p).some((x) => x.slug === page))
      throw fail(409, 'This page is no longer available.');
    const review = new MergeReview(choices);
    const errors = [];
    const metadata = () =>
      metadataTools({ project: p, db, link: {}, fail, author, live });
    let current, merged, save;
    const commitField = (key, value) => {
      const row = p.select.get(key);
      const result = row
        ? p.update.run(value, author, key, row.version)
        : p.insert.run(key, value, author);
      if (!result.changes) throw fail(409, 'The site changed. Review again.');
      live.changed(p.id, [key], '');
    };
    if (kind === 'layout') {
      const state = readLayout(p, page);
      current = state.layout;
      merged = mergeSnapshot(
        base,
        current,
        desired,
        errors,
        'layout:' + page,
        false,
        undefined,
        review,
      );
      for (const n of current.nodes) {
        if (!nodeLocked(current, n.id)) continue;
        const original = base.nodes.find((x) => x.id === n.id);
        if (
          (original &&
            !sameSnapshot(
              original,
              desired.nodes.find((x) => x.id === n.id),
            )) ||
          !sameSnapshot(
            n,
            merged.nodes.find((x) => x.id === n.id),
          )
        )
          throw fail(423, 'A target is locked. Unlock it before reviewing.');
      }
      checkLayout(p, merged);
      if (
        cssError(merged.customCss || '') ||
        JSON.stringify({ ...merged, customCss: '' }).length > 1024 * 1024
      )
        throw fail(400, 'Check the combined page size and CSS.');
      if (edit.code) {
        const n = merged.nodes.find((n) => n.id === edit.code.id);
        if (n?.kind !== 'html') throw fail(409, 'The component was removed.');
        checkSectionCode(n[edit.code.field] ?? '', fail);
      }
      save = () => {
        const ids = commitLayout(p, {
          id: state.id,
          version: state.version,
          author,
          layout: merged,
        });
        if (!ids) throw fail(409, 'The page changed. Review again.');
        live.changed(p.id, ids, '');
      };
    } else if (kind === 'design') {
      const state = designService.state(p);
      current = state.design;
      if (edit.target) {
        const { layout } = readLayout(p, page);
        const n = layout.nodes.find(
          (n) => n.id === edit.target || edit.target.startsWith(n.id + ':'),
        );
        if (n && nodeLocked(layout, n.id))
          throw fail(423, 'This object is locked.');
      }
      merged = mergeDesign(
        base,
        current,
        desired,
        errors,
        () =>
          Object.fromEntries(
            Object.entries(p.snapshot()).map(([k, value]) => [k, { value }]),
          ),
        false,
        review,
      );
      designService.validate(p, merged, current);
      save = (link) => {
        briefs?.beforeDesignChange(p, link, true);
        const actor = 'studio-direct:' + author;
        const { token } = designService.run(p, actor, author, {
          action: 'preview',
          version: state.version,
          design: merged,
        });
        designService.run(p, actor, author, {
          action: 'apply',
          version: state.version,
          token,
        });
      };
    } else if (kind === 'text') {
      if (!Object.hasOwn(p.defaults(), edit.field))
        throw fail(409, 'This field no longer exists.');
      if (edit.layer && nodeLocked(readLayout(p, page).layout, edit.layer))
        throw fail(423, 'This object is locked.');
      current = get(p, edit.field);
      const result = mergeText(
        base,
        current,
        desired,
        false,
        review,
        edit.field,
      );
      merged = result.text;
      if (merged.length > 2000)
        throw fail(400, 'Text must be at most 2000 characters.');
      if (result.conflicts.length) errors.push(edit.field);
      save = () => commitField(edit.field, merged);
    } else if (kind === 'metadata') {
      const state = metadata().get_site_metadata.run({});
      current = Object.fromEntries(Object.keys(base).map((k) => [k, state[k]]));
      merged = mergeSnapshot(
        base,
        current,
        desired,
        errors,
        'Metadata',
        false,
        undefined,
        review,
      );
      for (const [key, value] of Object.entries(merged)) {
        if (
          value.length > (key === 'description' ? 500 : 200) ||
          (key === 'brand' && !value.trim()) ||
          /[\x00-\x1f\x7f]/.test(value)
        )
          throw fail(400, 'Check the website text and its length.');
        merged[key] = value.trim();
      }
      save = () =>
        metadata().update_site_metadata.run({
          ...merged,
          ifVersion: state.version,
        });
    } else if (kind === 'loading') {
      const header = JSON.parse(get(p, HEADER_FIELD) || '{}');
      current = { ...defaultLoading, ...header.loading };
      merged = mergeSnapshot(
        base,
        current,
        desired,
        errors,
        'Loading',
        false,
        undefined,
        review,
      );
      const next = { ...header, loading: merged };
      if (!validLoading(merged) || !validHeader(next))
        throw fail(400, 'Invalid animation settings.');
      save = () => commitField(HEADER_FIELD, JSON.stringify(next));
    } else if (kind === 'menu') {
      current = p.menuAt(p.select.get(SITE_MENU)?.version ?? 0);
      merged = mergeSnapshot(
        base,
        current,
        desired,
        errors,
        'Navigation',
        false,
        undefined,
        review,
      );
      const pages = new Set(pageList(p).map((x) => x.slug));
      if (
        !validMenu(merged) ||
        merged.groups.some((g) => g.pages.some((s) => !pages.has(s)))
      )
        throw fail(400, 'Check the navigation destinations.');
      save = () => commitField(SITE_MENU, JSON.stringify(merged));
    } else throw fail(400, 'Unknown edit.');
    if (
      choices !== undefined &&
      (errors.length ||
        (review.items.length ? !review.complete : Object.keys(choices).length))
    )
      throw fail(409, 'Resolve every conflict in the latest comparison.');
    return { current, merged, save, items: review.items };
  }

  function capture(link, tool, args, error) {
    const edit = error?.directEdit;
    if (
      !edit ||
      error.status !== 409 ||
      !link.created_by_id ||
      !['standard', 'developer'].includes(link.mode) ||
      args?.previewOnly ||
      [
        'edit_website_draft',
        'preview_changes',
        'apply_template_changes',
      ].includes(tool)
    )
      return;
    if (
      link.page &&
      (edit.page !== link.page ||
        !['layout', 'text', 'design'].includes(edit.kind) ||
        (edit.kind === 'design' && !edit.target))
    )
      return;
    const project = link.project_id,
      owner = link.created_by_id;
    const p = projectContext(project);
    const dedup = hash(edit);
    const duplicate = db
      .prepare(
        'SELECT id FROM studio_direct_proposals WHERE project=? AND owner=? AND link=? AND dedup=?',
      )
      .get(project, owner, link.id, dedup);
    let id = duplicate?.id;
    if (!id) {
      let result;
      try {
        result = inspect(p, edit);
      } catch {
        return;
      }
      if (!result.items.length) return;
      const data = JSON.stringify(edit);
      const usage = db
        .prepare(
          'SELECT COUNT(*) AS n,coalesce(sum(length(data)),0) AS size FROM studio_direct_proposals WHERE project=? AND owner=?',
        )
        .get(project, owner);
      if (usage.n >= 100 || usage.size + data.length > 64 * 1024 * 1024) {
        error.message +=
          ' Proposal storage is full. Review or discard earlier proposals in Studio.';
        return;
      }
      id = randomUUID();
      db.prepare(
        'INSERT INTO studio_direct_proposals(id,project,owner,link,name,title,page,created,dedup,data) VALUES(?,?,?,?,?,?,?,?,?,?)',
      ).run(
        id,
        project,
        owner,
        link.id,
        link.name,
        titles[tool] ?? labels[edit.kind],
        edit.page ?? null,
        Date.now(),
        dedup,
        data,
      );
    }
    const message =
      error.message.split('. Read ')[0] +
      '. Saved as a private proposal. The site is unchanged. The connection owner can review it in Studio under AI proposals. Do not retry.';
    return {
      error: message,
      proposalId: id,
      status: 'pending_review',
      applied: false,
    };
  }

  function handle(project, user, body) {
    const row = query.get(project, user.userId, body.id);
    if (!row) throw fail(404, 'Proposal unavailable.');
    if (body.action === 'discard-direct') {
      remove.run(row.id, project, user.userId);
      return { ok: true };
    }
    const p = projectContext(project);
    const review = body.action === 'review-direct';
    const edit = JSON.parse(row.data);
    const revision = hash([
      row.id,
      p.rows
        .all()
        .map((x) => [x.id, x.version, x.value])
        .sort((a, b) => a[0].localeCompare(b[0])),
    ]);
    if (!review && body.revision !== revision)
      throw fail(
        409,
        'The site changed. Reopen this proposal before continuing.',
      );
    const choices = review ? undefined : body.choices;
    if (
      !review &&
      (!choices || typeof choices !== 'object' || Array.isArray(choices))
    )
      throw fail(400, 'Supply the reviewed choices.');
    const result = inspect(p, edit, choices, user.displayName);
    if (review) return { revision, overlaps: result.items };
    const decision = (token) => hash([token, revision, choices, result.merged]);
    if (body.action === 'resolve-direct') {
      const token = randomUUID();
      db.prepare(
        'UPDATE studio_direct_proposals SET approval=? WHERE id=?',
      ).run(decision(token), row.id);
      return { token, changes: changes(result.current, result.merged) };
    }
    if (
      body.action !== 'approve-direct' ||
      !row.approval ||
      decision(body.token) !== row.approval
    )
      throw fail(409, 'Review the merged changes before applying them.');
    if (!sameSnapshot(result.current, result.merged)) result.save(row.link);
    remove.run(row.id, project, user.userId);
    return { ok: true };
  }
  return {
    capture,
    handle,
    list: (project, user) => listing.all(project, user.userId),
  };
}
