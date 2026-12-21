// The same renderer and browser runtime serve the snapshot command and
// Studio's one-step ZIP. This path is independent of the iGEM compiler.
import { readdir, stat, readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import {
  siteIcon,
  dynamicHtmlImages,
  templateFonts,
  templateFontCss,
} from './export-media.mjs';
import { publicationValues } from './publication-pages.mjs';

const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[c],
  );
function textEntry(name, text) {
  const data = Buffer.from(text);
  return { name, data, size: data.length };
}
function invalid(message) {
  throw Object.assign(Error(message), { status: 422 });
}
// Validate emitted links against the actual ZIP tree and its deployment base.
// Only check static local URLs. Never fetch external sites or run user code.
export function checkWebsiteLinks(files, base) {
  const names = new Set(files.map((f) => f.name));
  const anchors = new Map(),
    refs = [];
  const origin = 'https://studio.invalid';
  const issues = new Set();
  for (const file of files) {
    if (!file.data || !file.name.endsWith('.html')) continue;
    const html = file.data
      .toString('utf8')
      .replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
    const ids = new Set();
    for (const [tag] of html.matchAll(
      /<[a-z][\w:-]*(?:[^<>"']|"[^"]*"|'[^']*')*>/gi,
    )) {
      for (const [, key, , value] of tag.matchAll(
        /\s(id|name|href|data-object-href|src|poster)\s*=\s*(["'])(.*?)\2/gi,
      )) {
        if (key === 'id' || key === 'name') {
          ids.add(value);
          continue;
        }
        if (!value || value === '#' || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(value))
          continue;
        if (key === 'href' && !/^<(?:a|area|link)\s/i.test(tag)) continue;
        refs.push([file.name, value]);
      }
    }
    anchors.set(file.name, ids);
  }
  for (const [file, ref] of refs) {
    try {
      const url = new URL(ref, origin + base + file);
      if (url.origin !== origin) continue;
      if (!url.pathname.startsWith(base)) throw Error();
      let target = decodeURIComponent(url.pathname.slice(base.length));
      if (!names.has(target))
        target = target.replace(/\/?$/, '/') + 'index.html';
      if (target === '/index.html') target = 'index.html';
      if (!names.has(target)) throw Error();
      if (
        url.hash &&
        anchors.has(target) &&
        !url.hash.startsWith('#:~:text=') &&
        !anchors.get(target).has(decodeURIComponent(url.hash.slice(1))) &&
        url.hash !== '#top'
      )
        throw Error();
    } catch {
      issues.add(file + ' -> ' + ref.slice(0, 160));
    }
  }
  if (issues.size)
    invalid(
      'Broken local links or media. Fix these before exporting. ' +
        [...issues].slice(0, 8).join(', '),
    );
}
export function validatePortableBase(base) {
  if (
    typeof base !== 'string' ||
    base.length > 240 ||
    !/^\/(?:[A-Za-z0-9_-]+\/)*$/.test(base)
  )
    invalid(
      'Choose a website path like / or /sites/my-project/ with a trailing slash.',
    );
}
async function runtimeFiles(dir) {
  const files = [];
  let included;
  try {
    if (path.basename(dir) === 'public')
      included = new Set(
        JSON.parse(
          await readFile(path.join(dir, '..', 'public-files.json'), 'utf8'),
        ),
      );
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  for (const entry of await readdir(dir, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    const name = path.relative(dir, file).split(path.sep).join('/');
    if (included && !included.delete(name)) continue;
    const info = await stat(file);
    files.push({
      name: path.relative(dir, file).split(path.sep).join('/'),
      file,
      size: info.size,
      mtimeMs: info.mtimeMs,
    });
  }
  if (included?.size)
    throw Error('Website runtime is incomplete. Reinstall the server release.');
  return files;
}
export async function portableSite({
  values,
  report,
  hosted = false,
  publicUrl,
  base = '/',
  localFile,
  installedFonts = () => [],
  assetOrigins = [],
  compiler = fileURLToPath(new URL('./portable/', import.meta.url)),
}) {
  validatePortableBase(base);
  const renderer = await import(
    pathToFileURL(path.join(compiler, 'renderer.mjs')).href
  );
  const { defaultLoading, validLoading, startSiteLoading } = await import(
    pathToFileURL(path.join(compiler, 'site-loading.mjs')).href
  );
  const templateId = values['site:template'];
  if (templateId && !Object.hasOwn(renderer.templates, templateId))
    invalid('Choose an installed site template.');
  const template = templateId ? renderer.templates[templateId] : null;
  const visible = publicationValues(
    values,
    template?.pages || renderer.wikiPages,
  ).values;
  const defaults = publicationValues(
    {
      ...(template ? renderer.templateDefaults(templateId) : renderer.initial),
      ...renderer.customDefaults(visible['pages:custom']),
      'site:website': visible['site:website'] || '',
    },
    template?.pages || renderer.wikiPages,
  ).values;
  const data = {};
  for (const [key, fallback] of Object.entries(defaults)) {
    if (key.startsWith('ai:')) continue;
    const value = visible[key] ?? fallback;
    if (typeof value !== 'string') invalid('Invalid publication field ' + key);
    if (
      key.startsWith('layout:') &&
      !renderer.validateLayout(JSON.parse(value))
    )
      invalid('Invalid layout for ' + key.slice(7));
    if (key === 'site:design' && value)
      renderer.validateDesign(JSON.parse(value));
    data[key] = { value, version: value === fallback ? 0 : 1, author: '' };
  }
  const published = Object.fromEntries(
    Object.entries(data).map(([k, v]) => [k, v.value]),
  );
  const removed = new Set(renderer.parseRemovedPages(visible['pages:removed']));
  const pages = renderer.pageCatalog(data).filter((p) => !removed.has(p.slug));
  const slugs = pages.map((p) => p.slug);
  const settings = JSON.parse(visible['site:website'] || '{}');
  const canonical = (publicUrl || settings.url || '').replace(/\/$/, '');
  const routes = { '/': base, '/home': base };
  const redirects = {};
  const warnings = [];
  const warn = (page, message) => warnings.push({ page, message });
  const sitemap = [];
  const links = new Map();
  const entries = [];
  let needsPdf = false,
    needsModel = false;
  for (const slug of slugs) {
    const options = settings.pages?.[slug];
    const name = options?.path || slug;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))
      invalid('Fix the page address for ' + slug + ' in Site settings.');
    if (Object.hasOwn(routes, '/' + name) || Object.hasOwn(routes, '/' + slug))
      invalid('Page address already used: ' + name);
    for (const old of options?.redirects || [])
      if (old !== slug && old !== name) redirects[old] = name;
    routes['/' + slug] = routes['/' + name] = base + name + '/';
  }
  const files = await runtimeFiles(path.join(compiler, 'public'));
  const styles = files
    .filter((f) => f.name.endsWith('.css'))
    .map((f) => '<link rel="stylesheet" href="' + base + f.name + '">')
    .join('');
  const search = renderer.buildSearchIndex(published, { portable: true });
  if (!published['site:meta-description'])
    warn('home', 'Add a search description in Site settings.');
  if (
    !published['site:meta-title'] &&
    (!published.brand || published.brand === 'Untitled website')
  )
    warn('home', 'Add a website title.');
  for (const [old, name] of Object.entries(redirects)) {
    if (
      Object.hasOwn(routes, '/' + old) ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(old)
    )
      invalid('Redirect overlaps a page: ' + old);
    files.push(
      textEntry(
        old + '/index.html',
        '<!doctype html><meta http-equiv="refresh" content="0;url=' +
          base +
          name +
          '/"><a href="' +
          base +
          name +
          '/">Continue</a>',
      ),
    );
  }
  files.push(
    textEntry(
      'assets/site-search.js',
      'export default ' + JSON.stringify(search) + ';\n',
    ),
  );
  const origins = new Set(
    [...assetOrigins].filter(Boolean).map((x) => new URL(x).origin),
  );
  const wanted = new Map();
  const register = (source) => {
    if (!source) return source;
    if (/^https?:\/\//i.test(source)) {
      const url = new URL(source);
      if (!origins.has(url.origin) || url.username || url.password)
        return source;
      source = url.pathname;
    }
    const clean = source.split(/[?#]/)[0];
    let name;
    if (/^\/api\/media\/[a-f0-9-]+\.[a-z0-9]+$/i.test(clean))
      name = 'assets/media/' + clean.slice(11);
    else if (
      /^\/templates\/(?:[\w.-]+\/)*[\w.-]+\.[a-z0-9]+$/i.test(clean) ||
      clean === '/prion-hero.png'
    )
      name = clean.slice(1);
    else return source;
    if (name.split('/').some((part) => part === '.' || part === '..'))
      invalid('Invalid media path.');
    wanted.set(clean, name);
    return base + name;
  };
  // Only literal media paths in rendered content are exported. Preserve data
  // URLs, external sites, markup, CSS, and JS without evaluating any user code.
  const refs =
    /(?:https?:\/\/[\w.:[\]-]+)?\/(?:api\/media\/[a-f0-9-]+\.[a-z0-9]+|templates\/(?:[\w.-]+\/)*[\w.-]+\.[a-z0-9]+|prion-hero\.png)\b/gi;
  const rewrite = (text) => text.replace(refs, register);
  const icon = register(settings.icon || siteIcon(published));
  const social = register(settings.socialImage || '');
  const library = installedFonts(published);
  for (const { id, license } of library) {
    if (/^gf-[a-f0-9]{64}$/.test(id))
      files.push(textEntry('assets/fonts/' + id + '-LICENSE.txt', license));
  }
  const faces = templateFonts(published, library);
  const bundled = new Set(faces.map((f) => f.family));
  const fontMap = Object.fromEntries(
    faces.map((f) => [f.source, register(f.source)]),
  );
  files.push(
    textEntry(
      'assets/site-fonts.css',
      templateFontCss(published, fontMap, library),
    ),
  );
  const loading = {
    ...defaultLoading,
    ...JSON.parse(published['site:header'] || '{}').loading,
  };
  if (!validLoading(loading)) invalid('Invalid website loading settings.');
  if (loading.enabled) {
    files.push(
      textEntry(
        'assets/site-loading.js',
        '(' +
          startSiteLoading.toString() +
          ')(' +
          rewrite(JSON.stringify(loading)) +
          ',' +
          JSON.stringify('publication:' + base) +
          ');',
      ),
    );
  }
  for (const page of [undefined, ...pages]) {
    const slug = page?.slug || 'home';
    let html = renderer
      .render(data, page)
      .replace(/<div class="collab-strip"[\s\S]*?<\/button><\/div>/g, '')
      .replace(/<section class="invitation"[\s\S]*?<\/button><\/section>/g, '')
      .replace(/<img\b[^>]*>/gi, (tag) =>
        tag.replace(
          /\s(?:srcSet|srcset|data-image-small|data-image-large|data-image-capped)="[^"]*"/g,
          '',
        ),
      );
    // Offline copies already provide the installed faces. Leave imports
    // for custom families intact so authors don't silently lose their font.
    html = html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, (css) =>
      css.replace(
        /@import\s+url\(\s*['"]?(https:\/\/fonts\.googleapis\.com\/[^"')\s]+)['"]?\s*\)\s*;?/gi,
        (rule, url) => {
          const families = new URL(url).searchParams.getAll('family');
          return families.length &&
            families.every((f) => bundled.has(f.split(':')[0]))
            ? ''
            : rule;
        },
      ),
    );
    const dynamic = Object.fromEntries(
      dynamicHtmlImages(html).map((src) => [src, register(src)]),
    );
    const mediaData = Buffer.from(JSON.stringify(dynamic)).toString('base64');
    html = rewrite(html)
      .replaceAll(
        'data-pdf-assets="/assets/pdfjs/"',
        'data-pdf-assets="' + base + 'assets/pdfjs/"',
      )
      .replace(/href="(\/[^"]*)"/g, (whole, value) => {
        const [, pathname, suffix] = value.match(/^([^?#]*)(.*)$/);
        const alias = pathname.replace(/\/$/, '') || '/';
        return Object.hasOwn(routes, alias)
          ? 'href="' + routes[alias] + suffix + '"'
          : whole;
      });
    if (/\b(?:href|src)="\/(?:api|auth)\//.test(html))
      invalid(
        'An editor-only URL remains on ' +
          slug +
          '. Replace it with a website asset.',
      );
    const opt = settings.pages?.[slug] || {};
    const folder = page ? routes['/' + slug].slice(base.length) : '';
    const absolute = canonical ? canonical + '/' + folder : '';
    if (absolute) sitemap.push(absolute);
    if (settings.form?.page === slug && !settings.form.endpoint && !hosted) {
      {
        html = html.replace(
          /<section [^>]*data-website-tool="Contact"[^>]*>[\s\S]*?<\/section>/,
          '',
        );
        warn(
          slug,
          'Configure a form endpoint or publish with Studio to receive messages.',
        );
      }
    }
    if (/\bdata-pdf-parts=/.test(html)) needsPdf = true;
    if (/<model-viewer\b/.test(html)) needsModel = true;
    const localLinks = [...html.matchAll(/(?:<a\b[^>]*\shref|\sdata-object-href)="([^"]*)"/gi)]
      .map((m) => m[1].split(/[?#]/)[0])
      .filter(Boolean);
    links.set(slug, localLinks);
    const headings = (html.match(/<h1\b/gi) || []).length;
    if (!headings) warn(slug, 'Add a page heading.');
    if (headings > 1) warn(slug, 'Choose one main page heading.');
    if (
      /Write this page.s content here|Describe what makes your work distinctive|Describe your service\.|Share the best way for visitors to reach you\.|Add your text\.|Add an answer for your visitors\.|Add a quotation and attribution\./i.test(
        html,
      )
    )
      warn(slug, 'Replace the starter text.');
    if (/<img\b(?![^>]*\balt=)/i.test(html))
      warn(slug, 'Check image descriptions.');
    for (const n of JSON.parse(published['layout:' + slug] || '{}').nodes || [])
      if (n.kind === 'image' && !n.hidden && (!n.src || !n.alt))
        warn(
          slug,
          n.src
            ? 'Add alt text to ' + (n.name || 'an image') + '.'
            : 'Choose a file for ' + (n.name || 'an image') + '.',
        );
    const title =
      opt.title ||
      (page ? (data[slug + ':title']?.value || page.title) + ' - ' : '') +
        (data['site:meta-title']?.value || data.brand?.value || 'Website');
    const summary = page && data[slug + ':summary']?.value;
    const description =
      opt.description ||
      (summary && summary !== 'A page created by your team.' && summary) ||
      data['site:meta-description']?.value ||
      '';
    const head =
      '<!doctype html><html lang="' +
      esc(settings.language || 'en') +
      '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
      esc(title) +
      '</title>' +
      (description
        ? '<meta name="description" content="' + esc(description) + '">'
        : '') +
      '<meta property="og:title" content="' +
      esc(title) +
      '">' +
      (description
        ? '<meta property="og:description" content="' + esc(description) + '">'
        : '') +
      (absolute
        ? '<link rel="canonical" href="' +
          esc(absolute) +
          '"><meta property="og:url" content="' +
          esc(absolute) +
          '">'
        : '') +
      (social
        ? '<meta property="og:image" content="' +
          esc(
            canonical && social.startsWith(base)
              ? canonical + '/' + social.slice(base.length)
              : social,
          ) +
          '">'
        : '') +
      '<link rel="icon" href="' +
      esc(icon) +
      '">' +
      styles +
      '<link rel="stylesheet" href="' +
      base +
      'assets/site-fonts.css"><script type="module" src="' +
      base +
      'assets/wiki.js"></script></head>';
    const body =
      '<body class="publication" data-site-search="' +
      base +
      'assets/site-search.js" data-site-base="' +
      base +
      '" data-custom-html-routes="' +
      esc(JSON.stringify(routes)) +
      '" data-custom-html-media="' +
      mediaData +
      '">' +
      (loading.enabled
        ? '<script src="' + base + 'assets/site-loading.js"></script>'
        : '');
    for (const collection of settings.collections || [])
      if (collection.page === slug) {
        for (const item of collection.entries) {
          const sub = folder + 'items/' + item.slug + '/';
          const detailUrl = canonical ? canonical + '/' + sub : '';
          const photo = item.image
            ? '<img style="max-width:100%" src="' +
              esc(register(item.image)) +
              '" alt="' +
              esc(item.title) +
              '">'
            : '';
          entries.push({
            page: slug,
            title: item.title,
            relativePath: '/' + sub,
            path: base + sub,
          });
          const siteHeader =
            html.match(/<header\b[^>]*>[\s\S]*?<\/header>/i)?.[0] || '';
          const siteFooter =
            html.match(/<footer\b[^>]*>[\s\S]*?<\/footer>/i)?.[0] || '';
          const sharedStyles =
            html.match(/<style>\.ws-region\{[\s\S]*?<\/style>/)?.[0] || '';
          const detailHead = head
            .replace(
              /<meta property="og:title" content="[^"]*">/,
              () =>
                '<meta property="og:title" content="' + esc(item.title) + '">',
            )
            .replace(
              /<title>.*?<\/title>/,
              () => '<title>' + esc(item.title) + '</title>',
            )
            .replaceAll(
              'href="' + esc(absolute) + '"',
              'href="' + esc(detailUrl) + '"',
            )
            .replaceAll(
              'content="' + esc(absolute) + '"',
              'content="' + esc(detailUrl) + '"',
            );
          files.push(
            textEntry(
              sub + 'index.html',
              detailHead +
                body +
                sharedStyles +
                siteHeader +
                '<main style="margin:5vw auto;width:min(90%,760px);font:18px/1.65 system-ui;overflow-wrap:anywhere"><a href="' +
                base +
                folder +
                '">← ' +
                esc(collection.name) +
                '</a><h1>' +
                esc(item.title) +
                '</h1>' +
                photo +
                '<p style="white-space:pre-wrap">' +
                esc(item.body) +
                '</p></main>' +
                siteFooter +
                '</body></html>',
            ),
          );
          html = html.replace(
            'href="#entry-' + item.slug + '"',
            'href="' + base + sub + '"',
          );
          if (detailUrl) sitemap.push(detailUrl);
        }
      }
    files.push(
      textEntry(folder + 'index.html', head + body + html + '</body></html>'),
    );
    if (page && folder !== slug + '/')
      files.push(
        textEntry(
          slug + '/index.html',
          '<!doctype html><meta http-equiv="refresh" content="0;url=' +
            base +
            folder +
            '"><a href="' +
            base +
            folder +
            '">Continue</a>',
        ),
      );
  }
  if (sitemap.length) {
    files.push(
      textEntry(
        'sitemap.xml',
        '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
          sitemap
            .map((url) => '<url><loc>' + esc(url) + '</loc></url>')
            .join('') +
          '</urlset>',
      ),
    );
    files.push(
      textEntry(
        'robots.txt',
        'User-agent: *\nAllow: /\nSitemap: ' + canonical + '/sitemap.xml\n',
      ),
    );
  }
  const reachable = new Set(['home']);
  for (const page of reachable)
    for (const slug of slugs)
      if (links.get(page)?.includes(routes['/' + slug])) reachable.add(slug);
  for (const group of JSON.parse(published['site:menu'] || '{}').groups || [])
    for (const slug of group.pages)
      if (slugs.includes(slug) && !reachable.has(slug))
        warn(slug, 'Page is in the menu but unreachable from Home.');
  for (const slug of slugs)
    if (settings.pages?.[slug]?.path && settings.pages[slug].path !== slug)
      redirects[slug] = settings.pages[slug].path;
  if (report)
    Object.assign(report, {
      warnings,
      pages: [...links.keys()].map((page) => ({
        page,
        path: routes['/' + page],
        relativePath: '/' + routes['/' + page].slice(base.length),
        title:
          page === 'home'
            ? 'Home'
            : data[page + ':title']?.value ||
              pages.find((p) => p.slug === page)?.title ||
              page,
        reachable: reachable.has(page),
      })),
      entries: entries.map((e) => ({ ...e, reachable: reachable.has(e.page) })),
      redirects: Object.entries(redirects).map(([from, to]) => ({
        from: '/' + from + '/',
        to: '/' + to + '/',
      })),
    });
  // Only include optional viewers when the published HTML mounts them.
  for (let i = files.length - 1; i >= 0; i--) {
    const name = files[i].name;
    if (
      (!needsPdf &&
        /^assets\/pdf(?:\.worker\.min|-parts-viewer)?-[\w-]+\.m?js$/.test(
          name,
        )) ||
      (!needsModel && /^assets\/model-viewer-[\w-]+\.js$/.test(name))
    )
      files.splice(i, 1);
  }
  if (needsPdf) {
    const resources = await runtimeFiles(path.join(compiler, 'pdf-assets'));
    for (const file of resources)
      files.push({ ...file, name: 'assets/pdfjs/' + file.name });
  }
  for (const [source, name] of wanted) {
    const asset = await localFile(source);
    if (!asset)
      invalid(
        'Missing media. Restore or replace ' + source + ' before exporting.',
      );
    files.push({ name, ...asset, source });
  }
  if (new Set(files.map((f) => f.name)).size !== files.length)
    invalid('Two files have the same website path. Check your page names.');
  checkWebsiteLinks(files, base);
  return files;
}
