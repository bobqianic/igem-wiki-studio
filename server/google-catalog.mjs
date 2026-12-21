import { createHash } from 'node:crypto';
import { prepareGoogleFonts } from './google-fonts.mjs';

const fail = (status, message) => Object.assign(new Error(message), { status });
const sha = (data) => createHash('sha256').update(data).digest('hex');
const metadata = 'https://fonts.google.com/metadata/fonts';
const formats = {
  ttf: 'truetype',
  otf: 'opentype',
  woff: 'woff',
  woff2: 'woff2',
};
const day = 86400000;

async function bytes(url, limit) {
  const r = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(16000),
  });
  if (!r.ok || Number(r.headers.get('content-length')) > limit)
    throw Error('Font service unavailable.');
  const parts = [];
  let size = 0;
  for await (const chunk of r.body) {
    size += chunk.length;
    if (size > limit) throw Error('Font response too large.');
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}

function parseCatalog(raw) {
  const rows = JSON.parse(raw.slice(raw.indexOf('{'))).familyMetadataList;
  const families = [];
  for (const item of rows) {
    if (
      !item.isOpenSource ||
      !/^[a-z0-9][a-z0-9 .'-]{0,63}$/i.test(item.family)
    )
      continue;
    const styles = Object.keys(item.fonts || {}).filter((k) =>
      /^[1-9]00i?$/.test(k),
    );
    if (!styles.length) continue;
    const weight = item.axes?.find((a) => a.tag === 'wght');
    families.push({
      family: item.family,
      category: item.category,
      styles,
      rank: item.popularity,
      ...(weight && Number.isInteger(weight.min) && Number.isInteger(weight.max)
        ? { range: [weight.min, weight.max] }
        : {}),
    });
  }
  if (!families.length) throw Error('Empty Google Fonts catalog.');
  return families.sort(
    (a, b) => a.rank - b.rank || a.family.localeCompare(b.family),
  );
}

function nearest(styles, weight) {
  return [...styles].sort(
    (a, b) => Math.abs(parseInt(a) - weight) - Math.abs(parseInt(b) - weight),
  )[0];
}
function sheet(entry, preview) {
  const { styles, family } = entry;
  const chosen = [];
  for (const italic of [false, true]) {
    const set = styles.filter((s) => s.endsWith('i') === italic);
    if (!set.length) continue;
    const weights = preview
      ? [nearest(set, 400)]
      : [nearest(set, 400), nearest(set, 700)];
    for (const w of new Set(weights))
      chosen.push((italic ? '1,' : '0,') + parseInt(w));
    if (preview) break;
  }
  const url = new URL('https://fonts.googleapis.com/css2');
  url.searchParams.set('family', family + ':ital,wght@' + chosen.join(';'));
  if (preview) url.searchParams.set('text', family + ' Aa Bb 123');
  else url.searchParams.set('display', 'swap');
  return url.href;
}

// Prefer the original variable faces. The CSS service handles static families
// and fonts whose source files use a different layout.
async function variableFiles(entry) {
  if (!entry.range) return;
  const slug = entry.family.toLowerCase().replace(/[^a-z0-9]/g, '');
  const base =
    'https://raw.githubusercontent.com/google/fonts/main/ofl/' + slug + '/';
  const data = (await bytes(base + 'METADATA.pb', 180000)).toString('utf8');
  const files = [...data.matchAll(/fonts\s*\{([^{}]+)\}/g)].map(([, row]) => ({
    name: /filename:\s*"([^"]+)"/.exec(row)?.[1],
    style: /style:\s*"(normal|italic)"/.exec(row)?.[1],
  }));
  const range = entry.range.join(' ');
  if (
    !files.length ||
    files.length > 2 ||
    files.some(
      (f) =>
        !f.style ||
        !f.name ||
        !/^[\w .-]+\[[\w,]*wght[\w,]*\]\.ttf$/.test(f.name),
    )
  )
    return;
  const license = (await bytes(base + 'OFL.txt', 262144)).toString('utf8');
  if (!license.includes('OPEN FONT LICENSE')) return;
  const faces = await Promise.all(
    files.map(async (f) => ({
      data: await bytes(base + encodeURIComponent(f.name), 9900000),
      style: f.style,
      weight: range,
    })),
  );
  return { license, faces };
}

async function staticFiles(entry) {
  const url = sheet(entry, false);
  const { manifest, fonts, licenses } = await prepareGoogleFonts(
    new Map([[url, []]]),
  );
  const faces = [];
  for (const [, css] of manifest.stylesheets[url].matchAll(
    /@font-face\s*\{([^{}]*)\}/gi,
  )) {
    const style = /font-style:\s*(normal|italic)\s*;/i.exec(css)?.[1];
    const weight = /font-weight:\s*(\d{1,4}(?: \d{1,4})?)\s*;/i.exec(css)?.[1];
    const range = /unicode-range:\s*([^;]+);/i.exec(css)?.[1];
    const source = /url\(\s*['"]?([^'"\s)]+)/.exec(css)?.[1];
    const font = fonts.get(source);
    if (
      !font ||
      !style ||
      !weight ||
      (range && !/^[uU+a-fA-F0-9?, -]+$/.test(range))
    )
      throw Error('Invalid Google Fonts style.');
    faces.push({ style, weight, data: font.data, ...(range ? { range } : {}) });
  }
  return {
    faces,
    license: licenses.map((l) => l.data.toString('utf8')).join('\n'),
  };
}

export function googleCatalog(db, detect) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS google_catalog (id INTEGER PRIMARY KEY, saved INTEGER, data TEXT)',
  );
  let cached,
    expires = 0,
    pending;
  const previews = new Map(),
    jobs = new Map();
  async function catalog() {
    if (!cached) {
      const row = db.prepare('SELECT * FROM google_catalog WHERE id=1').get();
      if (row) {
        cached = JSON.parse(row.data);
        expires = row.saved + day;
      }
    }
    if (cached && Date.now() < expires) return cached;
    if (!pending)
      pending = (async () => {
        try {
          const list = parseCatalog(
            (await bytes(metadata, 8 * 1024 * 1024)).toString('utf8'),
          );
          db.prepare('INSERT OR REPLACE INTO google_catalog VALUES(1,?,?)').run(
            Date.now(),
            JSON.stringify(list),
          );
          cached = list;
          expires = Date.now() + day;
          return list;
        } catch {
          if (cached) {
            expires = Date.now() + 60000;
            return cached;
          }
          throw fail(
            502,
            'Google Fonts is unavailable. Check the server connection and try again.',
          );
        }
      })().finally(() => {
        pending = undefined;
      });
    return pending;
  }
  async function find(family) {
    const item = (await catalog()).find((f) => f.family === family);
    if (!item)
      throw fail(400, 'Choose a family from the Google Fonts catalog.');
    return item;
  }
  async function preview(family) {
    const item = await find(family);
    if (previews.has(family)) return previews.get(family);
    if (previews.size >= 80) previews.delete(previews.keys().next().value);
    const work = (async () => {
      const css = (await bytes(sheet(item, true), 262144)).toString('utf8');
      const url =
        /url\(\s*['"]?(https:\/\/fonts\.gstatic\.com\/(?:l\/font\?|s\/)[^'"\s)]+)/.exec(
          css,
        )?.[1];
      if (!url) throw Error();
      const data = await bytes(url, 256 * 1024);
      const ext = detect(data);
      if (!ext) throw Error();
      return { data, ext };
    })().catch(() => {
      previews.delete(family);
      throw fail(502, 'No preview available.');
    });
    previews.set(family, work);
    return work;
  }
  async function install(family, commit) {
    const item = await find(family);
    if (jobs.has(family)) return jobs.get(family);
    if (jobs.size >= 3)
      throw fail(429, 'Other fonts are being added. Please try again shortly.');
    const job = (async () => {
      let result;
      try {
        result =
          (await variableFiles(item).catch(() => undefined)) ||
          (await staticFiles(item));
        if (!result.license.trim() || !result.faces.length) throw Error();
      } catch {
        throw fail(
          502,
          'Could not retrieve this family and its license from Google Fonts. Please try again.',
        );
      }
      const files = new Map();
      const faces = result.faces.map(({ data, ...face }) => {
        const ext = detect(data);
        if (!ext) throw fail(422, 'Google Fonts returned an unreadable font.');
        const key = sha(data) + '.' + ext;
        files.set(key, data);
        return { ...face, key, format: formats[ext] };
      });
      const info = {
        label: family,
        category: item.category,
        faces,
        license: result.license,
      };
      const id = 'gf-' + sha(JSON.stringify(info));
      return commit(id, info, files);
    })().finally(() => jobs.delete(family));
    jobs.set(family, job);
    return job;
  }
  return { catalog, preview, install };
}
