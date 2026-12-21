import {
  templates,
  templateDefaults,
  projectNameKey,
  validCustomPage,
  customDefaults,
} from './shared.mjs';
import { randomUUID } from 'node:crypto';
import { installHistoryCompression } from './project-storage.mjs';

function starterValues(name, templateId) {
  const values = { ...templateDefaults(templateId), 'site:website': '{}' };
  if (templateId === 'blank') {
    values.brand = name;
    values['site:meta-title'] = name;
    values['layout:home'] = JSON.stringify({
      ...JSON.parse(values['layout:home']),
      sidebar: false,
    });
  }
  return values;
}

// A custom design uses the native canvas with a page structure chosen by the
// author. No temporary project or published site is required.
function newDesign(name, titles, reject) {
  if (!Array.isArray(titles) || titles.length > 50)
    reject('Add up to 50 pages after Home.');
  const names = new Set([projectNameKey('Home')]);
  const slugs = new Set();
  const pages = titles.map((value, index) => {
    const title = typeof value === 'string' ? value.trim() : '';
    if (!title || title.length > 100 || /\p{Cc}/u.test(title))
      reject('Give each page a title of up to 100 characters.');
    const key = projectNameKey(title);
    if (names.has(key))
      reject('Use a different name for each page. Home is already included.');
    names.add(key);
    const stem = title
      .normalize('NFKD')
      .toLowerCase()
      .replace(/\p{M}/gu, '')
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 56)
      .replace(/^-|-$/g, '');
    const base = validCustomPage({ slug: stem, title })
      ? stem
      : 'page-' + (index + 2);
    let slug = base;
    for (let n = 2; slugs.has(slug); n++) slug = base + '-' + n;
    slugs.add(slug);
    return { slug, title };
  });
  const values = starterValues(name, 'blank');
  if (pages.length) {
    values['pages:custom'] = JSON.stringify(pages);
    Object.assign(values, customDefaults(values['pages:custom']));
    for (const { slug } of pages)
      values['layout:' + slug] = values['layout:home'];
    values['site:menu'] = JSON.stringify({
      groups: [{ id: 'main', label: 'Menu', pages: [...slugs] }],
    });
  }
  return values;
}

// The original tables remain the first project's storage, preserving existing
// installations and the snapshot import command without rewriting live data.
export function createProjects(db, { seedLibrary = true } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS project_settings (id INTEGER PRIMARY KEY CHECK(id=1), default_id TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS project_blocks (project_id TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL, version INTEGER NOT NULL, author TEXT NOT NULL, PRIMARY KEY(project_id,id));
    CREATE TABLE IF NOT EXISTS project_presence (project_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, seen INTEGER NOT NULL, PRIMARY KEY(project_id,id));
    INSERT OR IGNORE INTO projects (id,name,created) SELECT 'main','Prion Collective',0
      WHERE NOT EXISTS (SELECT 1 FROM project_settings) OR EXISTS (SELECT 1 FROM blocks);
    INSERT OR IGNORE INTO project_settings VALUES(1,'main');`);
  const columns = db
    .prepare('PRAGMA table_info(projects)')
    .all()
    .map((c) => c.name);
  if (!columns.includes('template_id'))
    db.exec('ALTER TABLE projects ADD COLUMN template_id TEXT');
  if (!columns.includes('archived'))
    db.exec(
      'ALTER TABLE projects ADD COLUMN archived INTEGER NOT NULL DEFAULT 0',
    );
  if (!columns.includes('deleted'))
    db.exec(
      'ALTER TABLE projects ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0',
    );
  if (!columns.includes('trash_token'))
    db.exec('ALTER TABLE projects ADD COLUMN trash_token TEXT');
  db.exec(`UPDATE projects SET archived=1 WHERE template_id IS NULL;
    UPDATE projects SET trash_token=lower(hex(randomblob(16))) WHERE deleted=1 AND trash_token IS NULL;`);
  // SQLite triggers preserve the previous layout atomically for every writer,
  // including browser saves, AI tools, shared chrome sync and page deletion.
  db.exec(`CREATE TABLE IF NOT EXISTS layout_history (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL,
    version INTEGER NOT NULL, author TEXT NOT NULL, saved_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS layout_history_page ON layout_history(project_id,id,sequence);`);
  // Preserve the structured settings that can be touched by both the page
  // editor and MCP. Metadata exposes a single version (the sum of its rows).
  db.exec(`CREATE TABLE IF NOT EXISTS studio_setting_history(
    project_id TEXT NOT NULL,id TEXT NOT NULL,version INTEGER NOT NULL,value TEXT NOT NULL,
    PRIMARY KEY(project_id,id,version))`);
  for (const table of ['blocks', 'project_blocks']) {
    const project = table === 'blocks' ? "'main'" : 'OLD.project_id';
    const projectOfNew = table === 'blocks' ? "'main'" : 'NEW.project_id';
    const filter = table === 'blocks' ? '' : 'project_id=NEW.project_id AND ';
    const meta = "('site:meta-title','site:meta-description','brand')";
    // Capture original text in the same transaction as every writer, including
    // page fields changed through MCP, the browser or an approved proposal.
    db.exec(`CREATE TRIGGER IF NOT EXISTS remember_page_text_${table}
      BEFORE UPDATE ON ${table} WHEN OLD.id NOT LIKE 'layout:%'
      AND OLD.id NOT LIKE 'pages:%' AND OLD.id NOT LIKE 'ai:%' AND OLD.id!='order'
      AND (OLD.id NOT LIKE 'site:%' OR OLD.id IN ('site:title','site:summary','site:meta-title','site:meta-description'))
      BEGIN
        INSERT OR REPLACE INTO studio_setting_history VALUES(${project},OLD.id,OLD.version,OLD.value);
        DELETE FROM studio_setting_history WHERE project_id=${project} AND id=OLD.id AND version<=OLD.version-32;
      END;`);
    db.exec(`CREATE TRIGGER IF NOT EXISTS remember_setting_${table}
      BEFORE UPDATE ON ${table} WHEN OLD.id IN ('site:header','site:menu')
      BEGIN
        INSERT OR REPLACE INTO studio_setting_history VALUES(${project},OLD.id,OLD.version,OLD.value);
        DELETE FROM studio_setting_history WHERE project_id=${project} AND id=OLD.id AND version<=OLD.version-32;
      END;`);
    for (const event of ['UPDATE', 'INSERT']) {
      db.exec(`CREATE TRIGGER IF NOT EXISTS remember_meta_${table}_${event}
        BEFORE ${event} ON ${table} WHEN NEW.id IN ${meta}
        BEGIN
          INSERT OR REPLACE INTO studio_setting_history
            SELECT ${projectOfNew},'metadata',COALESCE(SUM(version),0),json_group_object(id,value)
            FROM ${table} WHERE ${filter}id IN ${meta};
          DELETE FROM studio_setting_history WHERE project_id=${projectOfNew} AND id='metadata'
            AND version<=(SELECT MAX(version)-32 FROM studio_setting_history WHERE project_id=${projectOfNew} AND id='metadata');
        END;`);
    }
    for (const event of ['UPDATE', 'DELETE']) {
      // Upgrade the old 20-entry trigger without touching any stored revisions.
      const trigger = 'preserve_layout_' + table + '_' + event;
      if (
        db
          .prepare(
            "SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?",
          )
          .get(trigger)
          ?.sql.includes('LIMIT 20)')
      )
        db.exec('DROP TRIGGER ' + trigger);
      db.exec(`CREATE TRIGGER IF NOT EXISTS preserve_layout_${table}_${event}
        BEFORE ${event} ON ${table}
        WHEN OLD.id LIKE 'layout:%' ${event === 'UPDATE' ? 'AND OLD.value != NEW.value' : ''}
        BEGIN
          INSERT INTO layout_history(project_id,id,value,version,author,saved_at)
          VALUES(${project},OLD.id,OLD.value,OLD.version,OLD.author,unixepoch()*1000);
          DELETE FROM layout_history WHERE project_id=${project} AND id=OLD.id
            AND sequence NOT IN (SELECT sequence FROM layout_history WHERE project_id=${project} AND id=OLD.id ORDER BY sequence DESC LIMIT 32);
        END;`);
    }
  }
  installHistoryCompression(db, 'layout_history');
  db.exec(`CREATE TABLE IF NOT EXISTS studio_templates (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, template_id TEXT NOT NULL,
    pages INTEGER NOT NULL, payload TEXT NOT NULL, created INTEGER NOT NULL)`);
  const fields = db.prepare('PRAGMA table_info(studio_templates)').all();
  for (const [key, value] of [
    ['revision', 1],
    ['archived', 0],
  ])
    if (!fields.some((f) => f.name === key))
      db.exec(
        'ALTER TABLE studio_templates ADD COLUMN ' +
          key +
          ' INTEGER NOT NULL DEFAULT ' +
          value,
      );
  db.exec(
    'CREATE TABLE IF NOT EXISTS studio_template_versions(id TEXT, revision INTEGER, template_id TEXT, pages INTEGER, payload TEXT, created INTEGER, PRIMARY KEY(id,revision))',
  );
  const savedTemplates = (archived = 0) =>
    db
      .prepare(
        'SELECT id,name,template_id AS templateId,pages AS pageCount,revision,created FROM studio_templates WHERE archived=? ORDER BY created DESC, rowid DESC',
      )
      .all(archived);
  // Keep a one-time receipt separate from the template. Archive, rename and
  // deletion must survive restarts. Per-proposal databases need no library.
  const starterId = seedLibrary ? seedLuca() : undefined;
  function seedLuca() {
    db.exec(`CREATE TABLE IF NOT EXISTS studio_template_seeds (
      source TEXT PRIMARY KEY, template_id TEXT NOT NULL)`);
    db.exec('BEGIN IMMEDIATE');
    try {
      let id = db
        .prepare(
          "SELECT template_id FROM studio_template_seeds WHERE source='luca'",
        )
        .get()?.template_id;
      if (!id) {
        const existing = [...savedTemplates(), ...savedTemplates(1)];
        const byName = new Map(
          existing.map((t) => [projectNameKey(t.name), t]),
        );
        const original = byName.get('luca');
        // A user may already have named a customized design Luca. Only adopt
        // an exact stock copy, so legacy links cannot read private changes.
        if (
          original?.templateId === 'luca' &&
          db
            .prepare('SELECT payload FROM studio_templates WHERE id=?')
            .get(original.id).payload ===
            JSON.stringify(starterValues('Luca', 'luca'))
        ) {
          id = original.id;
        } else {
          let name = 'Luca';
          for (let i = 2; byName.has(projectNameKey(name)); i++)
            name = 'Luca ' + i;
          id = register(
            name,
            'luca',
            starterValues(name, 'luca'),
            templates.luca.pages.length,
          );
        }
        db.prepare("INSERT INTO studio_template_seeds VALUES('luca',?)").run(
          id,
        );
      }
      db.exec('COMMIT');
      return id;
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }
  // Appearance changes use CSS engine identifiers. Creation uses the saved
  // snapshot, including any later revisions made by the team.
  function appearances(active = savedTemplates()) {
    const starter = active.find(
      (t) => t.id === starterId && t.templateId === 'luca',
    );
    return starter
      ? [{ id: 'luca', name: starter.name, pageCount: starter.pageCount }]
      : [];
  }
  function proposalSources(workspaceTools) {
    const active = savedTemplates();
    const options = ['current', 'blank'];
    // 'luca' was previously a stock design available to project-scoped links.
    // Only workspace links may read team replacements or other saved designs.
    if (
      active.some(
        (t) =>
          t.id === starterId &&
          (workspaceTools || (t.revision === 1 && t.templateId === 'luca')),
      )
    )
      options.push('luca');
    if (workspaceTools) options.push(...active.map((t) => t.id));
    return options;
  }
  function saved(id) {
    if (typeof id !== 'string') return;
    const row = db
      .prepare(
        'SELECT template_id,payload FROM studio_templates WHERE id=? AND archived=0',
      )
      .get(id === 'luca' ? (starterId ?? null) : id);
    if (row)
      return { templateId: row.template_id, values: JSON.parse(row.payload) };
    // Older clients pass "luca" instead of the library UUID. Never fall
    // through to the bundled rendering defaults after archive or deletion.
    if (id === 'luca')
      throw Object.assign(Error('This template is no longer available.'), {
        status: 409,
      });
  }
  function register(name, templateId, values, pages) {
    if (
      [...savedTemplates(), ...savedTemplates(1)].some(
        (t) => projectNameKey(t.name) === projectNameKey(name),
      )
    )
      throw Object.assign(Error('A team template already uses that name.'), {
        status: 409,
      });
    const id = randomUUID();
    db.prepare(
      'INSERT INTO studio_templates (id,name,template_id,pages,payload,created) VALUES(?,?,?,?,?,?)',
    ).run(id, name, templateId, pages, JSON.stringify(values), Date.now());
    return id;
  }
  function manageTemplate(a, context) {
    const reject = (message, status = 400) => {
      throw Object.assign(Error(message), { status });
    };
    const { operation, id, revision } = a;
    const name = typeof a.name === 'string' ? a.name.trim() : '';
    db.exec('BEGIN IMMEDIATE');
    try {
      if (operation === 'create' || operation === 'rename') {
        if (!name || name.length > 80)
          reject('Enter a template name of up to 80 characters.');
        if (
          [...savedTemplates(), ...savedTemplates(1)].some(
            (t) =>
              t.id !== id && projectNameKey(t.name) === projectNameKey(name),
          )
        )
          reject('A team template already uses that name.', 409);
      }
      const source = () => {
        if (!has(a.projectId)) reject('Choose an active project.');
        const p = context(a.projectId);
        return {
          template_id: p.templateId,
          payload: JSON.stringify({ ...p.snapshot(), 'ai:brief': '' }),
          pages: p.destinations().size,
        };
      };
      if (operation === 'create') {
        if (
          [a.projectId, a.starter, a.sourceTemplateId].filter(
            (v) => v !== undefined,
          ).length > 1
        )
          reject('Choose only one source for the template.');
        if (
          a.pageTitles !== undefined &&
          (a.projectId !== undefined ||
            a.sourceTemplateId !== undefined ||
            (a.starter !== undefined && a.starter !== 'blank'))
        )
          reject('Custom page titles are only available for a new design.');
        let created;
        if (a.sourceTemplateId !== undefined) {
          const original =
            typeof a.sourceTemplateId === 'string' &&
            db
              .prepare(
                'SELECT * FROM studio_templates WHERE id=? AND archived=0',
              )
              .get(a.sourceTemplateId);
          if (!original || original.revision !== a.sourceRevision)
            reject(
              'The source template changed or is unavailable. Refresh the library.',
              409,
            );
          created = register(
            name,
            original.template_id,
            JSON.parse(original.payload),
            original.pages,
          );
        } else if (a.projectId !== undefined) {
          const item = source();
          created = register(
            name,
            item.template_id,
            JSON.parse(item.payload),
            item.pages,
          );
        } else if (a.starter === 'luca') {
          const current = savedTemplates().find((t) => t.id === starterId);
          if (!current) reject('This template is no longer available.', 409);
          created = register(
            name,
            current.templateId,
            saved(current.id).values,
            current.pageCount,
          );
        } else {
          if (a.starter !== undefined && a.starter !== 'blank')
            reject('Choose a supported template source.');
          const titles = a.pageTitles === undefined ? [] : a.pageTitles;
          created = register(
            name,
            'blank',
            newDesign(name, titles, reject),
            1 + titles.length,
          );
        }
        db.exec('COMMIT');
        return { id: created };
      }
      const item =
        typeof id === 'string' &&
        db.prepare('SELECT * FROM studio_templates WHERE id=?').get(id);
      if (!item) reject('Choose an existing team template.', 404);
      if (operation === 'history') {
        const versions = db
          .prepare(
            'SELECT revision,pages,created FROM studio_template_versions WHERE id=? ORDER BY revision DESC',
          )
          .all(id);
        db.exec('COMMIT');
        return {
          versions: [
            {
              revision: item.revision,
              pages: item.pages,
              created: item.created,
            },
            ...versions,
          ],
        };
      }
      if (revision !== item.revision)
        reject('Template changed. Refresh the library before continuing.', 409);
      if (operation === 'delete') {
        // A rename or archive does not increment the design revision. Confirm
        // both here so a stale dialog cannot delete a different library state.
        if (
          a.confirmName !== item.name ||
          a.confirmArchived !== !!item.archived
        )
          reject(
            'Confirm the current template name and archive status before deleting.',
            409,
          );
        db.prepare('DELETE FROM studio_template_versions WHERE id=?').run(id);
        db.prepare('DELETE FROM studio_templates WHERE id=?').run(id);
      } else if (operation === 'rename')
        db.prepare('UPDATE studio_templates SET name=? WHERE id=?').run(
          name,
          id,
        );
      else if (operation === 'archive' || operation === 'unarchive')
        db.prepare('UPDATE studio_templates SET archived=? WHERE id=?').run(
          Number(operation === 'archive'),
          id,
        );
      else if (operation === 'replace' || operation === 'restore') {
        const next =
          operation === 'replace'
            ? source()
            : Number.isInteger(a.version) &&
              db
                .prepare(
                  'SELECT * FROM studio_template_versions WHERE id=? AND revision=?',
                )
                .get(id, a.version);
        if (!next) reject('Choose a previous version.');
        if (
          operation === 'restore' &&
          next.template_id === item.template_id &&
          next.pages === item.pages &&
          next.payload === item.payload
        ) {
          db.exec('COMMIT');
          return { id };
        }
        db.prepare(
          'INSERT INTO studio_template_versions VALUES(?,?,?,?,?,?)',
        ).run(
          id,
          item.revision,
          item.template_id,
          item.pages,
          item.payload,
          item.created,
        );
        db.prepare(
          'UPDATE studio_templates SET revision=revision+1,template_id=?,pages=?,payload=?,created=? WHERE id=?',
        ).run(next.template_id, next.pages, next.payload, Date.now(), id);
      } else reject('Choose a template action.');
      db.exec('COMMIT');
      return { id };
    } catch (e) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw e;
    }
  }
  const list = () => {
    const teamTemplates = savedTemplates();
    return {
      teamTemplates,
      archivedTemplates: savedTemplates(1),
      projects: db
        .prepare(
          `SELECT id,name,template_id AS templateId, COALESCE(
          CASE WHEN id='main' THEN (SELECT value FROM blocks WHERE id='site:appearance')
          ELSE (SELECT value FROM project_blocks WHERE project_id=projects.id AND id='site:appearance') END,
          template_id) AS appearanceId FROM projects WHERE archived=0 AND deleted=0 ORDER BY created,id`,
        )
        .all(),
      templates: appearances(teamTemplates),
      deletedProjects: db
        .prepare(
          'SELECT id,name,template_id AS templateId,trash_token AS trashToken FROM projects WHERE deleted=1 ORDER BY created,id',
        )
        .all(),
      archivedProjects: db
        .prepare(
          "SELECT id,name FROM projects WHERE archived=1 AND deleted=0 AND (id != 'main' OR EXISTS (SELECT 1 FROM blocks)) ORDER BY created,id",
        )
        .all(),
      defaultId: db
        .prepare('SELECT default_id FROM project_settings WHERE id=1')
        .get().default_id,
    };
  };
  const has = (id, includeArchived = false) =>
    typeof id === 'string' &&
    !!db
      .prepare(
        'SELECT id FROM projects WHERE id=? AND deleted=0 AND (archived=0 OR ?=1)',
      )
      .get(id, includeArchived ? 1 : 0);
  function create(name, templateId, values) {
    if (list().projects.length >= 50)
      throw Object.assign(Error('This server supports up to 50 projects.'), {
        status: 409,
      });
    if (!Object.hasOwn(templates, templateId)) throw Error('Unknown template');
    const id = randomUUID();
    const own = !db.isTransaction;
    if (own) db.exec('BEGIN IMMEDIATE');
    try {
      if (
        list().projects.some(
          (p) => projectNameKey(p.name) === projectNameKey(name),
        )
      )
        throw Object.assign(
          Error(
            'A project with this name already exists. Open it from Your projects, or choose a different name for a new copy.',
          ),
          { status: 409 },
        );
      db.prepare(
        'INSERT INTO projects (id,name,created,template_id,archived) VALUES(?,?,?,?,0)',
      ).run(id, name, Date.now(), templateId);
      const put = db.prepare('INSERT INTO project_blocks VALUES(?,?,?,1,?)');
      for (const [key, value] of Object.entries(
        values ?? starterValues(name, templateId),
      ))
        put.run(id, key, value, 'Template');
      const current = db
        .prepare('SELECT default_id FROM project_settings WHERE id=1')
        .get().default_id;
      if (!has(current)) setDefault(id);
      if (own) db.exec('COMMIT');
    } catch (error) {
      if (own) db.exec('ROLLBACK');
      throw error;
    }
    return id;
  }
  function rename(id, name) {
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 80)
      throw Object.assign(
        Error('Use a project name between 1 and 80 characters.'),
        { status: 400 },
      );
    db.exec('BEGIN IMMEDIATE');
    try {
      if (!has(id))
        throw Object.assign(Error('Project not found.'), { status: 404 });
      const trimmed = name.trim();
      if (
        list().projects.some(
          (p) =>
            p.id !== id && projectNameKey(p.name) === projectNameKey(trimmed),
        )
      )
        throw Object.assign(
          Error(
            'A project with this name already exists. Choose a different name.',
          ),
          { status: 409 },
        );
      db.prepare('UPDATE projects SET name=? WHERE id=?').run(trimmed, id);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function remove(id, replacementId) {
    const current = list();
    if (!has(id, true))
      throw Object.assign(Error('Project not found.'), { status: 404 });
    if (
      current.defaultId === id &&
      current.projects.some((p) => p.id !== id) &&
      (replacementId === id || !has(replacementId))
    )
      throw Object.assign(
        Error('Choose another project for the main website.'),
        { status: 409 },
      );
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE projects SET deleted=1,trash_token=? WHERE id=?').run(
        randomUUID(),
        id,
      );
      db.prepare('DELETE FROM project_presence WHERE project_id=?').run(id);
      if (id === 'main') db.exec('DELETE FROM presence');
      if (current.defaultId === id)
        setDefault(replacementId && has(replacementId) ? replacementId : '');
      db.exec('COMMIT');
      scopes.delete(id);
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function restore(id) {
    if (typeof id !== 'string')
      throw Object.assign(Error('Deleted project not found.'), { status: 404 });
    const project = db
      .prepare('SELECT * FROM projects WHERE id=? AND deleted=1')
      .get(id);
    if (!project)
      throw Object.assign(Error('Deleted project not found.'), { status: 404 });
    if (!project.archived && list().projects.length >= 50)
      throw Object.assign(
        Error(
          'Delete another project before restoring. The limit is 50 active projects.',
        ),
        { status: 409 },
      );
    db.exec('BEGIN IMMEDIATE');
    try {
      const taken = new Set(list().projects.map((p) => projectNameKey(p.name)));
      let name = project.name;
      for (let i = 1; taken.has(projectNameKey(name)); i++) {
        const suffix = i === 1 ? ' (restored)' : ' (restored ' + i + ')';
        name = project.name.slice(0, 80 - suffix.length).trimEnd() + suffix;
      }
      db.prepare(
        'UPDATE projects SET deleted=0,trash_token=NULL,name=? WHERE id=?',
      ).run(name, id);
      if (!project.archived && !has(list().defaultId)) setDefault(id);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  const templateId = (id) =>
    db.prepare('SELECT template_id FROM projects WHERE id=?').get(id)
      ?.template_id;
  function setDefault(id) {
    db.prepare('UPDATE project_settings SET default_id=? WHERE id=1').run(id);
  }
  const scopes = new Map();
  function scope(id) {
    if (scopes.has(id)) return scopes.get(id);
    const original = id === 'main';
    const table = original ? 'blocks' : 'project_blocks';
    const presence = original ? 'presence' : 'project_presence';
    const condition = original ? '' : 'project_id=? AND ';
    const prefix = original ? [] : [id];
    const select = db.prepare(
      `SELECT value,version,author FROM ${table} WHERE ${condition}id=?`,
    );
    const rows = db.prepare(
      `SELECT id,value,version,author FROM ${table}${original ? '' : ' WHERE project_id=?'}`,
    );
    const insert = db.prepare(
      `INSERT INTO ${table} VALUES(${original ? '' : '?,'}?,?,1,?) ON CONFLICT DO NOTHING`,
    );
    const update = db.prepare(
      `UPDATE ${table} SET value=?,version=version+1,author=? WHERE ${condition}id=? AND version=?`,
    );
    const people = db.prepare(
      `SELECT id,name FROM ${presence} WHERE ${condition}seen>?`,
    );
    const erase = db.prepare(`DELETE FROM ${table} WHERE ${condition}id=?`);
    const pulse = db.prepare(
      `INSERT INTO ${presence} VALUES(${original ? '' : '?,'}?,?,?) ON CONFLICT DO UPDATE SET name=excluded.name,seen=excluded.seen`,
    );
    const write = (statement, ...args) => {
      if (!has(id, true))
        throw Object.assign(
          Error('This project was deleted. Return to the project library.'),
          { status: 404 },
        );
      return statement.run(...args);
    };
    const store = {
      rows: { all: () => rows.all(...prefix) },
      select: { get: (key) => select.get(...prefix, key) },
      insert: { run: (...args) => write(insert, ...prefix, ...args) },
      update: {
        run: (value, author, key, version) =>
          write(update, value, author, ...prefix, key, version),
      },
      people: { all: (seen) => people.all(...prefix, seen) },
      erase: { run: (key) => write(erase, ...prefix, key) },
      pulse: { run: (...args) => write(pulse, ...prefix, ...args) },
    };
    scopes.set(id, store);
    return store;
  }
  return {
    list,
    appearances,
    proposalSources,
    saved,
    register,
    manageTemplate,
    has,
    create,
    rename,
    setDefault,
    scope,
    templateId,
    remove,
    restore,
  };
}
