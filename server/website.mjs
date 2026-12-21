import { randomUUID } from 'node:crypto';
import {
  templateDefaults,
  customDefaults,
  parseCustomPages,
  validCustomPage,
  pageCatalog,
  sectionPattern,
  starterPages,
  sitePaths,
  patterns,
  insertNode,
  legacyDraft,
  validateLayout,
  safeLink,
} from './shared.mjs';
import { releases } from './site-releases.mjs';
import { transaction } from './document-store.mjs';
import { metadataTools } from './mcp-tools/metadata.mjs';
import { tool, version, str, choice } from './mcp-tools/editing.mjs';

const KEY = 'site:website';
const plain = (v) => v && typeof v === 'object' && !Array.isArray(v);
const keys = (o, list) =>
  plain(o) && Object.keys(o).every((k) => list.split(' ').includes(k));
const short = (s, max = 200) =>
  typeof s === 'string' && s.length <= max && !/[\x00-\x1f]/.test(s);
const optional = (val, check) => val === undefined || check(val);
const boolean = (b) => typeof b === 'boolean';
const pathName = (s) =>
  typeof s === 'string' &&
  /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(s) &&
  validCustomPage({ slug: s, title: 'Page' });
const image = (v) =>
  short(v, 2000) &&
  (!v ||
    /^\/templates\/(?:[\w-]+\/)*[\w-]+\.(?:png|webp|jpg|jpeg|gif|svg)$/i.test(
      v,
    ) ||
    /^\/api\/media\/[a-f0-9-]+\.(?:png|webp|jpg|jpeg|gif)$/i.test(v) ||
    (/^https:\/\//.test(v) && safeLink(v)));
const pageList = (p) => [
  'home',
  ...p.corePages.map((a) => a.slug),
  ...parseCustomPages(p.registry()).map((a) => a.slug),
];
function validate(config, slugs, fail) {
  function require(test, msg) {
    if (!test) throw fail(400, msg);
  }
  require(keys(
    config,
    'language icon socialImage url analytics logo header footer accent footerText pages form collections navigation footerLinks',
  ) &&
    JSON.stringify(config).length <=
      128 * 1024, 'Check the settings fields and keep them below 128 KiB.');
  require(optional(
    config.language,
    (v) =>
      typeof v === 'string' && /^[a-zA-Z]{2,8}(?:-[a-zA-Z0-9]{1,8})*$/.test(v),
  ), 'Choose a language code such as en or zh-CN.');
  require(optional(
    config.url,
    (v) =>
      !v ||
      (short(v, 500) && /^https:\/\/[a-zA-Z0-9.-]+(?:\/[\w-]+)*\/?$/.test(v)),
  ), 'Use an HTTPS website URL without query parameters.');
  require(optional(config.accent, (c) => /^#[\da-f]{6}$/i.test(c)) &&
    ['icon', 'logo', 'socialImage'].every((k) =>
      optional(config[k], image),
    ), 'Choose a hex color and HTTPS or library image URLs.');
  require(['analytics', 'header', 'footer'].every((k) =>
    optional(config[k], boolean),
  ) &&
    optional(config.navigation, (n) => ['groups', 'inline'].includes(n)) &&
    optional(config.footerText, (s) =>
      short(s, 400),
    ), 'Check header and footer settings.');
  require(optional(
    config.footerLinks,
    (ls) =>
      Array.isArray(ls) &&
      ls.length <= 30 &&
      ls.every(
        (l) =>
          keys(l, 'label href') &&
          short(l.label) &&
          l.label.trim() &&
          safeLink(l.href),
      ),
  ), 'Check the footer URLs and labels.');
  require(optional(config.pages, plain), 'Expected page settings by page ID.');
  const routes = new Set(slugs);
  for (const [key, opt] of Object.entries(config.pages || {})) {
    require(/^[a-z][a-z0-9-]{0,59}$/.test(key) &&
      keys(
        opt,
        'path title description draft header footer footerText redirects',
      ) &&
      ['draft', 'header', 'footer'].every((k) => optional(opt[k], boolean)) &&
      optional(opt.title, (s) => short(s)) &&
      optional(opt.description, (s) => short(s, 500)) &&
      optional(opt.footerText, (s) => short(s, 400)), 'Check page options.');
    if (key === 'home')
      require(!opt.draft && !opt.path, 'Home must be published at the root.');
    if (!slugs.includes(key)) continue;
    require(optional(
      opt.redirects,
      (r) => Array.isArray(r) && r.length <= 30,
    ), 'Too many past addresses.');
    for (const route of [opt.path, ...(opt.redirects || [])])
      if (route && route !== key) {
        require(pathName(route) &&
          !routes.has(
            route,
          ), 'Choose a unique address with lowercase letters, digits and single hyphens. Check ' +
          key +
          '.');
        routes.add(route);
      }
  }
  const f = config.form;
  if (f !== undefined)
    require(keys(f, 'page heading button thanks endpoint') &&
      slugs.includes(f.page) &&
      [f.heading, f.button, f.thanks].every((s) => short(s, 400) && s.trim()) &&
      optional(
        f.endpoint,
        (v) =>
          !v ||
          (typeof v === 'string' && v.startsWith('https://') && safeLink(v)),
      ), 'Check the contact form and its optional HTTPS endpoint.');
  require(optional(
    config.collections,
    (c) => Array.isArray(c) && c.length <= 12,
  ), 'Use up to 12 collections.');
  const entries = new Set();
  for (const c of config.collections || []) {
    require(keys(c, 'page name entries') &&
      slugs.includes(c.page) &&
      short(c.name) &&
      c.name.trim() &&
      Array.isArray(c.entries) &&
      c.entries.length <= 100, 'Choose a page and name for each collection.');
    for (const item of c.entries) {
      require(keys(item, 'slug title body image') &&
        pathName(item.slug) &&
        !entries.has(c.page + '/' + item.slug) &&
        short(item.title) &&
        item.title.trim() &&
        typeof item.body === 'string' &&
        item.body.length <= 20000 &&
        optional(
          item.image,
          image,
        ), 'Use a unique address, title and valid image for each item.');
      entries.add(c.page + '/' + item.slug);
    }
  }
}
export function siteManager(deps) {
  const { projects, db, fail, live, commitLayout } = deps;
  const builds = releases(deps);
  db.exec(
    'CREATE TABLE IF NOT EXISTS website_access(project TEXT PRIMARY KEY, owner TEXT, policy TEXT, version INTEGER)',
  );
  const access = (p) =>
    db.prepare('SELECT * FROM website_access WHERE project=?').get(p);
  const actor = (user) => user.displayName?.trim().toLowerCase();
  function role(p, user) {
    const a = access(p);
    if (!a) return 'team';
    if (a.owner === actor(user)) return 'owner';
    const policy = JSON.parse(a.policy);
    return (
      policy.members.find((m) => m.email === actor(user))?.role ||
      (policy.restricted ? 'none' : 'editor')
    );
  }
  function check(p, user, action = 'read') {
    const r = role(p, user);
    if (
      r === 'none' ||
      (action !== 'read' && r === 'viewer') ||
      (action === 'owner' && !['owner', 'team'].includes(r)) ||
      (action === 'publish' && !['publisher', 'team', 'owner'].includes(r))
    )
      throw fail(403, 'Your project role does not allow this action.');
  }
  function grant(p, user) {
    db.prepare('INSERT INTO website_access VALUES(?,?,?,1)').run(
      p,
      actor(user),
      JSON.stringify({ restricted: false, members: [] }),
    );
  }
  function list(user, result) {
    const out = { ...result };
    for (const field of ['projects', 'archivedProjects', 'deletedProjects'])
      if (out[field])
        out[field] = out[field].filter((p) => role(p.id, user) !== 'none');
    if (out.deletedProjects)
      out.deletedProjects = out.deletedProjects.map(p=>({...p,canPurge:['owner','team'].includes(role(p.id,user))}));
    if (!out.projects.some((p) => p.id === out.defaultId))
      out.defaultId = out.projects[0]?.id || '';
    return out;
  }
  function create({ name, starter, accent = '#4935ba' }, user) {
    if (
      !sitePaths.includes(starter) ||
      !short(name, 80) ||
      !name.trim() ||
      !/^#[0-9a-f]{6}$/i.test(accent)
    )
      throw fail(400, 'Choose a starter, name and accent color.');
    const preset = starterPages(starter, name.trim(), accent);
    const values = {
      ...templateDefaults('blank'),
      ...customDefaults(preset['pages:custom']),
      ...preset,
    };
    for (const [k, s] of Object.entries(values))
      if (k.startsWith('layout:') && !validateLayout(JSON.parse(s)))
        throw fail(422, 'Invalid starter layout ' + k);
    return transaction(db, () => {
      const id = projects.create(name.trim(), 'blank', values);
      grant(id, user);
      return { id };
    });
  }
  function tools(project, user, link = {}, author = user.displayName) {
    const p = project.id;
    const meta = metadataTools({ project, db, link, author, fail, live });
    const state = () => {
      check(p, user);
      const row = project.select.get(KEY),
        a = access(p),
        values = project.snapshot(),
        slugs = pageList(project);
      const settings = row?.value
        ? JSON.parse(row.value)
        : {
            pages: Object.fromEntries(
              slugs.filter(legacyDraft).map((k) => [k, { draft: true }]),
            ),
          };
      const roleName = role(p, user);
      const publication = builds.status(project);
      if (roleName === 'viewer' || (link.mode && !link.workspace_tools)) {
        publication.history = [];
        publication.domains = [];
      }
      return {
        version: row?.version || 0,
        settings,
        metadata: meta.get_site_metadata.run(),
        role: roleName,
        access:
          (!link.mode || link.workspace_tools) &&
          ['owner', 'team'].includes(roleName)
            ? {
                version: a?.version || 0,
                ...JSON.parse(a?.policy || '{"restricted":false,"members":[]}'),
                owner: a?.owner || '',
              }
            : undefined,
        pages: slugs.map((slug) => ({
          slug,
          title: values[slug + ':title'] || slug,
          version: project.select.get('layout:' + slug)?.version || 0,
        })),
        starters: sitePaths,
        sections: patterns,
        publication,
      };
    };
    const guard = (action, fn) => (args) => {
      check(p, user, action);
      return fn(args);
    };
    const t = {
      get_website_settings: tool(
        'Get website settings, page IDs and layout versions, starter and section names, and release history. Use version as ifVersion to update settings.',
        {},
        [],
        state,
        true,
      ),
      check_website: tool(
        'Check the portable build for navigation, page addresses, headings, images and placeholders. Returns page IDs, relativePath and hosted path, collection entries, redirects, warnings, size and large media or runtime files. Does not publish.',
        {},
        [],
        guard('read', () => builds.prepare(project, author, false)),
        true,
      ),
    };
    if (link.mode === 'readonly' || role(p, user) === 'viewer') return t;
    Object.assign(t, meta);
    t.update_website_settings = tool(
      'Replace settings from get_website_settings with ifVersion. Supports language, icon, socialImage, logo, url, analytics, accent, header, footer, footerText, navigation (inline/groups), footerLinks [{label,href}], pages keyed by stable page IDs {draft,path,title,description,header,footer,footerText}, form {page,heading,button,thanks,endpoint?}, collections [{page,name,entries:[{slug,title,body,image?}]}]. Omit form to disable. Use update_site_metadata for public title and description.',
      {
        ifVersion: version,
        settings: { type: 'object', additionalProperties: true },
      },
      ['ifVersion', 'settings'],
      guard('edit', ({ ifVersion, settings }) => {
        const current = state();
        if (ifVersion !== current.version)
          throw fail(409, 'Site settings changed. Reload before saving.');
        if (plain(settings?.pages))
          for (const [slug, o] of Object.entries(settings.pages)) {
            const old = current.settings.pages?.[slug];
            if (
              plain(o) &&
              old?.path &&
              o.path !== old.path &&
              old.path !== slug
            )
              o.redirects = [
                ...new Set([...(old.redirects || []), old.path]),
              ].filter((k) => k !== o.path);
          }
        if (Array.isArray(settings?.footerLinks)) {
          for (const link of settings.footerLinks)
            if (typeof link?.href === 'string')
              link.href = link.href.replace(/^(\/[a-z][a-z0-9-]*)\/(?=#|$)/, '$1');
        }
        validate(settings, pageList(project), fail);
        const v = JSON.stringify(settings);
        const changed = ifVersion
          ? project.update.run(v, author, KEY, ifVersion)
          : project.insert.run(KEY, v, author);
        if (!changed.changes) throw fail(409, 'Refresh the site settings.');
        live.changed(p, [KEY], '');
        return state();
      }),
    );
    t.insert_website_section = tool(
      'Insert a responsive section as editable native canvas blocks. Use the page layout version from get_website_settings.',
      { page: str, pattern: choice(...patterns), ifVersion: version },
      ['page', 'pattern', 'ifVersion'],
      guard('edit', ({ page, pattern, ifVersion }) => {
        if (!pageList(project).includes(page) || !patterns.includes(pattern))
          throw fail(400, 'Choose a page and section.');
        const id = 'layout:' + page,
          row = project.select.get(id);
        if ((row?.version || 0) !== ifVersion)
          throw fail(409, 'Page changed. Reload first.');
        const layout = JSON.parse(row?.value || project.defaults()[id]);
        const blocks = sectionPattern(
          pattern,
          randomUUID,
          project.select.get('brand')?.value,
          state().settings.accent,
        );
        const next = blocks.reduce(
          (doc, node) => insertNode(doc, node),
          layout,
        );
        const ids = commitLayout(project, {
          id,
          version: ifVersion,
          layout: next,
          author,
        });
        if (!ids) throw fail(409, 'Page changed. Reload first.');
        live.changed(p, ids, '');
        return {
          inserted: blocks.map((n) => n.id),
          version: project.select.get(id).version,
        };
      }),
    );
    if (link.mode && !link.workspace_tools) return t;
    t.create_starter_website = tool(
      'Create a separate three-page starter website. Connect to the new project to edit it.',
      { name: str, starter: choice(...sitePaths), accent: str },
      ['name', 'starter'],
      (args) => create(args, user),
    );
    if (!['owner', 'team', 'publisher'].includes(role(p, user))) return t;
    t.prepare_website_release = tool(
      'Build a stored preview of the current revision. Anyone with the preview link can open it. Does not publish.',
      {},
      [],
      guard('publish', () => builds.prepare(project, author, true)),
    );
    t.manage_website_release = tool(
      'Publish a prepared release, roll back, unpublish or remove an inactive build. Pass the current publication.active as ifLive (empty string initially).',
      {
        operation: choice('publish', 'rollback', 'unpublish', 'remove'),
        id: str,
        ifLive: str,
      },
      ['operation', 'id', 'ifLive'],
      guard('publish', (a) => builds.change(project, a)),
    );
    t.set_website_domain = tool(
      'Owner only. Connect a provisioned hostname from publication.domains or disconnect with an empty string. Supply publication.domain as ifDomain. Rebuild for updated canonical URLs.',
      { domain: str, ifDomain: str },
      ['domain', 'ifDomain'],
      guard('owner', (a) => builds.bind(p, a)),
    );
    t.website_inbox = tool(
      'Read the latest messages and 30-day page counts. Optional deleteId permanently removes one message.',
      { deleteId: str },
      [],
      guard('publish', (a) => builds.inbox(p, a.deleteId)),
    );
    t.set_project_access = tool(
      'Owner only. Replace the project access list. restricted limits access to listed workspace emails. Use access.version as ifVersion.',
      {
        ifVersion: version,
        restricted: { type: 'boolean' },
        members: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              email: str,
              role: choice('viewer', 'editor', 'publisher'),
            },
          },
        },
      },
      ['ifVersion', 'members', 'restricted'],
      guard('owner', (a) => {
        const prev = access(p);
        if (a.ifVersion !== (prev?.version || 0))
          throw fail(409, 'Permissions changed.');
        if (
          typeof a.restricted !== 'boolean' ||
          !Array.isArray(a.members) ||
          a.members.length > 100 ||
          a.members.some(
            (m) =>
              !keys(m, 'email role') ||
              !short(m.email, 254) ||
              !/^[^@\s]+@[^@\s]+$/.test(m.email) ||
              !['editor', 'publisher', 'viewer'].includes(m.role),
          )
        )
          throw fail(400, 'Choose a valid email and project role.');
        const members = a.members.map((m) => ({
          ...m,
          email: m.email.toLowerCase(),
        }));
        if (new Set(members.map((m) => m.email)).size !== members.length)
          throw fail(400, 'Choose one role per email.');
        db.prepare('INSERT OR REPLACE INTO website_access VALUES(?,?,?,?)').run(
          p,
          actor(user),
          JSON.stringify({ restricted: a.restricted, members }),
          a.ifVersion + 1,
        );
        live.accessChanged(p, displayName => role(p, {displayName}) !== 'none');
        return state();
      }),
    );
    if (role(p, user) === 'publisher') {
      delete t.set_website_domain;
      delete t.set_project_access;
    }
    return t;
  }
  return { tools, role, check, list, grant, create, serve: builds.serve, building: builds.building };
}
