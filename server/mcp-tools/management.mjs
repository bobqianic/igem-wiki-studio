import { randomUUID } from 'node:crypto';
import { libraryDefaults, templates } from '../shared.mjs';
import { tool, str, choice, bool, version } from './editing.mjs';

function catalog(fonts) {
  const custom = new Map(fonts.list().map((r) => [r.id, r]));
  const names = libraryDefaults.map((f) => {
    const settings = custom.get(f.id);
    custom.delete(f.id);
    return { ...f, hidden: !!settings?.hidden, pinned: !!settings?.pinned };
  });
  return [
    ...names,
    ...Array.from(custom.values(), ({ faces, ...f }) => ({
      ...f,
      origin: faces ? 'Google Fonts' : 'Uploaded',
    })),
  ];
}
function slice(rows, args) {
  const start = Number.isInteger(args.offset) ? Math.max(0, args.offset) : 0;
  const limit = Number.isInteger(args.limit)
    ? Math.max(1, Math.min(100, args.limit))
    : 50;
  const query = String(args.query || '')
    .trim()
    .toLowerCase();
  const hits = rows.filter((f) =>
    [f.label, f.family, f.category, f.origin, f.name, f.url, f.folder, f.alt]
      .join(' ')
      .toLowerCase()
      .includes(query),
  );
  return {
    total: hits.length,
    offset: start,
    items: hits.slice(start, start + limit),
  };
}
const search = { query: str, offset: version, limit: version };
export function resolveNames(input, fonts) {
  let names;
  const walk = (obj) => {
    if (!obj || typeof obj !== 'object') return;
    for (const [k, v] of Object.entries(obj)) {
      if (['font', 'headingFont'].includes(k) && typeof v === 'string') {
        names ??= catalog(fonts);
        const row =
          names.find((f) => f.id === v) ??
          names.find((f) => f.label?.toLowerCase() === v.trim().toLowerCase());
        if (row) obj[k] = row.id;
      } else if (!['styles', 'keyframes', 'values'].includes(k)) walk(v);
    }
  };
  walk(input);
}
export function management({
  mediaLibrary,
  db,
  fonts,
  projects,
  templateChanges,
  exportJobs,
  bundleExports,
  publicOrigin,
  fail,
  briefs,
  live,
  projectContext,
  byHash,
}) {
  const tickets = new Map(),
    uploads = new Map();
  const prune = () => {
    for (const store of [tickets, uploads])
      for (const [k, v] of store) if (v.expires < Date.now()) store.delete(k);
  };
  const cleanup = setInterval(prune, 60000);
  cleanup.unref();
  function ticket(link, info) {
    prune();
    if (tickets.size >= 500)
      throw fail(
        429,
        'Too many export requests. Wait for a download to expire.',
      );
    const id = randomUUID();
    const expires = Math.min(link.expires_at, Date.now() + 600000);
    tickets.set(id, {
      ...info,
      expires,
      hash: link.token_hash,
      version: link.access_version,
    });
    return { url: publicOrigin + '/mcp/download?ticket=' + id, expires };
  }
  async function download(id, res) {
    prune();
    const t = tickets.get(id),
      l = t && byHash.get(t.hash, Date.now());
    if (
      !l ||
      l.access_version !== t.version ||
      !projects.has(l.project_id) ||
      l.page ||
      !['developer', 'standard'].includes(l.mode)
    )
      throw fail(403, 'Export unavailable or expired.');
    const project = projects.list().projects.find((p) => p.id === l.project_id);
    if (t.key)
      return bundleExports.download({
        userId: 'mcp:' + l.id,
        projectId: l.project_id,
        id: t.id,
        key: t.key,
        res,
      });
    const values = projectContext(l.project_id).snapshot();
    return bundleExports.portable(
      {
        project,
        values,
        template: templates[values['site:template']],
        base: t.base,
      },
      res,
    );
  }
  function attach(tools, link, p, page, author, draftDb) {
    const owner = 'mcp:' + link.id,
      user = { userId: owner, displayName: author };
    const discussion = (action, data = {}) =>
      briefs.run(p, user, { ...data, action });
    tools.list_fonts = tool(
      'Search installed workspace families, including hidden fonts. Use id in theme, style or word runs.',
      search,
      [],
      (a) => slice(catalog(fonts), a),
      true,
    );
    tools.search_google_fonts = tool(
      'Browse Google Fonts by name or category before installing.',
      search,
      [],
      async (a) => slice(await fonts.catalog(), a),
      true,
    );
    tools.list_media = tool(
      'Search project files by name, folder or alt text. Use archived:true for archived items. Use the permanent url in image src, HTML or CSS. Keep version for update_media.',
      {
        ...search,
        archived: bool,
        kind: choice('image', 'video', 'audio', 'pdf', 'model'),
      },
      [],
      (a) => {
        if (!draftDb && !link.page && mediaLibrary) {
          const items = mediaLibrary.list(p.id, p.snapshot());
          return slice(
            items.filter(
              (x) =>
                x.archived === !!a.archived && (!a.kind || a.kind === x.kind),
            ),
            a,
          );
        }
        const files = new Map();
        for (const [field, value] of Object.entries(p.snapshot())) {
          if (!/^(layout:|site:|template:)/.test(field)) continue;
          for (const [url] of value.matchAll(
            /\/api\/media\/[a-f0-9-]{36}\.[a-z0-9]+/gi,
          )) {
            if (!files.has(url)) files.set(url, { url, fields: [] });
            const f = files.get(url);
            if (f.fields.length < 12) f.fields.push(field);
          }
        }
        for (const r of (draftDb ?? db)
          .prepare(
            'SELECT id,name,ext FROM mcp_media_uploads WHERE link_id=? AND done=1',
          )
          .all(link.id)) {
          const url = '/api/media/' + r.id + '.' + r.ext;
          files.set(url, { ...files.get(url), name: r.name, url });
        }
        if (
          !link.page &&
          !draftDb &&
          db
            .prepare(
              "SELECT 1 FROM sqlite_master WHERE type='table' AND name='studio_media'",
            )
            .get()
        )
          for (const r of db
            .prepare(
              'SELECT name,url,alt,folder FROM studio_media WHERE project_id=? AND archived=0',
            )
            .all(link.project_id))
            files.set(r.url, { ...files.get(r.url), ...r });
        return slice([...files.values()], a);
      },
      true,
    );
    if (draftDb) return;
    if (mediaLibrary && !link.page)
      tools.update_media = tool(
        'Update name, alt text or folder, archive or restore a project file. Pass the permanent url and version from list_media as ifVersion. Existing captions and file contents are preserved.',
        {
          url: str,
          ifVersion: version,
          name: str,
          alt: str,
          folder: str,
          archived: bool,
        },
        ['url', 'ifVersion'],
        (a) => {
          const values = p.snapshot();
          const current = mediaLibrary
            .list(p.id, values)
            .find((x) => x.url === a.url);
          if (!current) throw fail(404, 'File not found in this project.');
          const next = { ...current, version: a.ifVersion };
          for (const k of ['name', 'alt', 'folder', 'archived'])
            if (Object.hasOwn(a, k)) next[k] = a[k];
          return mediaLibrary
            .edit(p.id, values, next)
            .find((x) => x.url === a.url);
        },
      );
    tools.list_annotations = tool(
      'Read team threads with thread IDs, ownership and revision. Use get_edit_brief for combined feedback.',
      {},
      [],
      () => discussion('threads'),
      true,
    );
    tools.get_annotation_replies = tool(
      'Read replies to one shared annotation.',
      { thread: str },
      ['thread'],
      (a) => discussion('replies', a),
      true,
    );
    tools.reply_to_annotation = tool(
      'Post a signed team reply as this AI connection.',
      { thread: str, body: str },
      ['thread', 'body'],
      (a) => discussion('reply', a),
    );
    tools.remove_annotation_reply = tool(
      'Remove only a reply authored by this connection.',
      { thread: str, id: version },
      ['thread', 'id'],
      (a) => discussion('remove-reply', a),
    );
    tools.edit_annotation = tool(
      'Add an annotation, or update, resolve, reopen or delete a note created by this link. For existing notes pass the note id and ifVersion from get_annotation_notebook.',
      {
        action: choice('add', 'update', 'resolve', 'reopen', 'delete'),
        id: str,
        page: str,
        target: str,
        body: str,
        label: str,
        ifVersion: version,
      },
      ['action'],
      (a) => {
        const current = discussion('read');
        if (a.action === 'add') {
          const slug = page(a.page);
          const target = a.target || '';
          current.notes.push({
            id: randomUUID(),
            page: slug,
            body: a.body,
            element: target,
            instance: '',
            block: '',
            label: a.label || target.slice(0, 100) || slug,
            tag: '',
            section: '',
            excerpt: '',
            style: '',
            viewport: [0, 0],
            point: [0.5, 0.5],
            box: [0, 0, 0, 0],
            revision: 0,
            done: false,
            team: true,
          });
        } else {
          if (a.ifVersion !== current.version)
            throw fail(
              409,
              'Conflict. Read get_annotation_notebook and pass its version as ifVersion.',
            );
          const n = current.notes.find((x) => x.id === a.id);
          if (
            !n ||
            !['update', 'resolve', 'reopen', 'delete'].includes(a.action)
          )
            throw fail(403, 'Choose your own annotation.');
          if (a.action === 'delete')
            current.notes = current.notes.filter((x) => x !== n);
          else if (a.action === 'update') n.body = a.body;
          else n.done = a.action === 'resolve';
        }
        return discussion('save', {
          version: a.ifVersion ?? current.version,
          notes: current.notes,
        });
      },
    );
    tools.get_annotation_notebook = tool(
      'Read notes made by this connection including resolved notes.',
      {},
      [],
      () => discussion('read'),
      true,
    );
    tools.template_options = tool(
      'Read active appearance, available base styles and rollback information.',
      {},
      [],
      () => ({
        ...templateChanges.status(p.id),
        options: projects.appearances().map(({id,name})=>({id,name})),
      }),
      true,
    );
    tools.change_template = tool(
      'Preview a different style on current content. Inspect previewURL before apply with its token. Roll back with changeId and version from template_options.',
      {
        action: choice('preview', 'apply', 'rollback'),
        templateId: str,
        page: str,
        token: str,
        version,
        changeId: version,
      },
      ['action'],
      (a) => {
        if (a.action === 'preview') {
          const slug = page(a.page || 'home');
          const { token, version } = templateChanges.preview(
            p.id,
            a.templateId,
            owner,
          );
          return {
            token,
            version,
            previewURL:
              tools.get_preview_url.run({ page: slug }).url +
              '&appearance=' +
              token,
          };
        }
        if (!['apply', 'rollback'].includes(a.action))
          throw fail(400, 'Choose preview, apply or rollback.');
        const result =
          a.action === 'apply'
            ? templateChanges.apply(p.id, a.token, owner)
            : templateChanges.rollback(p.id, a.changeId, a.version, owner);
        live.changed(p.id, ['site:appearance'], '');
        return result;
      },
    );
    tools.export_website = tool(
      'Return a short-lived private portable ZIP link. Fetch it immediately to export the saved website. Developer links can also prepare iGEM source and media bundles. Pass team as the full wiki URL or a registered slug and optional year. Slugs default to the current UTC year.',
      {
        base: str,
        format: choice('portable', 'igem'),
        team: str,
        year: { type: 'string', pattern: '^20[0-9]{2}$', description: 'Competition year. A pasted wiki URL supplies this automatically.' },
        requiredPages: { type: 'array', items: str },
        requestId: str,
      },
      [],
      (a) => {
        if (a.format === 'igem') {
          if (link.mode !== 'developer')
            throw fail(403, 'iGEM source export requires Developer access.');
          const values = p.snapshot();
          const job = exportJobs.start(
            {
              userId: owner,
              project: projects.list().projects.find((row) => row.id === p.id),
              values,
              template: templates[values['site:template']],
              team: a.team,
              year: a.year,
              requiredPages: a.requiredPages,
            },
            a.requestId || randomUUID(),
          );
          return { job: job.id, state: job.state, next: 'get_export_job' };
        }
        const base = a.base ?? '/';
        if (
          typeof base !== 'string' ||
          base.length > 200 ||
          !/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(base)
        )
          throw fail(400, 'Use / or /my-site/.');
        return ticket(link, { base });
      },
    );
    if (link.mode === 'developer')
      tools.get_export_job = tool(
        'Poll a bundle job and retrieve private download URLs.',
        { job: str },
        ['job'],
        (a) => {
          const job = structuredClone(
            exportJobs.get({ id: a.job, userId: owner, projectId: p.id }),
          );
          delete job.statusURL;
          for (const item of job.result?.downloads ?? [])
            Object.assign(
              item,
              ticket(link, { key: item.key, id: job.result.id }),
            );
          return job;
        },
      );
    if (!link.workspace_tools) return;
    tools.install_google_font = tool(
      'Add a Google Fonts family to the shared library. Returns the font id.',
      { family: str },
      ['family'],
      async ({ family }) => {
        const row = catalog(fonts).find((f) => f.label === family);
        if (row) return row;
        const result = await fonts.install(family);
        live.fonts();
        return result.find((f) => f.label === family);
      },
    );
    tools.update_font = tool(
      'Pin or hide a workspace family, or rename an uploaded font.',
      {
        id: str,
        action: choice('hidden', 'pinned', 'rename'),
        value: bool,
        label: str,
      },
      ['id', 'action'],
      (a) => {
        const result = fonts.edit(a);
        live.fonts();
        return result.find((f) => f.id === a.id);
      },
    );
    tools.upload_font = tool(
      'Upload TTF, OTF, WOFF or WOFF2. Send up to 512 KiB per base64 chunk. Use more=true for each nonfinal chunk and resume using uploadId and offset.',
      { label: str, base64: str, more: bool, uploadId: str, offset: version },
      ['base64'],
      async (a) => {
        prune();
        const bytes = Buffer.from(a.base64, 'base64');
        if (
          !bytes.length ||
          bytes.length > 524288 ||
          bytes.toString('base64') !== a.base64
        )
          throw fail(400, 'Use a valid base64 chunk up to 512 KiB.');
        const id = a.uploadId || randomUUID();
        const u = a.uploadId
          ? uploads.get(id)
          : {
              owner,
              version: link.access_version,
              label: a.label,
              offset: 0,
              chunks: [],
              expires: Date.now() + 900000,
            };
        if (
          !u ||
          u.owner !== owner ||
          u.version !== link.access_version ||
          u.offset !== (a.offset ?? 0) ||
          u.offset + bytes.length > 8388608
        )
          throw fail(409, 'Check upload, offset and 8 MiB limit.');
        if (!a.uploadId && uploads.size >= 8)
          throw fail(429, 'Finish a pending font upload first.');
        u.chunks.push(bytes);
        u.offset += bytes.length;
        if (a.more) {
          uploads.set(id, u);
          return { uploadId: id, offset: u.offset };
        }
        uploads.delete(id);
        const result = await fonts.upload(u.chunks, u.label);
        live.fonts();
        return result.find((f) => f.label === u.label.normalize('NFC').trim());
      },
    );
    tools.list_projects = tool(
      'List workspace projects, Trash and reusable templates. Editing content always requires the target project’s own link.',
      {},
      [],
      () => projects.list(),
      true,
    );
    const templateOperations = choice(
      'create', 'history', 'rename', 'archive', 'unarchive', 'replace', 'restore', 'delete',
    );
    tools.manage_team_template = tool(
      'Manage shared templates directly with workspace permission. Create with name alone and optional pageTitles after Home, or copy one source using fromLinkedProject, starter, or sourceTemplateId with sourceRevision. Use list_projects for the id and revision of existing templates. Replacement uses only the linked project. Only after explicit confirmation, delete a team template and all its versions using id, revision, exact confirmName and confirmArchived (true for archivedTemplates). Existing sites remain independent.',
      {
        operation: templateOperations,
        id: str,
        revision: version,
        version,
        name: str,
        pageTitles: { type: 'array', maxItems: 50, items: str },
        starter: choice(...projects.proposalSources(false).filter(id => id !== 'current')),
        fromLinkedProject: bool,
        sourceTemplateId: str,
        sourceRevision: version,
        confirmName: str,
        confirmArchived: bool,
      },
      ['operation'],
      (a) => {
        if (!templateOperations.enum.includes(a.operation))
          throw fail(400, 'Choose a team template operation.');
        if (a.operation !== 'create' && !a.id)
          throw fail(400, 'Supply the team template id from list_projects.');
        return projects.manageTemplate(
          { ...a, projectId: a.operation === 'replace' || a.fromLinkedProject === true ? p.id : undefined },
          projectContext,
        );
      },
    );
    tools.manage_project = tool(
      'Manage workspace projects. Supply confirmName to move a project to Trash. Only after the owner explicitly requests permanent deletion, use purge with the exact id, confirmName and trashToken returned for that project by list_projects. This cannot be undone.',
      {
        action: choice('rename', 'trash', 'default', 'restore', 'create','purge'),
        trashToken:str,
        id: str,
        name: str,
        templateId: str,
        confirmName: str,
        replacementId: str,
      },
      ['action'],
      (a) => {
        const list = projects.list(),
          active = list.projects.find((x) => x.id === a.id);
        if (a.action === 'create') {
          const saved = projects.saved(a.templateId);
          if (
            (!saved && !Object.hasOwn(templates, a.templateId)) ||
            typeof a.name !== 'string' ||
            !a.name.trim() ||
            a.name.trim().length > 80 ||
            list.projects.length >= 50
          )
            throw fail(
              400,
              'Choose an available template and a valid project name.',
            );
          return {
            id: projects.create(
              a.name.trim(),
              saved?.templateId ?? a.templateId,
              saved?.values,
            ),
          };
        }
        if (a.action === 'restore') projects.restore(a.id);
        else if (!active) throw fail(400, 'Choose an active project.');
        else if (a.action === 'rename') projects.rename(a.id, a.name);
        else if (a.action === 'default') projects.setDefault(a.id);
        else if (a.action === 'trash' && a.confirmName === active.name)
          projects.remove(a.id, a.replacementId);
        else throw fail(400, 'Check action and confirmName.');
        return { ok: true, id: a.id };
      },
    );
  }
  return {
    attach,
    download,
    close() {
      clearInterval(cleanup);
      tickets.clear();
      uploads.clear();
    },
  };
}
