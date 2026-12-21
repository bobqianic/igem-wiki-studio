import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, stat, statfs, readFile } from 'node:fs/promises';
import path from 'node:path';
import { downloadExternalAsset } from '../export-remote-assets.mjs';
import { runNativeImage } from '../image-native-process.mjs';
import { matchesMedia, mediaTypes, importVector } from '../shared.mjs';

const limit = 25 * 1024 * 1024;
const active = new Set();
const cacheTable =
  'CREATE TABLE IF NOT EXISTS mcp_imports (project TEXT, scope TEXT, digest TEXT, id TEXT, PRIMARY KEY(project,scope,digest))';
export const nativeMedia = new Set(['image', 'video', 'audio', 'model', 'pdf']);
export function checkSource(src, fail) {
  let u;
  try {
    if (typeof src === 'string' && src.length <= 2048) u = new URL(src);
  } catch {}
  if (!u || u.protocol !== 'https:' || u.username || u.password || u.port)
    throw fail(
      400,
      'Use a public HTTPS file URL without credentials or a custom port.',
    );
  u.hash = '';
  return u;
}

// Use the same approval, reservation, signature and catalogue paths as a client
// upload. Download destinations and conversion output stay outside served media.
export function mediaImporter({
  db,
  dataDir,
  environment,
  fail,
  uploads,
  download = downloadExternalAsset,
}) {
  db.exec(cacheTable);
  const lookup = db.prepare(
    'SELECT id FROM mcp_imports WHERE project=? AND scope=? AND digest=?',
  );
  const remember = db.prepare(
    'INSERT OR REPLACE INTO mcp_imports VALUES (?,?,?,?)',
  );
  const root = path.join(dataDir, 'mcp-uploads');
  async function one(src, link, page, guard, budget, onVector) {
    const url = checkSource(src, fail);
    const disk = await statfs(root);
    if (
      disk.bavail * disk.bsize <
      Number(environment.MEDIA_MIN_FREE_MIB || 256) * 1048576 + 3 * limit
    )
      throw fail(507, 'Insufficient free space for a media import.');
    const dir = await mkdtemp(path.join(root, 'remote-'));
    let session;
    try {
      guard();
      let file;
      try {
        const downloaded = await download(url.href, dir, {
          maxBytes: Math.min(limit, budget.remaining),
          timeoutMs: 25000,
          mediaImport: true,
        });
        file = downloaded.file;
        budget.remaining -= downloaded.size;
      } catch (err) {
        const reason = err.message
          .split(': ')
          .slice(1)
          .join(': ')
          .split(' Upload the original')[0];
        throw fail(
          422,
          'Cannot import ' +
            url.hostname +
            '. ' +
            (reason || 'Check the public file URL.'),
        );
      }
      guard();
      let ext = path.extname(file).slice(1);
      let convertedFrom;
      // Keep the library's safe display copy, and pass validated geometry only
      // to the canvas creation call that requested it. Never return raw XML.
      if (onVector && ext === 'svg' && (await stat(file)).size <= 128000) {
        const source = (await readFile(file, 'utf8'))
          .trim()
          .replace(/^<\?xml[^>]*\?>\s*/i, '');
        let vector;
        try {
          vector = importVector(source);
        } catch {
          /* Static preview only. */
        }
        if (vector) onVector(src, vector);
      }
      if (ext === 'svg' || ext === 'avif') {
        const output = path.join(dir, 'converted.webp');
        try {
          await runNativeImage(file, {
            importOutput: output,
            timeoutMs: 18000,
          });
        } catch {
          throw fail(
            422,
            'Cannot convert this ' +
              ext.toUpperCase() +
              '. Use a standalone still image up to 40 megapixels.',
          );
        }
        file = output;
        convertedFrom = ext;
        ext = 'webp';
      }
      const size = (await stat(file)).size;
      if (size < 16 || size > limit || !Object.hasOwn(mediaTypes, ext))
        throw fail(
          413,
          'Unsupported media or size outside 16 bytes to 25 MiB.',
        );
      const hash = createHash('sha256');
      let first = true;
      for await (const chunk of createReadStream(file)) {
        if (first && !matchesMedia(ext, chunk))
          throw fail(422, 'Media bytes do not match the file type.');
        first = false;
        hash.update(chunk);
      }
      const scope = link.page ? 'page:' + page : 'project';
      const key = [link.project_id, scope, ext + ':' + hash.digest('hex')];
      const previous = lookup.get(...key);
      const type = mediaTypes[ext];
      const kind =
        ext === 'pdf' ? 'pdf' : ext === 'glb' ? 'model' : type.split('/')[0];
      const receipt = {
        size,
        type,
        kind,
        ...(convertedFrom ? { convertedFrom } : {}),
      };
      const name =
        (path
          .basename(url.pathname)
          .replace(/\.[^.]*$/, '')
          .replace(/[^\p{L}\p{N}._ -]/gu, '-')
          .slice(0, 165) || 'Imported') +
        '.' +
        ext;
      if (previous) {
        const filename = previous.id + '.' + ext;
        const saved = await stat(path.join(dataDir, 'media', filename)).catch(
          () => null,
        );
        if (saved?.size === size)
          return {
            ...receipt,
            name,
            url: '/api/media/' + filename,
            reused: true,
          };
      }
      guard();
      session = await uploads.start(link, page, { name, size });
      let offset = 0,
        result;
      for await (const chunk of createReadStream(file, {
        highWaterMark: session.chunkBytes,
      })) {
        guard();
        result = await uploads.append(
          link,
          page,
          {
            uploadId: session.uploadId,
            offset,
            base64: chunk.toString('base64'),
          },
          guard,
        );
        offset += chunk.length;
      }
      if (!result?.complete) throw fail(422, 'Incomplete media import.');
      remember.run(...key, session.uploadId);
      return { ...receipt, name, url: result.url, reused: false };
    } catch (error) {
      if (session)
        await uploads.cancel(link, page, session.uploadId).catch(() => {});
      throw error;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  return async (sources, link, page, guard, onVector) => {
    if (!Array.isArray(sources) || sources.length < 1 || sources.length > 32)
      throw fail(400, 'Provide 1 to 32 media URLs.');
    sources.forEach((s) => checkSource(s, fail));
    const lock = link.project_id + ':' + (link.page || '*');
    if (active.has(lock) || active.size >= 3)
      throw fail(429, 'A media import is busy. Retry shortly.');
    active.add(lock);
    try {
      const budget = { remaining: 100 * 1024 * 1024 };
      const items = [];
      for (const src of new Set(sources)) {
        if (budget.remaining < 16)
          throw fail(413, 'Split imports into batches below 100 MiB.');
        guard();
        const item = await one(src, link, page, guard, budget, onVector);
        items.push({ source: src, ...item });
      }
      guard();
      return items;
    } finally {
      active.delete(lock);
    }
  };
}

// Rewrite only resource-bearing markup and CSS. A link to another website,
// visible text, JavaScript, and embeds are not files to download.
export function collectMedia(elements) {
  const refs = new Set();
  const remote = /^https:\/\//i;
  const cssImages = (css, mapper) =>
    css.replace(
      /\/\*[\s\S]*?\*\/|(url\(\s*["']?)(https:\/\/[^'")\s]+)(["']?\s*\))/gi,
      (match, start, url, end) =>
        !url || /\.(?:woff2?|ttf|otf|eot|css|m?js)(?:[?#]|$)/i.test(url)
          ? match
          : start + mapper(url) + end,
    );
  function replace(value, field, mapper) {
    if (field === 'src') return remote.test(value) ? mapper(value) : value;
    if (field === 'css') return cssImages(value, mapper);
    // Preserve unmodified markup byte for byte. Only match complete attributes
    // (including ones we skip), so strings in alt/title cannot request files.
    const resource = (url) => mapper(url.replace(/&amp;/gi, '&'));
    return value.replace(
      /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>|<([a-z][\w:-]*)\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi,
      (tag, element) => {
        if (!element)
          return /^<style\b/i.test(tag) ? cssImages(tag, resource) : tag;
        const media = /^(?:img|source|video|audio)$/i.test(element);
        return tag.replace(
          /(\s+)([\w:-]+)(\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g,
          (whole, ws, key, eq, dq, sq, bare) => {
            const raw = dq ?? sq ?? bare,
              quote = dq !== undefined ? '"' : sq !== undefined ? "'" : '';
            let next = raw;
            if (/^style$/i.test(key)) next = cssImages(raw, resource);
            else if (media && /^srcset$/i.test(key))
              next = raw.replace(/https:\/\/[^\s,]+/gi, resource);
            else if (
              ((media && /^(src|poster)$/i.test(key)) ||
                (/^image$/i.test(element) && /^(?:xlink:)?href$/i.test(key))) &&
              remote.test(raw.trim())
            )
              next = resource(raw.trim());
            return next === raw ? whole : ws + key + eq + quote + next + quote;
          },
        );
      },
    );
  }
  function visit(mapper, write) {
    for (const n of elements) {
      const fields = nativeMedia.has(n.kind)
        ? ['src']
        : n.kind === 'html'
          ? ['html', 'css']
          : [];
      for (const field of fields) {
        if (!n[field] || typeof n[field] !== 'string') continue;
        const value = replace(n[field], field, mapper);
        if (write) n[field] = value;
      }
    }
  }
  visit((url) => {
    refs.add(url);
    return url;
  }, false);
  return {
    sources: [...refs],
    apply(items, fail) {
      const byURL = new Map(items.map((i) => [i.source, i]));
      for (const n of elements)
        if (
          nativeMedia.has(n.kind) &&
          byURL.has(n.src) &&
          byURL.get(n.src).kind !== n.kind
        )
          throw fail(
            422,
            'Imported file is not a ' + n.kind + '. Check the source URL.',
          );
      visit((url) => byURL.get(url)?.url || url, true);
    },
  };
}
