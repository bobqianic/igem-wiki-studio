import { isTextField, mergeSnapshot } from './snapshot-merge.mjs';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID, createHash } from 'node:crypto';
import {
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  existsSync,
} from 'node:fs';
import path from 'node:path';
import { createProjects } from './projects.mjs';
import { createDocumentStore, transaction } from './document-store.mjs';
import { createProjectPages } from './project-pages.mjs';
import { createTemplateDesign } from './template-design.mjs';
import { createMcpMedia } from './mcp-media.mjs';
import {
  templates,
  mediaTypes,
  emptyDesign,
  validHeader,
  mergeDesign,
  MergeReview,
  mergeText,
  locations,
} from './shared.mjs';

const stamp = (p) =>
  createHash('sha256')
    .update(
      JSON.stringify(
        p.rows
          .all()
          .map((r) => [r.id, r.version, r.value])
          .sort((a, b) => a[0].localeCompare(b[0])),
      ),
    )
    .digest('hex');
const mediaPattern = /\/api\/media\/([a-f0-9-]{36}\.[a-z0-9]+)/g;
const filesOf = (values) =>
  new Set(
    Object.values(values).flatMap((v) =>
      [...v.matchAll(mediaPattern)].map((m) => m[1]),
    ),
  );
const pages = (p) =>
  [...p.destinations()].map((path) => path.slice(1) || 'home');
const strings = { type: 'string', minLength: 1, maxLength: 80 };
const reads = new Set([
  'list_removed_pages',
  'list_pages',
  'search_project',
  'get_page',
  'get_editability_report',
  'get_page_styles',
  'get_project_template',
  'get_site_overview',
  'get_site_metadata',
  'get_loading_animation',
  'get_media_upload',
  'get_section_code',
  'get_preview_url',
  'get_template_structure',
  'get_template_artwork',
  'list_fonts',
  'list_media',
  'search_google_fonts',
  'copy_objects',
  'get_canvas_selection',
]);
const primary = new Set(['get_edit_brief', 'review_team_brief']);
const excluded = new Set([
  'get_section_code_upload_url',
  'get_media_upload_url',
  'apply_template_changes',
  'rollback_changes',
]);
function tool(description, properties, required, run, readOnlyHint = false) {
  return {
    description,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties,
      required,
    },
    annotations: { readOnlyHint, destructiveHint: false, openWorldHint: false },
    run,
  };
}

// Work in a private database per link. The same document, page, design and
// upload services validate edits here and in the normal signed-in editor.
export function websiteDrafts({
  fonts,
  db,
  projects,
  projectContext,
  designService,
  briefs,
  live,
  fail,
  dataDir,
  environment,
}) {
  const active = new Map(),
    tickets = new Map();
  const root = path.join(dataDir, 'website-proposals');
  mkdirSync(root, { recursive: true, mode: 0o700 });
  // This index belongs to the live database, so approval and removal of the
  // proposal commit together. The draft document and media are never public.
  db.exec(`CREATE TABLE IF NOT EXISTS studio_website_proposals (
    link TEXT PRIMARY KEY, project TEXT NOT NULL, id TEXT UNIQUE NOT NULL,
    metadata TEXT NOT NULL, revision INTEGER NOT NULL, updated INTEGER NOT NULL)`);
  const saved = db.prepare(
    'SELECT * FROM studio_website_proposals WHERE link=?',
  );
  const erase = db.prepare(
    'DELETE FROM studio_website_proposals WHERE link=? AND id=?',
  );
  const locate = (id) => path.join(root, 'draft-' + id);
  const folders = new Set(
    db
      .prepare('SELECT id FROM studio_website_proposals')
      .all()
      .map((r) => 'draft-' + r.id),
  );
  // Only remove abandoned staging directories after approval or an interrupted create.
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (
      entry.isDirectory() &&
      /^draft-[a-f0-9-]{36}$/.test(entry.name) &&
      !folders.has(entry.name)
    )
      rmSync(path.join(root, entry.name), {
        recursive: true,
        force: true,
        maxRetries: 2,
      });
  }
  function release(d) {
    if (d.busy || d.closed) return;
    d.closed = true;
    d.db.close();
    if (d.removed) {
      try {
        rmSync(d.folder, { recursive: true, force: true, maxRetries: 2 });
      } catch {
        /* Retry orphan cleanup on restart. Approval already committed. */
      }
    }
  }
  function drop(id) {
    const d = get(id);
    if (!d) return;
    erase.run(id, d.id);
    active.delete(id);
    d.removed = true;
    release(d);
  }
  function expire() {
    const now = Date.now();
    for (const [id, item] of tickets)
      if (item.expires <= now) tickets.delete(id);
    // Close idle handles without deleting the work. A fresh review is required
    // after a restart, even if the browser still holds an old approval token.
    for (const [id, d] of active)
      if (!d.busy && now - d.accessed > 30 * 60 * 1000) {
        active.delete(id);
        release(d);
      }
  }
  const timer = setInterval(expire, 60000);
  timer.unref();
  function get(id) {
    let d = active.get(id);
    if (!d) {
      const row = saved.get(id);
      if (!row) return;
      const folder = locate(row.id);
      const file = path.join(folder, 'proposal.sqlite');
      if (!existsSync(file))
        throw fail(
          503,
          'Proposal storage is missing. Restore the website-proposals folder from backup.',
        );
      const storage = new DatabaseSync(file);
      try {
        const metadata = JSON.parse(row.metadata);
        d = attach(storage, createProjects(storage, { seedLibrary: false }), folder, {
          ...metadata,
          briefStamp: metadata.briefStamp ?? undefined,
          link: { id, project_id: row.project },
          id: row.id,
          revision: row.revision,
          updatedAt: row.updated,
        });
        active.set(id, d);
      } catch (error) {
        storage.close();
        throw error;
      }
    }
    d.accessed = Date.now();
    return d;
  }
  function attach(storage, local, folder, meta) {
    const noop = { changed() {}, agent() {} };
    const ctx = { db: storage, projects: local, live: noop, fail };
    const pp = createProjectPages({
        ...ctx,
        remember: (p, row) => service.remember(p, row),
      }),
      project = pp.projectContext(meta.localId);
    const service = createTemplateDesign(ctx);
    const uploads = createMcpMedia({
      ...ctx,
      dataDir: folder,
      environment,
      persistent: true,
    });
    const files = new Map();
    const rows = storage.prepare('SELECT * FROM mcp_media_uploads').all();
    for (const row of rows) {
      const key = row.id + '.' + row.ext;
      const file = path.join(folder, 'media', key);
      // Recover a crash between file promotion and committing the live site.
      if (
        row.done &&
        !existsSync(file) &&
        existsSync(path.join(dataDir, 'media', key))
      )
        renameSync(path.join(dataDir, 'media', key), file);
      if (!row.done && existsSync(file)) {
        storage
          .prepare(
            'UPDATE mcp_media_uploads SET done=1,received=size WHERE id=?',
          )
          .run(row.id);
        row.done = 1;
      }
      if (row.done) files.set(key, { name: row.name, size: row.size });
    }
    const designAdapter = {
      pending: () => null,
      run(p, owner, author, request) {
        const result = service.run(p, owner, author, request);
        if (request.action !== 'preview') return result;
        const applied = service.run(p, owner, author, {
          action: 'apply',
          token: result.token,
          version: result.version,
        });
        return { ...result, version: applied.version };
      },
    };
    return {
      ...ctx,
      ...pp,
      ...createDocumentStore(ctx),
      ...meta,
      project,
      service,
      designService: designAdapter,
      mediaUploads: uploads,
      folder,
      files,
      busy: false,
      accessed: Date.now(),
    };
  }
  const nameOf = (value) => {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 80)
      throw fail(400, 'Choose a name of up to 80 characters.');
    return value.trim();
  };
  function stale(p, d) {
    return d.kind === 'edit' && stamp(p) !== d.base;
  }
  function assertFresh(d, approval = false, allowStale = false) {
    if (!d || get(d.link.id) !== d)
      throw fail(
        409,
        'The proposal is no longer available. Check get_website_draft.',
      );
    const p = projectContext(d.link.project_id);
    if (!projects.has(p.id) || (!allowStale && stale(p, d)))
      throw fail(
        409,
        'The source project changed. Review in Studio to merge changes or save a separate copy.',
      );
    if (approval && briefs.beforeWebsiteChange(p, d.link.id) !== d.briefStamp)
      throw fail(
        409,
        'Feedback changed. Ask the agent to read get_edit_brief, check the new requirements and update this proposal.',
      );
    return p;
  }
  function info(d) {
    return {
      id: d.id,
      revision: d.revision,
      kind: d.kind,
      name: d.name,
      templateName: d.templateName,
      updatedAt: d.updatedAt,
      pages: pages(d.project),
      uploads: d.files.size,
      version: d.service.state(d.project).version,
    };
  }
  function open(link, kind, args) {
    if (get(link.id))
      throw fail(
        409,
        'This link already has a website draft. Read get_website_draft, or ask its owner to review or discard it.',
      );
    if (
      db
        .prepare(
          'SELECT count(*) AS count FROM studio_website_proposals WHERE project=?',
        )
        .get(link.project_id).count >= 32
    )
      throw fail(
        429,
        'Too many website drafts. Finish an existing review first.',
      );
    const original = projectContext(link.project_id);
    const briefStamp = briefs.beforeWebsiteChange(original, link.id);
    const source =
      kind === 'edit'
        ? 'current'
        : (args.from ?? (kind === 'template' ? 'current' : 'blank'));
    const available = projects.proposalSources(link.workspace_tools);
    if (!available.includes(source) &&
        (source === 'luca' || typeof source !== 'string' || !Object.hasOwn(templates, source)))
      throw fail(400, 'Choose current, blank or an available template ID.');
    const librarySource = source === 'current' || source === 'blank' ? undefined : projects.saved(source);
    const previous = designService.pending(original, link.id);
    if (previous && source !== 'current')
      throw fail(
        409,
        'Review your existing design proposal first or use a separate link.',
      );
    const name =
      kind === 'edit'
        ? projects.list().projects.find((p) => p.id === original.id).name
        : nameOf(args.name);
    const templateName =
      kind === 'template'
        ? name
        : args.templateName !== undefined
          ? nameOf(args.templateName)
          : undefined;
    const draftId = randomUUID();
    const folder = locate(draftId);
    mkdirSync(folder, { mode: 0o700 });
    const storage = new DatabaseSync(path.join(folder, 'proposal.sqlite'));
    try {
      storage.exec(
        'CREATE TABLE blocks(id TEXT PRIMARY KEY,value TEXT NOT NULL,version INTEGER NOT NULL,author TEXT NOT NULL);',
      );
      const local = createProjects(storage, { seedLibrary: false });
      const template = source === 'current' ? original.templateId : librarySource?.templateId ?? source;
      if (kind === 'edit') {
        storage.exec(
          'CREATE TABLE draft_base (id TEXT PRIMARY KEY,value TEXT NOT NULL)',
        );
        const baseline = storage.prepare('INSERT INTO draft_base VALUES (?,?)');
        for (const row of original.rows.all()) baseline.run(row.id, row.value);
      }
      const id = local.create(name, template, librarySource?.values);
      if (source === 'current') {
        storage
          .prepare('DELETE FROM project_blocks WHERE project_id=?')
          .run(id);
        const insert = storage.prepare(
          'INSERT INTO project_blocks VALUES(?,?,?,?,?)',
        );
        for (const row of original.rows.all())
          insert.run(
            id,
            row.id,
            kind !== 'edit' && row.id === 'ai:brief' ? '' : row.value,
            row.version,
            row.author,
          );
      }
      mkdirSync(path.join(folder, 'media'), { mode: 0o700 });
      const metadata = {
        localId: id,
        fromFull: link.fromFull === true,
        kind,
        name,
        templateName,
        base: stamp(original),
        briefStamp,
      };
      const d = attach(storage, local, folder, {
        ...metadata,
        link: { id: link.id, project_id: link.project_id },
        id: draftId,
        revision: 1,
        updatedAt: Date.now(),
      });
      const project = d.project;
      if (previous) {
        const next = designService.find(
          original,
          'mcp:' + link.id,
          previous.token,
        );
        if (next.conflicts?.length)
          throw fail(
            409,
            'Compare the conflicting design proposal in Studio first.',
          );
        const row = project.select.get('site:design');
        if (row)
          project.update.run(
            JSON.stringify(next.design),
            'AI',
            'site:design',
            row.version,
          );
        else
          project.insert.run('site:design', JSON.stringify(next.design), 'AI');
      }
      const details = info(d);
      transaction(db, () => {
        db.prepare(
          'INSERT INTO studio_website_proposals VALUES (?,?,?,?,?,?)',
        ).run(
          link.id,
          link.project_id,
          d.id,
          JSON.stringify(metadata),
          d.revision,
          d.updatedAt,
        );
        designService.clearPending(original.id, link.id);
      });
      active.set(link.id, d);
      return {
        ...details,
        message:
          'Private proposal started. Use page, section, template and media tools on this link. Call get_preview_url for each page, then ask the owner to review in Studio.',
      };
    } catch (error) {
      storage.close();
      rmSync(folder, { recursive: true, force: true });
      throw error;
    }
  }
  function toolset(link, tools, designs) {
    const out = {};
    const from = {
      type: 'string',
      enum: projects.proposalSources(link.workspace_tools),
      description:
        'Choose current to copy this project, blank for a new canvas or an available template ID.',
    };
    const templateName = {
      ...strings,
      description:
        'Optionally register the same result as a reusable team template on approval.',
    };
    out.create_project = tool(
      'Start a new, independent website proposal. Defaults to blank. Add pages, menu, custom HTML and media in the private draft. Only the owner can create it by approving in Studio.',
      { name: strings, from, templateName },
      ['name'],
      (a) => open(link, 'project', a),
    );
    out.create_template = tool(
      'Propose a new reusable team template. Defaults to a copy of the linked project. Use from blank for a fresh design. Edit it with the website tools, then ask the owner to save it in the library.',
      { name: strings, from },
      ['name'],
      (a) => open(link, 'template', a),
    );
    out.start_website_draft = tool(
      'Start a private copy to edit pages, media, menus, code and design of the existing linked site together. Approval updates this site. May include a pending design preview from this link.',
      { templateName },
      [],
      (a) => open(link, 'edit', a),
    );
    out.get_website_draft = tool(
      'Resume an existing server-saved proposal. Returns pages, design version, revision and uploaded files. If active, continue editing with the same tools without creating a new draft.',
      {},
      [],
      () => {
        const d = get(link.id);
        if (!d) {
          const pending = designService.pending(
            projectContext(link.project_id),
            link.id,
          );
          return {
            active: false,
            ...(pending
              ? {
                  designProposal: true,
                  updatedAt: pending.updatedAt,
                  nextStep:
                    'Continue with get_template_structure and preview_changes, or use start_website_draft to include this design.',
                }
              : {}),
          };
        }
        try {
          const project = assertFresh(d, false, true);
          const pending = stale(project, d) ? compare(project, d) : undefined;
          return {
            active: true,
            ...info(d),
            ...(pending?.conflicts.length
              ? {
                  stale: true,
                  conflicts: pending.conflicts,
                  message: 'Review the conflicting properties in Studio.',
                }
              : {}),
            files: d.db
              .prepare(
                'SELECT id, name, page, ext, size, received, done FROM mcp_media_uploads',
              )
              .all()
              .map((f) => ({
                name: f.name,
                page: f.page,
                size: f.size,
                uploadId: f.id,
                nextOffset: f.received,
                complete: !!f.done,
                ...(f.done ? { url: '/api/media/' + f.id + '.' + f.ext } : {}),
              })),
            nextStep:
              'Resume with get_page or get_template_structure. Read current versions before editing, then request a fresh preview.',
          };
        } catch (e) {
          return { active: true, ...info(d), stale: true, message: e.message };
        }
      },
      true,
    );
    const d = get(link.id);
    for (const [key, t] of Object.entries({ ...tools, ...designs })) {
      if (excluded.has(key)) continue;
      if (primary.has(key) || (!d && Object.hasOwn(designs, key))) {
        out[key] = t;
        continue;
      }
      const read = reads.has(key);
      out[key] = {
        ...t,
        description:
          (read
            ? 'Reads the website draft when active. '
            : 'Website draft only. Start with create_project, create_template or start_website_draft. ') +
          t.description
            .replace(
              'Sessions last 24 hours',
              'Uploads are saved with the proposal',
            )
            .replace('permanent media URL', 'draft media URL')
            .replace('the permanent media URL', 'a draft media URL'),
        annotations: {
          readOnlyHint: read,
          destructiveHint: false,
          openWorldHint: false,
        },
        async run(args) {
          if (d !== get(link.id))
            throw fail(
              409,
              'The website draft changed. Read get_website_draft again.',
            );
          if (!d && !read)
            throw fail(
              409,
              'Start a draft with start_website_draft, create_project, or create_template before using this tool.',
            );
          if (!d) {
            const result = await t.run(args);
            if (key !== 'get_preview_url') return result;
            const proposal = designService.pending(
              projectContext(link.project_id),
              link.id,
            );
            return proposal
              ? {
                  ...result,
                  url:
                    result.url + '&draft=' + encodeURIComponent(proposal.token),
                  renderingScope: 'Latest saved design proposal.',
                }
              : result;
          }
          const source = assertFresh(d, false, true);
          if (d.busy)
            throw fail(
              409,
              'Another draft change is in progress. Retry when it finishes.',
            );
          if (read) {
            const value = await t.run(args);
            if (key === 'copy_objects')
              return {
                ...value,
                previewURL:
                  value.previewURL + '&website=' + d.id + '&rev=' + d.revision,
              };
            if (key === 'get_preview_url')
              return {
                ...value,
                url: value.url + '&website=' + d.id + '&rev=' + d.revision,
                renderingScope:
                  'Proposed website, including staged pages and uploads.',
              };
            return value;
          }
          // A new thread or reply pauses edits until the new conflict check
          // passes. Keep the working copy and bind the next edit to that check.
          const revision = briefs.beforeWebsiteChange(source, link.id);
          if (stale(source, d)) {
            const comparison = compare(source, d);
            if (comparison.conflicts.length)
              throw fail(
                409,
                'Conflict. These properties changed: ' +
                  comparison.conflicts.slice(0, 8).join(', ') +
                  '. Compare the draft in Studio.',
              );
            rebase(source, d, comparison);
          }
          d.busy = true;
          try {
            const value = await t.run(args);
            if (get(link.id) !== d) throw fail(409, 'The proposal was closed.');
            for (const asset of value?.imported || [])
              d.files.set(path.basename(asset.url), { name: asset.name, size: asset.size });
            if (value?.complete && value.uploadId && value.url) {
              const file = path.basename(value.url);
              d.files.set(file, { name: value.name, size: value.size });
              value.nextStep =
                'Use this URL in the proposal. The file becomes permanent only on approval.';
            }
            d.briefStamp = revision;
            d.updatedAt = Date.now();
            d.revision++;
            d.review = undefined;
            db.prepare(
              "UPDATE studio_website_proposals SET revision=?,updated=?,metadata=json_set(metadata,'$.briefStamp',?) WHERE link=? AND id=?",
            ).run(d.revision, d.updatedAt, revision ?? null, link.id, d.id);
            if (value?.previewURL)
              value.previewURL =
                value.previewURL.split('&draft=')[0] +
                '&website=' +
                d.id +
                '&rev=' +
                d.revision;
            return {
              ...value,
              staged: true,
              expires: null,
              draftRevision: d.revision,
              updatedAt: d.updatedAt,
            };
          } finally {
            d.busy = false;
            if (active.get(link.id) !== d) release(d);
          }
        },
      };
    }
    return out;
  }
  // Issue a short-lived capability for one referenced file. Never embed the
  // MCP bearer URL in custom markup. Draft files remain outside /api/media.
  function previewMedia(link, data, d, owner = false) {
    const originals = filesOf(projectContext(link.project_id).snapshot());
    const replacements = new Map();
    for (const row of Object.values(data)) {
      row.value = row.value.replace(mediaPattern, (ref, key) => {
        if (!mediaTypes[key.split('.').pop()]) return ref;
        const staged = d?.files.has(key);
        if (!staged && !originals.has(key)) return ref;
        if (!replacements.has(key)) {
          const id = randomUUID();
          tickets.set(id, {
            key,
            link: link.id,
            project: link.project_id,
            stage: staged ? d.id : null,
            owner,
            expires: Math.min(
              Date.now() + 15 * 60 * 1000,
              owner ? Infinity : link.expires_at,
            ),
          });
          replacements.set(key, '/mcp/media/' + key + '?ticket=' + id);
        }
        return replacements.get(key);
      });
    }
    while (tickets.size > 20000) tickets.delete(tickets.keys().next().value);
    return data;
  }
  function previewFonts(link, data) {
    // No workspace catalogue or connection key is exposed to the preview.
    const ids = new Set(
      Object.entries(data).flatMap(([k, row]) =>
        /^(site:(design|header)|layout:|css:)/.test(k)
          ? row.value.match(
              /\b(?:gf-[a-f0-9]{64}|studio-[a-f0-9]{64}-(?:woff2?|ttf|otf))\b/g,
            ) || []
          : [],
      ),
    );
    const fontRows = ids.size
      ? fonts.list().filter((row) => ids.has(row.id))
      : [];
    const fontUrls = {};
    for (const row of fontRows)
      for (const { key } of row.faces ?? [
        { key: row.id.slice(7).replace('-', '.') },
      ]) {
        const type = fonts.mediaType(key);
        if (!type || fontUrls[key]) continue;
        const ticket = randomUUID();
        tickets.set(ticket, {
          key,
          type,
          link: link.id,
          project: link.project_id,
          expires: Math.min(Date.now() + 900000, link.expires_at),
        });
        fontUrls[key] = '/mcp/media/' + key + '?ticket=' + ticket;
      }
    while (tickets.size > 20000) tickets.delete(tickets.keys().next().value);
    return { fontRows, fontUrls };
  }
  function mediaFile(ticket, key) {
    const item = tickets.get(ticket);
    if (
      !item ||
      item.key !== key ||
      item.expires <= Date.now() ||
      !projects.has(item.project) ||
      (!item.owner &&
        !db
          .prepare(
            'SELECT 1 FROM mcp_links WHERE id=? AND revoked_at IS NULL AND expires_at>?',
          )
          .get(item.link, Date.now()))
    )
      throw fail(404, 'Media preview expired.');
    const d = get(item.link);
    if (item.stage && item.stage !== d?.id)
      throw fail(404, 'Draft media expired.');
    return {
      file: path.join(item.stage ? d.folder : dataDir, 'media', key),
      type: item.type || mediaTypes[key.split('.').pop()],
    };
  }
  function preview(link, id, revision, owner = false) {
    const d = get(link.id);
    if (!d || d.id !== id || String(d.revision) !== revision)
      throw fail(409, 'Request a fresh preview URL for this website draft.');
    assertFresh(d, false, true);
    const values = d.project.snapshot();
    return previewMedia(
      link,
      Object.fromEntries(
        Object.entries(values).map(([key, value]) => [
          key,
          { value, version: 0, author: '' },
        ]),
      ),
      d,
      owner,
    );
  }
  function diff(p, d) {
    const before = new Map(p.rows.all().map((row) => [row.id, row]));
    const after = new Map(d.project.rows.all().map((row) => [row.id, row]));
    const keys = [...new Set([...before.keys(), ...after.keys()])].filter(
      (key) => before.get(key)?.value !== after.get(key)?.value,
    );
    return { before, after, keys };
  }
  // Rebase only when both sides edited independent fields. Never infer a base
  // for an older draft, or change the public site during the comparison.
  function compare(p, d, review) {
    if (
      !d.db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name='draft_base'",
        )
        .get()
    )
      return { conflicts: ['Earlier draft without a base snapshot'] };
    const asObject = (rows) =>
      Object.fromEntries(rows.map(({ id, value }) => [id, value]));
    const base = asObject(d.db.prepare('SELECT * FROM draft_base').all());
    const current = asObject(p.rows.all()),
      proposal = asObject(d.project.rows.all());
    const conflicts = [],
      changes = [];
    for (const id of new Set([
      ...Object.keys(base),
      ...Object.keys(current),
      ...Object.keys(proposal),
    ])) {
      const values = [base, current, proposal].map((x) =>
        Object.hasOwn(x, id) ? x[id] : undefined,
      );
      if (values[0] === values[1] || values[1] === values[2]) continue;
      let next = values[1];
      if (values[0] !== values[2]) {
        if (isTextField(id) && values.every((v) => typeof v === 'string')) {
          const result = mergeText(...values, false, review, id);
          if (result.conflicts.length)
            conflicts.push(
              id +
                ' (line:column ' +
                locations(values[0], result.conflicts) +
                ')',
            );
          else if (
            result.text.length >
            (id.startsWith('wiki:')
              ? 12000
              : id === 'site:meta-title' || id === 'brand'
                ? 200
                : id === 'site:meta-description'
                  ? 500
                  : 2000)
          )
            conflicts.push(id + ' exceeds its length limit');
          else changes.push([id, result.text]);
          continue;
        }
        if (id === 'site:design')
          for (const [i, v] of values.entries()) {
            if (v === '' || (i === 0 && v === undefined))
              values[i] = JSON.stringify(emptyDesign());
          }
        if (
          !/^(layout:|site:design$|site:header$)/.test(id) ||
          values.some((v) => !v)
        ) {
          conflicts.push(id);
          continue;
        }
        next = JSON.stringify(
          id === 'site:design'
            ? mergeDesign(
                ...values.map((v) => JSON.parse(v)),
                conflicts,
                () =>
                  Object.fromEntries(
                    Object.entries(base).map(([k, value]) => [k, { value }]),
                  ),
                false,
                review,
              )
            : mergeSnapshot(
                ...values.map((v) => JSON.parse(v)),
                conflicts,
                id,
                false,
                undefined,
                review,
              ),
        );
      }
      changes.push([id, next]);
    }
    return { conflicts, changes };
  }
  function rebase(p, d, result) {
    if (result.conflicts.length)
      throw fail(
        409,
        'Overlapping edits. Save a separate copy to keep both versions.',
      );
    transaction(d.db, () => {
      for (const [id, next] of result.changes) {
        const row = d.project.select.get(id);
        if (next === undefined) d.project.erase.run(id);
        else if (row) {
          if (id === 'site:design') d.project.rememberDesign(row);
          if (id === 'site:header' && !validHeader(JSON.parse(next)))
            throw fail(409, 'Check the combined header settings.');
          d.project.update.run(next, 'Merged changes', id, row.version);
        } else d.project.insert.run(id, next, 'Merged changes');
      }
      for (const [id, value] of result.changes)
        if (id.startsWith('layout:') && value)
          d.checkLayout(d.project, JSON.parse(value));
      d.service.validate(
        d.project,
        d.service.state(d.project).design,
        designService.state(p).design,
      );
      d.db.exec('DELETE FROM draft_base');
      const insert = d.db.prepare('INSERT INTO draft_base VALUES(?,?)');
      for (const row of p.rows.all()) insert.run(row.id, row.value);
    });
    d.base = stamp(p);
    d.review = undefined;
    d.updatedAt = Date.now();
    d.revision++;
    db.prepare(
      "UPDATE studio_website_proposals SET revision=?,updated=?,metadata=json_set(metadata,'$.base',?) WHERE link=? AND id=?",
    ).run(d.revision, d.updatedAt, d.base, d.link.id, d.id);
    return info(d);
  }
  function review(link, body) {
    const d = get(link.id);
    if (!d) throw fail(409, 'This website draft is no longer available.');
    if (d.busy) throw fail(409, 'Draft update in progress. Try again.');
    const matches = body.draft === d.id && body.revision === d.revision;
    if (body.action === 'discard-website') {
      if (!matches)
        throw fail(409, 'The draft changed. Open the latest version first.');
      drop(link.id);
      return { ok: true };
    }
    const inspect = body.action === 'review-website';
    const fork = body.action === 'copy-website';
    const merge = body.action === 'merge-website';
    const p = assertFresh(d, false, inspect || fork || merge);
    let changed = stale(p, d);
    let autoMerged = false;
    const details = new MergeReview(merge ? body.choices : undefined);
    let comparison;
    if (changed && inspect) {
      comparison = compare(p, d, details);
      if (!comparison.conflicts.length) {
        assertFresh(d, true, true);
        rebase(p, d, comparison);
        changed = false;
        autoMerged = true;
      }
    }
    // Comparing or rebasing a stale private copy never publishes it. Preserve
    // the feedback guard both when opening an approvable review and on commit.
    if (!changed || fork) assertFresh(d, true, fork);
    if (merge || fork) {
      if (
        !changed ||
        !matches ||
        !d.review ||
        d.review.token !== body.token ||
        d.review.source !== stamp(p) ||
        d.review.hash !== stamp(d.project)
      )
        throw fail(
          409,
          'Review the latest changes before recovering this draft.',
        );
      if (merge) {
        assertFresh(d, true, true);
        const resolved = compare(p, d, details);
        if (body.choices !== undefined && !details.complete)
          throw fail(409, 'Review all conflicts against the latest version.');
        return rebase(p, d, resolved);
      }
    }
    const { keys, before, after } = diff(p, d);
    const values = d.project.snapshot();
    if (body.action === 'review-website') {
      d.review = {
        token: randomUUID(),
        revision: d.revision,
        hash: stamp(d.project),
        source: stamp(p),
      };
      const removed = pages(p).filter((s) => !pages(d.project).includes(s));
      return {
        ...info(d),
        token: d.review.token,
        ...(autoMerged ? { autoMerged: true } : {}),
        ...(changed
          ? {
              stale: true,
              conflicts: comparison.conflicts,
              overlaps: details.items,
            }
          : {}),
        keys: keys.length,
        removed: d.kind === 'edit' ? removed : [],
        files: [...d.files.values()],
        data: preview(link, d.id, String(d.revision), true),
      };
    }
    if (
      (!fork && body.action !== 'approve-website') ||
      !matches ||
      !d.review ||
      body.token !== d.review.token ||
      d.review.revision !== d.revision ||
      d.review.hash !== stamp(d.project)
    )
      throw fail(
        409,
        'The draft changed. Review the latest version before approval.',
      );
    if (!d.project.destinations().has('/'))
      throw fail(400, 'A website needs a homepage.');
    if (d.db.prepare('SELECT 1 FROM mcp_media_uploads WHERE done=0').get())
      throw fail(409, 'Complete or cancel unfinished uploads before approval.');
    if (
      Object.values(values).some((v) =>
        /\/mcp\/media\/[\w.-]+\?ticket=/i.test(v),
      )
    )
      throw fail(
        400,
        'Replace temporary preview links with the permanent /api/media/ paths returned by the upload tools.',
      );
    const files = filesOf(values);
    const promoted = [];
    let result;
    try {
      result = transaction(db, () => {
        for (const key of d.files.keys()) {
          if (
            !files.has(key) &&
            !Object.values(values).some((v) => v.includes(key))
          )
            continue;
          const from = path.join(d.folder, 'media', key),
            to = path.join(dataDir, 'media', key);
          if (existsSync(to))
            throw fail(409, 'Upload collision. Re-upload the file.');
          renameSync(from, to);
          promoted.push([from, to]);
        }
        const author = link.name + ' (approved)';
        let id;
        if (d.kind === 'edit' && !fork) {
          for (const key of keys) {
            const previous = before.get(key),
              next = after.get(key);
            if (key === 'site:design' && previous)
              designService.remember(p, previous);
            if (!next) p.erase.run(key);
            else if (!previous) p.insert.run(key, next.value, author);
            else if (
              !p.update.run(next.value, author, key, previous.version).changes
            )
              throw fail(409, 'The site changed. Review the draft again.');
          }
          const copyTrash = db.prepare(
            'INSERT OR IGNORE INTO page_trash VALUES(?,?,?,?,?)',
          );
          for (const entry of d.db
            .prepare('SELECT * FROM page_trash WHERE project=?')
            .all(d.project.id))
            if (!d.project.destinations().has('/' + entry.slug))
              copyTrash.run(
                p.id,
                entry.slug,
                entry.saved,
                entry.title,
                entry.payload,
              );
          id = p.id;
        } else if (d.kind === 'project' || fork) {
          id = projects.create(
            nameOf(body.name ?? d.name),
            d.project.templateId,
            {
              ...values,
              'ai:brief': '',
            },
          );
        }
        const templateId =
          !fork && d.templateName
            ? projects.register(
                nameOf(body.templateName ?? d.templateName),
                d.project.templateId,
                { ...values, 'ai:brief': '' },
                pages(d.project).length,
              )
            : undefined;
        if (!erase.run(link.id, d.id).changes)
          throw fail(409, 'Proposal already closed.');
        return { ok: true, id, templateId };
      });
    } catch (e) {
      for (const [from, to] of promoted.reverse()) renameSync(to, from);
      throw e;
    }
    drop(link.id);
    if (!fork && d.kind === 'edit' && keys.length) live.changed(p.id, keys, '');
    return result;
  }
  return {
    get,
    has: (id) => !!saved.get(id),
    isBusy: id => !!active.get(id)?.busy,
    releaseRemoved(id) {
      const d=active.get(id);
      if(d){
        active.delete(id);
        release(d);
      }
      for(const [ticket,item] of tickets)if(item.link===id)tickets.delete(ticket);
    },
    info,
    drop,
    toolset,
    review,
    preview,
    mediaFile,
    disconnect(id) {
      for (const [token, item] of tickets)
        if (item.link === id && !item.owner) tickets.delete(token);
    },
    previewMedia,
    previewFonts,
    close() {
      clearInterval(timer);
      for (const d of active.values()) release(d);
      active.clear();
      tickets.clear();
    },
  };
}
