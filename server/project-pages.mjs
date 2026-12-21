import { mergeSnapshot } from './snapshot-merge.mjs';
import { randomUUID } from 'node:crypto';
import {
  DESIGN,
  validateDesign,
  CUSTOM_PAGES,
  REMOVED_PAGES,
  parseMenu,
  movePage,
  validMenu,
  newGroupId,
  parseCustomPages,
  parseRemovedPages,
  templates,
  templateDefaults,
  wikiPages,
  initial,
  customDefaults,
  validCustomPage,
  customWikiPage,
  copyFieldDefaults,
  copyFieldId,
  linkAllowed,
} from './shared.mjs';
import {
  transaction,
  parseLayout,
  withSharedChrome,
} from './document-store.mjs';

import { packHistory, unpackHistory } from './project-storage.mjs';

// The editor, MCP and export all resolve the same project and page registry.
export function createProjectPages({ db, projects, fail, remember }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS page_trash (project TEXT, slug TEXT, saved INTEGER, title TEXT, payload TEXT, PRIMARY KEY(project,slug,saved))',
  );
  const trash = (project) =>
    db
      .prepare(
        'SELECT slug,title,saved FROM page_trash WHERE project=? ORDER BY saved DESC',
      )
      .all(project.id);
  // Keep local overrides in the same transaction as the page. Shared
  // components stay shared, but each local instance needs a fresh identity.
  function pageDesign(p, slug, source, ids, author) {
    const row = p.select.get(DESIGN);
    if (!row?.value) return;
    const d = JSON.parse(row.value);
    const before = JSON.stringify(d);
    const copy = (list, key, transform = (x) => x) =>
      list.flatMap((item) =>
        item[key] === slug
          ? []
          : item[key] === source && source
            ? [item, transform({ ...structuredClone(item), [key]: slug })]
            : [item],
      );
    const instances = new Map();
    d.rules = copy(d.rules, 'scope');
    d.placements = copy(d.placements, 'scope', (v) => {
      const next = 'copy-' + randomUUID();
      instances.set(v.id, next);
      v.id = next;
      return v;
    });
    for (const place of d.placements) {
      if (!place.hiddenOn) continue;
      delete place.hiddenOn[slug];
      if (source && place.hiddenOn[source] && place.scope !== source)
        place.hiddenOn[slug] = [...place.hiddenOn[source]];
      if (place.scope === slug) delete place.hiddenOn[source];
    }
    const key = (value) => {
      const [instance, child] = value.split('/');
      return child && instances.has(instance)
        ? instances.get(instance) + '/' + child
        : value;
    };
    for (const field of ['mounts', 'stacking'])
      if (d[field])
        d[field] = copy(d[field], 'page', (v) => ({
          ...v,
          source: key(v.source),
          ...(v.parent ? { parent: key(v.parent) } : {}),
        }));
    const value = JSON.stringify(d);
    if (before === value) return;
    try {
      validateDesign(d);
    } catch (e) {
      throw fail(422, 'Could not preserve page design. ' + e.message);
    }
    if (!p.update.run(value, author, DESIGN, row.version).changes)
      throw fail(409, 'The design changed. Reload before copying.');
    remember?.(p, row);
    ids.push(DESIGN);
  }
  function projectContext(projectId) {
    const store = projects.scope(projectId);
    const registry = () => store.select.get(CUSTOM_PAGES)?.value || '[]';
    const templateId = projects.templateId(projectId);
    const allCorePages = templateId
      ? templates[templateId].pages.filter((p) => p.slug !== 'home')
      : wikiPages;
    const removedPages = () =>
      templateId
        ? parseRemovedPages(store.select.get(REMOVED_PAGES)?.value)
        : [];
    const corePages = () => {
      const removed = new Set(removedPages());
      return allCorePages.filter((p) => !removed.has(p.slug));
    };
    const defaults = () => ({
      ...(templateId ? templateDefaults(templateId) : initial),
      ...customDefaults(registry()),
    });
    // Read one consistent set of saved rows per snapshot. A fresh defaults
    // object keeps independent exports and MCP calls from sharing mutations.
    const snapshot = () => {
      const values = defaults();
      for (const row of store.rows.all()) {
        if (Object.hasOwn(values, row.id)) values[row.id] = row.value;
      }
      return values;
    };
    const destinations = () =>
      new Set([
        '/',
        ...corePages().map((p) => '/' + p.slug),
        ...parseCustomPages(registry()).map((p) => '/' + p.slug),
      ]);
    return {
      ...store,
      snapshot,
      // Read only server-owned revisions, scoped to this project (or private draft).
      layoutRevision(id, version) {
        const current = store.select.get(id);
        if (version === current?.version) return current.value;
        if (
          Number.isSafeInteger(version) &&
          version >= 0 &&
          version < (current?.version ?? 0)
        ) {
          const source =
            version === 0
              ? defaults()[id]
              : db
                  .prepare(
                    'SELECT value FROM layout_history WHERE project_id=? AND id=? AND version=? ORDER BY sequence DESC LIMIT 1',
                  )
                  .get(projectId, id, version)?.value;
          if (source !== undefined) return unpackHistory(source);
        }
        throw fail(
          409,
          'The page changed and the base revision is unavailable. Read get_page again.',
        );
      },
      textRevision(id, version) {
        const row = store.select.get(id);
        if (version === (row?.version ?? 0))
          return row?.value ?? defaults()[id];
        return this.settingRevision(id, version, row?.version ?? 0);
      },
      settingRevision(id, version, current) {
        if (
          Number.isSafeInteger(version) &&
          version >= 0 &&
          version < current
        ) {
          const row = db
            .prepare(
              'SELECT value FROM studio_setting_history WHERE project_id=? AND id=? AND version=?',
            )
            .get(projectId, id, version);
          if (row) return row.value;
          if (!version && id !== 'metadata' && Object.hasOwn(defaults(), id))
            return defaults()[id];
        }
        throw fail(
          409,
          'Conflict. These settings changed and the base revision is unavailable. Read the settings again and supply ifVersion.',
        );
      },
      menuAt(version) {
        const row = store.select.get('site:menu');
        const value =
          version === (row?.version ?? 0)
            ? row?.value
            : this.settingRevision('site:menu', version, row?.version ?? 0);
        const data = Object.fromEntries(
          Object.entries(snapshot()).map(([k, v]) => [k, { value: v }]),
        );
        return parseMenu({ ...data, 'site:menu': { value: value ?? '' } }).menu;
      },
      mergeSetting(id, version, proposed) {
        const row = store.select.get(id);
        if ((row?.version ?? 0) === version)
          return { version, value: proposed };
        const current = row?.version ?? 0;
        const raw = this.settingRevision(id, version, current);
        const menu = id === 'site:menu';
        const parse = (value) => (value ? JSON.parse(value) : null);
        const base = menu ? this.menuAt(version) : parse(raw);
        const live = menu ? this.menuAt(current) : parse(row.value);
        const conflicts = [];
        const merged = mergeSnapshot(
          base,
          live,
          parse(proposed),
          conflicts,
          id,
        );
        if (conflicts.length)
          throw Object.assign(
            fail(
              409,
              'Conflict. Settings changed: ' +
                conflicts.slice(0, 8).join(', ') +
                '. Read the current settings again.',
            ),
            menu
              ? { directEdit: { kind: 'menu', base, desired: parse(proposed) } }
              : {},
          );
        return {
          version: current,
          value: merged === null ? '' : JSON.stringify(merged),
        };
      },
      designRevision(version) {
        const current = store.select.get(DESIGN);
        if (version === (current?.version ?? 0)) return current?.value ?? '';
        if (
          Number.isSafeInteger(version) &&
          version >= 0 &&
          version < (current?.version ?? 0)
        ) {
          const row = db
            .prepare(
              'SELECT value FROM studio_design_history WHERE project_id=? AND version=?',
            )
            .get(projectId, version);
          if (row) return unpackHistory(row.value);
        }
        throw fail(
          409,
          'The design changed and the base revision is unavailable. Read the current design again.',
        );
      },
      id: projectId,
      registry,
      templateId,
      allCorePages,
      removedPages,
      trash: () => trash({ id: projectId }),
      purgePage(slug,saved) {
        if(typeof slug!=='string'||slug==='home'||!Number.isSafeInteger(saved))
          throw fail(400,'Choose a saved entry in Page Trash.');
        return transaction(db,()=>{
          const removed=db.prepare('DELETE FROM page_trash WHERE project=? AND slug=? AND saved=?')
            .run(projectId,slug,saved);
          if(!removed.changes)throw fail(409,'Page Trash changed. Refresh the list and try again.');
          // A newly created page may have reused the slug. Its history is independent.
          if(!store.select.get('layout:'+slug)&&!db.prepare('SELECT 1 FROM page_trash WHERE project=? AND slug=?').get(projectId,slug)){
            db.prepare('DELETE FROM layout_history WHERE project_id=? AND id=?').run(projectId,'layout:'+slug);
            db.prepare('DELETE FROM studio_setting_history WHERE project_id=? AND id IN (?,?)').run(projectId,slug+':title',slug+':summary');
          }
          return {ok:true,slug};
        });
      },
      impact: (slug) => impact(store, slug),
      rememberDesign: (row) => remember?.({ id: projectId }, row),
      // Pages currently in the project (deleted template pages excluded).
      get corePages() {
        return corePages();
      },
      defaults,
      destinations,
    };
  }
  const brokenLink = (href, destinations) =>
    Boolean(href) && !linkAllowed(href, destinations);
  function createCustomPage(project, body, author) {
    const { select, insert, update } = project;
    if (
      !validCustomPage(body) ||
      !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(body.slug)
    )
      throw fail(
        400,
        'Use a title up to 100 characters and a unique lowercase page address (letters, numbers and hyphens).',
      );
    return transaction(db, () => {
      const previous = select.get(CUSTOM_PAGES),
        list = parseCustomPages(previous?.value || '[]');
      if (list.length >= 50)
        throw fail(400, 'This workspace supports 50 custom pages.');
      if ([...project.allCorePages, ...list].some((p) => p.slug === body.slug))
        throw fail(409, 'A page already uses this address.');
      const publishedPaths =
        JSON.parse(select.get('site:website')?.value || '{}').pages || {};
      for (const [key, options] of Object.entries(publishedPaths)) {
        if (
          key !== body.slug &&
          (options.path === body.slug || options.redirects?.includes(body.slug))
        )
          throw fail(
            409,
            'This address is used by a page or redirect. Choose another address.',
          );
      }
      const source = body.source;
      let copiedLayout, sourceCopy;
      if (source !== undefined) {
        if (
          typeof source !== 'string' ||
          !Object.hasOwn(project.defaults(), 'layout:' + source) ||
          parseRemovedPages(select.get(REMOVED_PAGES)?.value || '[]').includes(
            source,
          )
        )
          throw fail(404, 'The page to duplicate does not exist.');
        const sourceRow = select.get('layout:' + source);
        if (
          body.sourceVersion !== undefined &&
          body.sourceVersion !== (sourceRow?.version || 0)
        )
          throw fail(409, 'This page changed. Reload it before duplicating.');
        copiedLayout = parseLayout(
          sourceRow?.value ?? project.defaults()['layout:' + source],
        );
        if (!copiedLayout)
          throw fail(
            422,
            'The source layout could not be read. No copy was created.',
          );
        sourceCopy = list.find((p) => p.slug === source);
      }
      const sourcePage =
        sourceCopy?.sourcePage ||
        (source &&
        templates[project.templateId]?.pages.some((p) => p.slug === source)
          ? source
          : undefined);
      const page = {
        slug: body.slug,
        title: body.title.trim(),
        ...(sourcePage
          ? {
              sourcePage,
              sourceTemplate: sourceCopy?.sourceTemplate || project.templateId,
            }
          : {}),
      };
      const value = JSON.stringify([...list, page]);
      if (previous) update.run(value, author, CUSTOM_PAGES, previous.version);
      else insert.run(CUSTOM_PAGES, value, author);
      const fields = customDefaults(JSON.stringify([page]));
      if (!copiedLayout && project.templateId === 'blank') {
        const key = 'layout:' + page.slug;
        fields[key] = JSON.stringify({
          ...JSON.parse(fields[key]),
          sidebar: false,
        });
      }
      if (copiedLayout) {
        fields['layout:' + page.slug] = JSON.stringify(copiedLayout);
        const defaults = project.defaults();
        for (const [key, value] of Object.entries(defaults)) {
          if (key.startsWith(source + ':') && key !== source + ':title')
            fields[page.slug + key.slice(source.length)] =
              select.get(key)?.value ?? value;
        }
        for (const key of Object.keys(copyFieldDefaults(page))) {
          const original = key.slice(('copy:' + page.slug + ':').length);
          const from = sourceCopy?.sourcePage
            ? copyFieldId(source, original)
            : original;
          fields[key] =
            select.get(from)?.value ?? defaults[from] ?? fields[key];
        }
      }
      // A page recreated at a deleted address starts fresh.
      for (const [id, value] of Object.entries(fields)) {
        project.erase.run(id);
        insert.run(
          id,
          id.startsWith('layout:') && !copiedLayout
            ? withSharedChrome(project, value)
            : value,
          author,
        );
      }
      const ids = [CUSTOM_PAGES, ...Object.keys(fields)];
      const config = select.get('site:website');
      if (!config?.value) {
        const prefs = {
          pages: Object.fromEntries(
            [...project.allCorePages, ...list]
              .filter((p) =>
                /(?:^|-)(?:backup|test|scratch)(?:-|$)/i.test(p.slug),
              )
              .map((p) => [p.slug, { draft: true }]),
          ),
        };
        if (config)
          update.run(
            JSON.stringify(prefs),
            author,
            'site:website',
            config.version,
          );
        else insert.run('site:website', JSON.stringify(prefs), author);
        ids.push('site:website');
      }
      if (body.menuTarget !== undefined) {
        const previous = select.get('site:menu');
        const menu = project.menuAt(previous?.version ?? 0);
        let target = body.menuTarget;
        if (target === '__new__' && !menu.groups.length) {
          target = newGroupId(menu);
          menu.groups.push({ id: target, label: 'Menu', pages: [] });
        }
        if (target !== '__none__' && !menu.groups.some((g) => g.id === target))
          throw fail(409, 'That menu changed. Choose a group again.');
        const next = movePage(
          menu,
          body.slug,
          target === '__none__' ? null : target,
        );
        const value = JSON.stringify(next);
        if (!validMenu(next) || value.length > 24000)
          throw fail(400, 'This menu is full. Choose a different group.');
        if (previous) update.run(value, author, 'site:menu', previous.version);
        else insert.run('site:menu', value, author);
        ids.push('site:menu');
      }
      pageDesign(project, body.slug, source, ids, author);
      return {
        page: customWikiPage(page),
        ids,
        rows: ids.map((id) => ({ id, ...select.get(id) })),
      };
    });
  }
  // Removes links that now point nowhere, so later saves of other pages and
  // the header keep validating.
  function dropBrokenLinks(project, author, ids, removed) {
    const { rows, update } = project;
    const destinations = project.destinations();
    for (const row of rows.all()) {
      let next;
      if (row.id.startsWith('layout:')) {
        const layout = JSON.parse(row.value);
        next = {
          ...layout,
          nodes: layout.nodes.map((n) => {
            const node = { ...n };
            // Buttons stay as plain labels once their destination is gone.
            if (brokenLink(node.linkTo, destinations)) delete node.linkTo;
            if (brokenLink(node.objectLink, destinations)) delete node.objectLink;
            if (node.links)
              node.links = Object.fromEntries(
                Object.entries(node.links).filter(
                  ([, href]) => !brokenLink(href, destinations),
                ),
              );
            return node;
          }),
        };
      } else if (row.id === DESIGN && row.value) {
        next = JSON.parse(row.value);
        for (const item of [
          ...next.rules,
          ...next.components.flatMap((c) => c.blocks),
          ...next.placements.flatMap((p) => Object.values(p.overrides || {})),
        ]) {
          if (item.navigation)
            item.navigation = item.navigation.filter((entry) => {
              if (!entry.links) return !brokenLink(entry.href, destinations);
              entry.links = entry.links.filter(
                (l) => !brokenLink(l.href, destinations),
              );
              return entry.links.length > 0;
            });
          if (item.footerLinks)
            item.footerLinks = item.footerLinks.filter(
              (l) => !brokenLink(l.href, destinations),
            );
          if (brokenLink(item.href, destinations)) item.href = '';
          if (brokenLink(item.objectLink, destinations)) item.objectLink = '';
          if (brokenLink(item.groupLink, destinations)) item.groupLink = '';
        }
        validateDesign(next);
      } else if (row.id === 'site:website' && row.value && removed) {
        next = JSON.parse(row.value);
        const opt = next.pages?.[removed];
        const paths = new Set(
          [removed, opt?.path, ...(opt?.redirects || [])]
            .filter(Boolean)
            .map((s) => '/' + s),
        );
        if (next.pages) delete next.pages[removed];
        if (next.form?.page === removed) delete next.form;
        if (next.collections)
          next.collections = next.collections.filter((c) => c.page !== removed);
        if (next.footerLinks)
          next.footerLinks = next.footerLinks.filter(
            (l) => !paths.has(l.href.split(/[?#]/)[0].replace(/\/$/, '')),
          );
      } else if (row.id === 'site:header') {
        const header = JSON.parse(row.value);
        next = {
          ...header,
          ...(brokenLink(header.brandHref, destinations)
            ? { brandHref: '/' }
            : {}),
          ...(Array.isArray(header.links)
            ? {
                links: header.links.filter(
                  (link) => !brokenLink(link.href, destinations),
                ),
              }
            : {}),
        };
      } else continue;
      const value = JSON.stringify(next);
      if (value !== JSON.stringify(JSON.parse(row.value))) {
        if (row.id === DESIGN) remember?.(project, row);
        update.run(value, author, row.id, row.version);
        if (!ids.includes(row.id)) ids.push(row.id);
      }
    }
  }
  const rowsFor = (project, ids) =>
    ids.map((id) => ({
      id,
      ...(project.select.get(id) || {
        value: project.defaults()[id] ?? '',
        version: 0,
        author: '',
      }),
    }));
  function writeRemoved(project, next, author) {
    const previous = project.select.get(REMOVED_PAGES);
    const value = JSON.stringify(next);
    if (previous)
      project.update.run(value, author, REMOVED_PAGES, previous.version);
    else project.insert.run(REMOVED_PAGES, value, author);
  }
  // Trash stays private to this project and never enters public snapshots.
  function impact(project, slug) {
    const references = [],
      customHtml = new Set();
    const config = JSON.parse(
      project.select.get('site:website')?.value || '{}',
    );
    const opt = config.pages?.[slug];
    const paths = new Set(
      [slug, opt?.path, ...(opt?.redirects || [])]
        .filter(Boolean)
        .map((s) => '/' + s),
    );
    if (config.form?.page === slug) references.push('site:website');
    for (const c of config.collections || [])
      if (c.page === slug) references.push('site:website');
    for (const row of project.rows.all()) {
      if (
        !row.id.startsWith('layout:') &&
        ![DESIGN, 'site:header', 'site:website'].includes(row.id)
      )
        continue;
      if (row.id === 'layout:' + slug || !row.value) continue;
      const scan = (v) => {
        if (!v || typeof v !== 'object') return;
        for (const [key, item] of Object.entries(v)) {
          if (
            typeof item === 'string' &&
            ['html', 'markup', 'customHtml'].includes(key)
          ) {
            for (const [, href] of item.matchAll(
              /<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["']/gi,
            ))
              if (href.split(/[?#]/)[0].replace(/\/$/, '') === '/' + slug)
                customHtml.add(row.id);
          }
          if (
            ['linkTo', 'href', 'brandHref', 'objectLink', 'groupLink'].includes(key) &&
            typeof item === 'string' &&
            paths.has(item.split(/[?#]/)[0].replace(/\/$/, ''))
          )
            references.push(row.id);
          else if (key === 'links' && item && !Array.isArray(item))
            Object.values(item).forEach((href) => scan({ href }));
          else if (typeof item === 'object') scan(item);
        }
      };
      scan(JSON.parse(row.value));
    }
    return {
      count: references.length,
      locations: [...new Set(references)],
      customHtml: [...customHtml],
    };
  }
  function deletePage(project, slug, author) {
    const { select, update, erase, rows } = project;
    return transaction(db, () => {
      const before = new Map(rows.all().map((r) => [r.id, r.value]));
      const previous = select.get(CUSTOM_PAGES),
        list = parseCustomPages(previous?.value || '[]'),
        page = list.find((p) => p.slug === slug);
      const ids = [];
      if (page && previous) {
        update.run(
          JSON.stringify(list.filter((p) => p.slug !== slug)),
          author,
          CUSTOM_PAGES,
          previous.version,
        );
        const removed = Object.keys(customDefaults(JSON.stringify([page])));
        for (const id of removed) erase.run(id);
        ids.push(CUSTOM_PAGES, ...removed);
      } else if (
        project.templateId &&
        slug !== 'home' &&
        project.corePages.some((p) => p.slug === slug)
      ) {
        writeRemoved(project, [...project.removedPages(), slug], author);
        const saved = rows
          .all()
          .map((row) => row.id)
          .filter(
            (id) =>
              id === 'layout:' + slug ||
              id === slug + ':title' ||
              id === slug + ':summary' ||
              id.startsWith('template:' + slug + ':'),
          );
        for (const id of saved) erase.run(id);
        ids.push(REMOVED_PAGES, ...saved);
      } else
        throw fail(
          404,
          slug === 'home'
            ? 'The home page cannot be deleted.'
            : 'This page no longer exists.',
        );
      pageDesign(project, slug, undefined, ids, author);
      dropBrokenLinks(project, author, ids, slug);
      const entries = [];
      for (const id of new Set(ids)) {
        if (id === CUSTOM_PAGES || id === REMOVED_PAGES || !before.has(id))
          continue;
        const after = select.get(id)?.value;
        if (before.get(id) !== after)
          entries.push({ id, value: before.get(id), after });
      }
      const title =
        page?.title ||
        before.get(slug + ':title') ||
        project.allCorePages.find((x) => x.slug === slug)?.title ||
        slug;
      db.prepare('INSERT INTO page_trash VALUES(?,?,?,?,?)').run(
        project.id,
        slug,
        Date.now(),
        title,
        packHistory(JSON.stringify({ page, entries })),
      );
      return { ids, rows: rowsFor(project, ids) };
    });
  }
  function restorePage(project, slug, author, saved = true) {
    return transaction(db, () => {
      const removed = project.removedPages();
      const record = db
        .prepare(
          'SELECT * FROM page_trash WHERE project=? AND slug=? ORDER BY saved DESC LIMIT 1',
        )
        .get(project.id, slug);
      const backup = record && JSON.parse(unpackHistory(record.payload));
      if (backup && (saved || backup.page)) {
        const list = parseCustomPages(project.registry());
        if (
          list.some((p) => p.slug === slug) ||
          (!backup.page && !removed.includes(slug))
        )
          throw fail(
            409,
            'This address is in use. The existing page has been kept.',
          );
        const ids = [];
        if (backup.page) {
          if (list.length >= 50)
            throw fail(409, 'This workspace supports 50 custom pages.');
          const previous = project.select.get(CUSTOM_PAGES);
          const value = JSON.stringify([...list, backup.page]);
          if (previous)
            project.update.run(value, author, CUSTOM_PAGES, previous.version);
          else project.insert.run(CUSTOM_PAGES, value, author);
          ids.push(CUSTOM_PAGES);
        } else {
          writeRemoved(
            project,
            removed.filter((x) => x !== slug),
            author,
          );
          ids.push(REMOVED_PAGES);
        }
        for (const { id, value, after } of backup.entries) {
          const current = project.select.get(id);
          if (after !== undefined && !current) continue;
          let next = value;
          if (after !== undefined && current.value !== after) {
            next = JSON.stringify(
              mergeSnapshot(
                JSON.parse(after),
                JSON.parse(current.value),
                JSON.parse(value),
                [],
                id,
                true,
              ),
            );
          }
          if (id === 'layout:' + slug) next = withSharedChrome(project, next);
          if (id === DESIGN) {
            validateDesign(JSON.parse(next));
            if (current) remember?.(project, current);
          }
          if (current) project.update.run(next, author, id, current.version);
          else project.insert.run(id, next, author);
          ids.push(id);
        }
        dropBrokenLinks(project, author, ids);
        db.prepare(
          'DELETE FROM page_trash WHERE project=? AND slug=? AND saved=?',
        ).run(project.id, slug, record.saved);
        return { ids, rows: rowsFor(project, ids) };
      }
      if (!removed.includes(slug))
        throw fail(404, 'This template page is not deleted.');
      if (parseCustomPages(project.registry()).some((p) => p.slug === slug))
        throw fail(409, 'A page you created now uses this address.');
      if (record)
        db.prepare(
          'DELETE FROM page_trash WHERE project=? AND slug=? AND saved=?',
        ).run(project.id, slug, record.saved);
      writeRemoved(
        project,
        removed.filter((s) => s !== slug),
        author,
      );
      const layoutId = 'layout:' + slug;
      const ids = [REMOVED_PAGES];
      if (!project.select.get(layoutId)) {
        project.insert.run(
          layoutId,
          withSharedChrome(project, project.defaults()[layoutId]),
          author,
        );
        ids.push(layoutId);
      }
      return { ids, rows: rowsFor(project, ids) };
    });
  }

  return { projectContext, createCustomPage, deletePage, restorePage, impact };
}
