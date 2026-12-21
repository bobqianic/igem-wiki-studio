import { googleCatalog } from './google-catalog.mjs';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { libraryDefaults, uploadedId, fontFile } from './shared.mjs';

const types = {
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  woff2: 'font/woff2',
};
const maxBytes = 8 * 1024 * 1024;
const invalid = (message, status = 400) =>
  Object.assign(new Error(message), { status });

// Accept only single-face sfnt/WOFF containers. Never trust a supplied
// filename, MIME type or client-provided storage path.
function detect(bytes) {
  if (bytes.length < 48) return;
  const magic = bytes.readUInt32BE(0);
  const tag = bytes.toString('latin1', 0, 4);
  if (tag === 'wOFF' || tag === 'wOF2') {
    const count = bytes.readUInt16BE(12);
    if (
      bytes.readUInt32BE(8) !== bytes.length ||
      count === 0 ||
      count > 4096 ||
      bytes.readUInt16BE(14) !== 0 ||
      bytes.readUInt32BE(16) > 64 * 1024 * 1024 ||
      ![0x00010000, 0x4f54544f, 0x74727565].includes(bytes.readUInt32BE(4))
    )
      return;
    if (tag === 'wOF2')
      return bytes.readUInt32BE(20) > 0 &&
        bytes.readUInt32BE(20) + 48 <= bytes.length
        ? 'woff2'
        : undefined;
    if (44 + count * 20 > bytes.length) return;
    for (let i = 44; i < 44 + count * 20; i += 20) {
      if (bytes.readUInt32BE(i + 4) + bytes.readUInt32BE(i + 8) > bytes.length)
        return;
    }
    return 'woff';
  }
  if (magic !== 0x00010000 && tag !== 'OTTO' && tag !== 'true') return;
  const count = bytes.readUInt16BE(4),
    tables = new Set();
  if (count > 4096 || 12 + count * 16 > bytes.length) return;
  for (let i = 12; i < 12 + count * 16; i += 16) {
    if (bytes.readUInt32BE(i + 8) + bytes.readUInt32BE(i + 12) > bytes.length)
      return;
    tables.add(bytes.toString('latin1', i, i + 4));
  }
  if (['head', 'cmap', 'maxp', 'name'].every((table) => tables.has(table)))
    return tag === 'OTTO' ? 'otf' : 'ttf';
}

export function createFontLibrary(db, dataDir) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS workspace_fonts (id TEXT PRIMARY KEY, label TEXT, hidden INTEGER NOT NULL DEFAULT 0, pinned INTEGER NOT NULL DEFAULT 0)',
  );
  const google = googleCatalog(db, detect);
  db.exec(
    'CREATE TABLE IF NOT EXISTS google_families (id TEXT PRIMARY KEY, category TEXT, faces TEXT, license TEXT); CREATE TABLE IF NOT EXISTS google_font_files (key TEXT PRIMARY KEY)',
  );
  const hasFile = db.prepare('SELECT 1 FROM google_font_files WHERE key=?');
  const builtin = new Map(libraryDefaults.map((f) => [f.id, f.label]));
  const lookup = db.prepare('SELECT * FROM workspace_fonts WHERE id=?');
  function list() {
    return db
      .prepare(
        'SELECT w.*,g.category,g.faces FROM workspace_fonts w LEFT JOIN google_families g ON w.id=g.id ORDER BY w.rowid',
      )
      .all()
      .map(({ id, label, hidden, pinned, category, faces }) => ({
        ...(faces ? { category, faces: JSON.parse(faces) } : {}),
        id,
        label,
        hidden: !!hidden,
        pinned: !!pinned,
      }));
  }
  function name(input, id) {
    const label =
      typeof input === 'string' ? input.normalize('NFC').trim() : '';
    if (!label || label.length > 64 || /[<>\x00-\x1f]/.test(label))
      throw invalid('Enter a font name of up to 64 characters.');
    const used = [...builtin, ...list().map((row) => [row.id, row.label])].some(
      ([key, text]) =>
        key !== id && text?.toLowerCase() === label.toLowerCase(),
    );
    if (used) throw invalid('That font name is already in use.', 409);
    return label;
  }
  async function upload(req, label) {
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxBytes) throw invalid('Choose a font under 8 MB.', 413);
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    const ext = detect(bytes);
    if (!ext) throw invalid('Choose a valid TTF, OTF, WOFF or WOFF2 font.');
    const id =
      'studio-' + createHash('sha256').update(bytes).digest('hex') + '-' + ext;
    const exists = lookup.get(id);
    if (exists)
      throw invalid(
        'This file is already in the library as ' + exists.label + '.',
        409,
      );
    const filename = path.join(dataDir, 'media', fontFile(id));
    name(label, id);
    await writeFile(filename, bytes, { flag: 'wx' }).catch((e) => {
      if (e.code !== 'EEXIST') throw e;
    });
    if (lookup.get(id)) throw invalid('This font was already added.', 409);
    db.prepare('INSERT INTO workspace_fonts(id,label) VALUES (?,?)').run(
      id,
      name(label, id),
    );
    return list();
  }
  function edit(patch) {
    const id = patch?.id;
    if (typeof id !== 'string' || (!builtin.has(id) && !lookup.get(id)))
      throw invalid('Unknown font.', 404);
    const key = patch.action;
    if (key === 'rename' && uploadedId.test(id)) {
      db.prepare('UPDATE workspace_fonts SET label=? WHERE id=?').run(
        name(patch.label, id),
        id,
      );
    } else if (
      ['hidden', 'pinned'].includes(key) &&
      typeof patch.value === 'boolean'
    ) {
      db.prepare('INSERT OR IGNORE INTO workspace_fonts(id) VALUES (?)').run(
        id,
      );
      db.prepare('UPDATE workspace_fonts SET ' + key + '=? WHERE id=?').run(
        Number(patch.value),
        id,
      );
    } else throw invalid('Invalid font setting.');
    return list();
  }
  // Publishing reads only immutable, installed files used in this project.
  function used(values) {
    const ids = new Set();
    for (const [key, text] of Object.entries(values)) {
      if (
        !['site:design', 'site:header'].includes(key) &&
        !key.startsWith('layout:') &&
        !key.startsWith('css:')
      )
        continue;
      for (const [id] of String(text).matchAll(/\bgf-[a-f0-9]{64}\b/g))
        ids.add(id);
    }
    const get = db.prepare('SELECT * FROM google_families WHERE id=?');
    return [...ids].map((id) => {
      const row = get.get(id);
      if (!row)
        throw invalid(
          'A referenced Google font is missing. Add it back or replace it before export.',
          422,
        );
      return { id, faces: JSON.parse(row.faces), license: row.license };
    });
  }
  async function install(family) {
    name(family, '');
    await google.install(family, async (id, info, files) => {
      for (const [key, data] of files) {
        await writeFile(path.join(dataDir, 'media', key), data, {
          flag: 'wx',
        }).catch((e) => {
          if (e.code !== 'EEXIST') throw e;
        });
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        name(info.label, '');
        db.prepare('INSERT INTO workspace_fonts (id,label) VALUES(?,?)').run(
          id,
          info.label,
        );
        db.prepare('INSERT INTO google_families VALUES(?,?,?,?)').run(
          id,
          info.category,
          JSON.stringify(info.faces),
          info.license,
        );
        const add = db.prepare(
          'INSERT OR IGNORE INTO google_font_files VALUES(?)',
        );
        for (const key of files.keys()) add.run(key);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    });
    return list();
  }
  async function preview(family) {
    const { data, ext } = await google.preview(family);
    return { data, type: types[ext] };
  }
  function mediaType(key) {
    const match = /^([a-f0-9]{64})\.(woff2?|otf|ttf)$/.exec(key);
    if (
      match &&
      (hasFile.get(key) || lookup.get('studio-' + match[1] + '-' + match[2]))
    )
      return types[match[2]];
  }
  return {
    list,
    upload,
    edit,
    mediaType,
    catalog: google.catalog,
    install,
    preview,
    used,
  };
}
