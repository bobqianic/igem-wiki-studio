import { mediaTypes, templates, sponsorLayers } from './shared.mjs';
import { exportMedia } from './export-media.mjs';

// The catalogue holds project membership and editable labels. Never enumerate
// the shared upload folder or delete bytes used by revisions and other sites.
export function createMediaLibrary(db, fail) {
  db.exec(`CREATE TABLE IF NOT EXISTS studio_media (
    project_id TEXT NOT NULL, url TEXT NOT NULL, name TEXT NOT NULL,
    alt TEXT NOT NULL DEFAULT '', folder TEXT NOT NULL DEFAULT '',
    archived INTEGER NOT NULL DEFAULT 0, bytes INTEGER NOT NULL DEFAULT 0,
    created INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY(project_id,url))`);
  const add = db.prepare(
    'INSERT OR IGNORE INTO studio_media(project_id,url,name,bytes,created) VALUES(?,?,?,?,?)',
  );
  const rows = db.prepare(
    'SELECT url,name,alt,folder,archived,bytes,created,version FROM studio_media WHERE project_id=? ORDER BY created DESC',
  );
  function record(project, key, name, size) {
    if (project && /^[a-f0-9-]{36}\.[a-z0-9]+$/i.test(key))
      add.run(
        project,
        '/api/media/' + key,
        name.slice(0, 180),
        size,
        Date.now(),
      );
  }
  function list(id, values) {
    const items = new Map(
      rows
        .all(id)
        .map((row) => [
          row.url,
          { ...row, archived: !!row.archived, fields: [] },
        ]),
    );
    function include(url, field) {
      const ext = url.split('.').pop().toLowerCase();
      if (!mediaTypes[ext] && ext !== 'svg') return;
      let item = items.get(url);
      if (!item) {
        item = {
          url,
          name: url.split('/').pop(),
          alt: '',
          folder: '',
          bytes: 0,
          created: 0,
          archived: false,
          version: 0,
          fields: [],
        };
        items.set(url, item);
      }
      if (!item.fields.includes(field)) item.fields.push(field);
    }
    // Existing and cross-project pasted references are discovered on read.
    for (const [key, text] of Object.entries(values)) {
      if (!/^(layout|site|template|copy|wiki):/.test(key)) continue;
      for (const [url] of text.matchAll(
        /\/api\/media\/[a-f0-9-]{36}\.[a-z0-9]+|\/templates\/(?:[\w.-]+\/)*[\w.-]+\.(?:png|webp|gif|jpe?g|svg)/gi,
      ))
        if (!url.includes('..')) include(url, key);
    }
    const locations = new Map();
    const visible = exportMedia(
      values,
      templates[values['site:template']],
      sponsorLayers,
      locations,
    );
    for (const [url, kind] of visible) {
      if (
        !/^\/templates\/(?:[\w.-]+\/)*[\w.-]+\.(png|jpe?g|webp|gif|svg)$/i.test(
          url,
        ) ||
        url.includes('..') ||
        kind !== 'image'
      )
        continue;
      for (const loc of locations.get(url) || [])
        include(url, loc.page ? 'layout:' + loc.page : 'site:template');
    }
    return [...items.values()].map((item) => {
      const type =
        mediaTypes[item.url.split('.').pop().toLowerCase()] || 'image/svg+xml';
      return {
        ...item,
        type,
        kind:
          type === 'application/pdf'
            ? 'pdf'
            : type.startsWith('model/')
              ? 'model'
              : type.split('/')[0],
        published: visible.has(item.url),
      };
    });
  }
  const update = db.prepare(
    'UPDATE studio_media SET name=?,alt=?,folder=?,archived=?,version=version+1 WHERE project_id=? AND url=? AND version=?',
  );
  function edit(id, values, body) {
    const item = list(id, values).find((i) => i.url === body?.url);
    if (!item) throw fail(404, 'File not found in this project.');
    const { name, alt, folder, archived, version } = body;
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 180 ||
      typeof alt !== 'string' ||
      alt.length > 1000 ||
      typeof folder !== 'string' ||
      folder.length > 80 ||
      typeof archived !== 'boolean'
    )
      throw fail(400, 'Check the file name, description and folder.');
    if (item.version !== version)
      throw fail(
        409,
        'Someone updated this file. Reopen the library to see their changes.',
      );
    if (!version) add.run(id, item.url, item.name, 0, Date.now());
    if (
      !update.run(
        name.trim(),
        alt.trim(),
        folder.trim(),
        +archived,
        id,
        item.url,
        version || 1,
      ).changes
    )
      throw fail(409, 'File details changed. Reopen the library.');
    return list(id, values);
  }
  return { record, list, edit };
}
