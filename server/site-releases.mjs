import { randomUUID, createHash } from 'node:crypto';
import {
  mkdir,
  writeFile,
  copyFile,
  readFile,
  rm,
  stat,
} from 'node:fs/promises';
import path from 'node:path';
const mime = {
  html: 'text/html; charset=utf-8',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  json: 'application/json',
  txt: 'text/plain',
  xml: 'application/xml',
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  glb: 'model/gltf-binary',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  wasm: 'application/wasm',
};
const digest = (values) =>
  createHash('sha256')
    .update(
      JSON.stringify(
        Object.entries(values)
          .filter(([k]) => !k.startsWith('ai:'))
          .sort(([a], [b]) => a.localeCompare(b)),
      ),
    )
    .digest('hex');
export function releases({
  db,
  dataDir,
  bundleExports,
  projects,
  file,
  environment,
  fail,
  origin,
}) {
  const folder = path.join(dataDir, 'website-releases');
  db.exec(
    'CREATE TABLE IF NOT EXISTS website_versions (id TEXT PRIMARY KEY,project TEXT,created INTEGER,author TEXT,digest TEXT,report TEXT,options TEXT,live INTEGER DEFAULT 0,released INTEGER DEFAULT 0); CREATE INDEX IF NOT EXISTS releases_project ON website_versions(project,created); CREATE TABLE IF NOT EXISTS website_messages(id TEXT PRIMARY KEY,project TEXT,created INTEGER,name TEXT,email TEXT,message TEXT); CREATE TABLE IF NOT EXISTS website_counts(project TEXT,day TEXT,route TEXT,views INTEGER,PRIMARY KEY(project,day,route))',
  );
  const get = (p, id) =>
    db
      .prepare('SELECT * FROM website_versions WHERE project=? AND id=?')
      .get(p, id);
  const current = (p) =>
    db
      .prepare('SELECT * FROM website_versions WHERE project=? AND live=1')
      .get(p);
  const base = (p) => '/_sites/' + p + '/';
  const publicRoot = () =>
    environment.STUDIO_PUBLIC_ORIGIN?.replace(/\/$/, '') || origin();
  const choices = (p) =>
    Object.keys(domains).filter((host) => domains[host] === p);
  const hostFor = (p) => {
    const host = db
      .prepare('SELECT domain FROM website_hosts WHERE project=?')
      .get(p)?.domain;
    return choices(p).includes(host) ? host : '';
  };
  const domains = JSON.parse(environment.STUDIO_DOMAINS || '{}');
  const reservedHosts = [
    environment.CF_ACCESS_ORIGIN,
    environment.MCP_ORIGIN,
    environment.MEDIA_ORIGIN,
    environment.STUDIO_PUBLIC_ORIGIN,
  ]
    .filter(Boolean)
    .map((v) => new URL(v).host);
  if (
    !domains ||
    Array.isArray(domains) ||
    typeof domains !== 'object' ||
    Object.entries(domains).some(
      ([host, project]) =>
        !/^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/.test(host) ||
        reservedHosts.includes(host) ||
        typeof project !== 'string' ||
        !/^(?:main|[a-f0-9-]+)$/.test(project),
    )
  )
    throw Error(
      'Assign each website a separate hostname and valid project ID in STUDIO_DOMAINS.',
    );
  if (environment.STUDIO_PUBLIC_ORIGIN) {
    const address = new URL(environment.STUDIO_PUBLIC_ORIGIN);
    if (
      address.protocol !== 'https:' ||
      address.origin !== environment.STUDIO_PUBLIC_ORIGIN.replace(/\/$/, '')
    )
      throw Error(
        'Use an HTTPS origin without a path for STUDIO_PUBLIC_ORIGIN.',
      );
  }
  db.exec(
    'CREATE TABLE IF NOT EXISTS website_hosts(project TEXT PRIMARY KEY, domain TEXT)',
  );
  function bind(p, { domain, ifDomain }) {
    if (hostFor(p) !== ifDomain)
      throw fail(409, 'The domain changed. Reload first.');
    if (domain !== '' && !choices(p).includes(domain))
      throw fail(
        400,
        'Choose a domain assigned to this project by your administrator.',
      );
    db.prepare('INSERT OR REPLACE INTO website_hosts VALUES(?,?)').run(
      p,
      domain,
    );
    return { domain, url: url(p) };
  }
  const url = (p) =>
    hostFor(p) ? 'https://' + hostFor(p) + '/' : publicRoot() + base(p);
  if (
    environment.STUDIO_PUBLIC_ORIGIN &&
    [
      environment.MEDIA_ORIGIN,
      environment.CF_ACCESS_ORIGIN,
      environment.MCP_ORIGIN,
    ]
      .filter(Boolean)
      .some(
        (v) =>
          new URL(v).host === new URL(environment.STUDIO_PUBLIC_ORIGIN).host,
      )
  )
    throw Error('Give STUDIO_PUBLIC_ORIGIN a separate hosting hostname.');
  const history = (p) =>
    db
      .prepare(
        'SELECT id,created,author,live,released,digest FROM website_versions WHERE project=? ORDER BY created DESC',
      )
      .all(p)
      .map((v) => ({
        ...v,
        preview: publicRoot() + '/_preview/' + v.id + '/',
      }));
  const building = new Set();
  async function prepare(project, author, stage) {
    const p = project.id;
    if (building.has(p)) throw fail(409, 'A build is already in progress.');
    building.add(p);
    try {
      const values = project.snapshot(),
        settings = JSON.parse(values['site:website'] || '{}');
      const report = {};
      const files = await bundleExports.websiteFiles({
        values,
        report,
        hosted: true,
        base: base(p),
        publicUrl: url(p),
      });
      report.bytes = files.reduce((n, f) => n + f.size, 0);
      report.heavy = files
        .filter((f) => f.size > 1024 * 1024)
        .map((f) => {
          const media =
            f.source &&
            /\.(?:png|gif|svg|jpe?g|webp|pdf|webm|mp4|mp3|wav|ogg|glb)$/i.test(
              f.source,
            );
          const row =
            media &&
            db
              .prepare(
                'SELECT name FROM studio_media WHERE project_id=? AND url=?',
              )
              .get(p, f.source);
          return {
            file: f.name,
            bytes: f.size,
            kind: media ? 'media' : 'runtime',
            ...(media
              ? { source: f.source, name: row?.name || path.basename(f.source) }
              : {
                  name: f.name.startsWith('assets/pdf.')
                    ? 'PDF reader'
                    : path.basename(f.name),
                }),
          };
        })
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 12);
      report.digest = digest(values);
      if (!stage) return report;
      if (history(p).length >= 20)
        throw fail(
          409,
          'Remove an older preview or release first. Each site can retain 20 builds.',
        );
      const id = randomUUID(),
        dest = path.join(folder, id);
      await mkdir(dest, { recursive: true });
      try {
        const dirs = new Set();
        for (const f of files) {
          const filename = path.resolve(dest, f.name);
          if (!filename.startsWith(dest + path.sep))
            throw fail(422, 'Invalid build path.');
          const dir = path.dirname(filename);
          if (!dirs.has(dir)) {
            await mkdir(dir, { recursive: true });
            dirs.add(dir);
          }
          if (f.data) await writeFile(filename, f.data);
          else await copyFile(f.file, filename);
        }
        if (digest(project.snapshot()) !== report.digest)
          throw fail(
            409,
            'The site changed during the build. Prepare another preview.',
          );
        const form = settings.form;
        const contact =
          form && report.pages.find((item) => item.page === form.page);
        const options = {
          analytics: settings.analytics === true,
          contact:
            contact && !form.endpoint
              ? contact.path.slice(base(p).length) + '_contact'
              : null,
          thanks: form?.thanks,
        };
        db.prepare(
          'INSERT INTO website_versions(id,project,created,author,digest,report,options) VALUES(?,?,?,?,?,?,?)',
        ).run(
          id,
          p,
          Date.now(),
          author,
          report.digest,
          JSON.stringify(report),
          JSON.stringify(options),
        );
        return {
          ...report,
          id,
          preview: publicRoot() + '/_preview/' + id + '/',
        };
      } catch (e) {
        await rm(dest, { recursive: true, force: true });
        throw e;
      }
    } finally {
      building.delete(p);
    }
  }
  async function change(project, { operation, id, ifLive }) {
    const p = project.id,
      old = current(p),
      v = get(p, id);
    if (!v) throw fail(404, 'Unknown release.');
    if (ifLive !== (old?.id || ''))
      throw fail(409, 'The published version changed. Refresh first.');
    if (operation === 'remove') {
      if (v.live) throw fail(409, 'Unpublish first.');
      db.prepare('DELETE FROM website_versions WHERE project=? AND id=?').run(
        p,
        v.id,
      );
      await rm(path.join(folder, v.id), { recursive: true, force: true });
    } else if (operation === 'unpublish' && v.live)
      db.prepare('UPDATE website_versions SET live=0 WHERE project=?').run(p);
    else if (operation === 'publish' || operation === 'rollback') {
      if (operation === 'rollback' && !v.released)
        throw fail(409, 'Choose a previously published version.');
      if (operation === 'publish' && digest(project.snapshot()) !== v.digest)
        throw fail(409, 'The site changed. Prepare a new preview first.');
      db.prepare(
        'UPDATE website_versions SET live=(id=?),released=CASE WHEN id=? THEN 1 ELSE released END WHERE project=?',
      ).run(id, id, p);
    } else throw fail(400, 'Choose a release operation.');
    return status(project);
  }
  function status(project) {
    const p = project.id,
      v = current(p);
    return {
      url: url(p),
      active: v?.id || '',
      changes: !v || v.digest !== digest(project.snapshot()),
      history: history(p),
      domain: hostFor(p) || '',
      domains: choices(p),
      publicHost: !!(environment.STUDIO_PUBLIC_ORIGIN || hostFor(p)),
    };
  }
  const limits = new Map();
  function inbox(p, id) {
    if (id)
      db.prepare('DELETE FROM website_messages WHERE project=? AND id=?').run(
        p,
        id,
      );
    return {
      messages: db
        .prepare(
          'SELECT id,created,name,email,message FROM website_messages WHERE project=? ORDER BY created DESC LIMIT 100',
        )
        .all(p),
      traffic: db
        .prepare(
          "SELECT route,SUM(views) AS views FROM website_counts WHERE project=? AND day>=date('now','-29 days') GROUP BY route ORDER BY views DESC",
        )
        .all(p),
    };
  }
  async function serve(req, res, pathname) {
    const host = req.headers.host,
      custom = Object.hasOwn(domains, host) ? domains[host] : null;
    if (custom && host !== hostFor(custom))
      throw fail(404, 'Domain not connected.');
    if (
      !custom &&
      !environment.STUDIO_PUBLIC_ORIGIN &&
      environment.MEDIA_ORIGIN &&
      host !== new URL(origin()).host
    )
      return false;
    const match = pathname.match(
      /^\/_(sites|preview)\/([0-9a-f-]+|main)(\/.*)?$/,
    );
    if (!custom && !match) return false;
    if (
      !custom &&
      environment.STUDIO_PUBLIC_ORIGIN &&
      host !== new URL(publicRoot()).host
    )
      throw fail(404, 'Unknown site.');
    const preview = !custom && match[1] === 'preview';
    const row = preview
      ? db.prepare('SELECT * FROM website_versions WHERE id=?').get(match[2])
      : current(custom || match[2]);
    if (!row || !projects.has(row.project))
      throw fail(404, 'Website unavailable.');
    const p = row.project,
      options = JSON.parse(row.options);
    const root = custom ? '/' : preview ? '/_preview/' + row.id + '/' : base(p);
    const relative = pathname.slice(root.length);
    if (
      pathname.startsWith('//') ||
      relative.includes('\\') ||
      relative.includes('\0') ||
      relative.split('/').some((x) => x === '.' || x === '..') ||
      !/^[a-zA-Z0-9_./-]*$/.test(relative)
    )
      throw fail(404, 'Unknown file.');
    if (
      !pathname.endsWith('/') &&
      !relative.includes('.') &&
      req.method === 'GET'
    ) {
      const index = path.join(folder, row.id, relative, 'index.html');
      const exists = await stat(index).then(
        (file) => file.isFile(),
        () => false,
      );
      if (!exists) throw fail(404, 'Page not found.');
      res.writeHead(302, { Location: pathname + '/' });
      res.end();
      return true;
    }
    if (req.method === 'POST' && relative === options.contact && !preview) {
      if (
        !/^application\/x-www-form-urlencoded\b/.test(
          req.headers['content-type'] || '',
        )
      )
        throw fail(415, 'Use the contact form.');
      const now = Date.now(),
        key = p + ':' + req.socket.remoteAddress;
      const rate = limits.get(key);
      if (!rate || rate.until <= now) {
        if (limits.size > 5000) limits.clear();
        limits.set(key, { until: now + 60000, count: 1 });
      } else if (++rate.count > 12) throw fail(429, 'Please try again later.');
      let raw = '',
        count = 0;
      for await (const chunk of req) {
        count += chunk.length;
        if (count > 64000) throw fail(413, 'Message too large.');
        raw += chunk.toString('ascii');
      }
      const body = new URLSearchParams(raw);
      const [name, email, msg] = ['name', 'email', 'message'].map(
        (k) => body.get(k)?.trim() || '',
      );
      if (
        !name ||
        name.length > 100 ||
        !msg ||
        msg.length > 4000 ||
        email.length > 254 ||
        !/^([^\s@]+)@([^\s@]+)\.([^\s@]+)$/.test(email) ||
        body.get('website')
      )
        throw fail(400, 'Check your name, email and message.');
      if (
        db
          .prepare('SELECT COUNT(*) n FROM website_messages WHERE project=?')
          .get(p).n >= 5000
      )
        throw fail(429, 'Inbox full.');
      db.prepare('INSERT INTO website_messages VALUES(?,?,?,?,?,?)').run(
        randomUUID(),
        p,
        now,
        name,
        email,
        msg,
      );
      if (req.headers.accept?.includes('text/html')) {
        res.writeHead(303, {
          Location:
            root +
            options.contact.slice(0, -'_contact'.length) +
            '?sent=1#message-sent',
          'Cache-Control': 'no-store',
        });
        res.end();
        return true;
      }
      res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(options.thanks);
      return true;
    }
    if (!['GET', 'HEAD'].includes(req.method))
      throw fail(405, 'Only live sites receive messages.');
    const key = relative + (pathname.endsWith('/') ? 'index.html' : '');
    const filename = path.resolve(folder, row.id, key);
    if (!filename.startsWith(path.join(folder, row.id) + path.sep))
      throw fail(404, 'Unknown file.');
    const type =
      mime[path.extname(filename).slice(1)] || 'application/octet-stream';
    if (preview) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (key.endsWith('.html')) {
      let html;
      try {
        html = await readFile(filename, 'utf8');
      } catch {
        throw fail(404, 'Page not found.');
      }
      if (!preview && options.analytics && req.method === 'GET')
        db.prepare(
          "INSERT INTO website_counts VALUES(?,date('now'),?,1) ON CONFLICT(project,day,route) DO UPDATE SET views=views+1",
        ).run(p, relative || '/');
      if (
        !preview &&
        options.contact === relative + '_contact' &&
        new URL(req.url, 'http://local').searchParams.get('sent') === '1'
      ) {
        const thanks = String(options.thanks)
          .replaceAll('&', '&amp;')
          .replaceAll('<', '&lt;')
          .replaceAll('>', '&gt;');
        html = html.replace(
          /<form [^>]*data-website-contact=""[^>]*>[\s\S]*?<\/form>/,
          () =>
            '<div id="message-sent" role="status" style="padding:1.5rem 0;scroll-margin:8rem"><p>' +
            thanks +
            '</p><a href="' +
            root +
            '">Return home</a></div>',
        );
      }
      if (preview || custom)
        html = html
          .replaceAll(base(p), root)
          .replace(
            /data-custom-html-media="([A-Za-z0-9+/=]+)"/g,
            (_, encoded) =>
              'data-custom-html-media="' +
              Buffer.from(
                Buffer.from(encoded, 'base64')
                  .toString('utf8')
                  .replaceAll(base(p), root),
              ).toString('base64') +
              '"',
          );
      if (preview)
        html = html
          .replace(
            /(<form [^>]*data-website-contact=""[^>]*>)/g,
            '$1<fieldset disabled><legend>Preview only</legend>',
          )
          .replaceAll('</form>', '</fieldset></form>');
      res.writeHead(200, {
        'Content-Type': type,
        'Referrer-Policy': 'same-origin',
        'Cache-Control': 'no-store',
      });
      res.end(req.method === 'HEAD' ? undefined : html);
    } else if ((preview || custom) && /\.(?:js|css)$/.test(key)) {
      let data;
      try {
        data = await readFile(filename, 'utf8');
      } catch {
        throw fail(404, 'File not found.');
      }
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      res.end(
        req.method === 'HEAD' ? undefined : data.replaceAll(base(p), root),
      );
    } else await file(req, res, filename, type);
    return true;
  }
  return { status, prepare, change, serve, inbox, bind, building: id => building.has(id) };
}
