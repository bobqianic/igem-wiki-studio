import { createIgemPublisher } from './igem-publisher.mjs';
import {siteManager} from './website.mjs';
import {createHash} from 'node:crypto';
import {createMediaLibrary} from './media-library.mjs';
import { createFontLibrary } from './font-library.mjs';
import { createExportJournal } from './export-journal.mjs';
import { buildSearchIndex, DESIGN } from './shared.mjs';
import {isTextField,mergeField} from './snapshot-merge.mjs';
import { createProjectPages } from './project-pages.mjs';
import { createDocumentStore } from './document-store.mjs';
import { createExportJobs } from './export-jobs.mjs';
import { createImagePreviews } from './image-previews.mjs';
import { siteFieldLimit } from './publication-pages.mjs';
import { createBundleExports } from './export-bundles.mjs';
import { createProjectSource } from './project-source.mjs';
import { createProjects } from './projects.mjs';
import { compactHistory, purgeProjects, shareUploadBytes } from './project-storage.mjs';
import { createDrafts } from './drafts.mjs';
import { createBriefs } from './briefs.mjs';
import { createTemplateDesign } from './template-design.mjs';
import { createTemplateChanges } from './template-changes.mjs';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdir, stat, open, unlink, readFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createMediaGateway } from './media-gateway.mjs';
import { createLiveHub } from './live.mjs';
import { createMcp } from './mcp.mjs';
import {
  CUSTOM_PAGES,
  resolveContentRows,
  LAYOUT_WRITE_PROTOCOL,
  REMOVED_PAGES,
  parseCustomPages,
  SITE_MENU,
  validMenu,
  templates,
  validHeader,
  linkAllowed,
  parseAccessConfig,
  verifyAccessToken,
  mediaTypes,
  matchesMedia,
} from './shared.mjs';

export async function createAppServer({
  dataDir,
  clientDir,
  environment,
  keyOverride,
  publisherAdapter,
}) {
  const config = parseAccessConfig(environment);
  if (!config)
    throw Error(
      'Set CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD and CF_ACCESS_ORIGIN. The server will not start without verified Access configuration.',
    );
  await mkdir(path.join(dataDir, 'media'), { recursive: true });
  const imagePreview = createImagePreviews(dataDir);
  const db = new DatabaseSync(path.join(dataDir, 'wiki.sqlite'));
  db.exec(
    'PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS blocks (id TEXT PRIMARY KEY,value TEXT NOT NULL,version INTEGER NOT NULL,author TEXT NOT NULL); CREATE TABLE IF NOT EXISTS presence (id TEXT PRIMARY KEY,name TEXT NOT NULL,seen INTEGER NOT NULL);',
  );
  db.exec('PRAGMA journal_size_limit=2097152; PRAGMA wal_autocheckpoint=512;');
  const fonts = createFontLibrary(db,dataDir);
  const projects = createProjects(db);
  const templateChanges = createTemplateChanges(db, projects);
  const projectSource = createProjectSource({ db });
  const journal = createExportJournal(dataDir);
  const bundleExports = createBundleExports({
    installedFonts:fonts.used,
    journal,
    dataDir,
    clientDir,
    projectSource,
    imagePreview,
    assetOrigins: [config.origin, environment.MEDIA_ORIGIN],
  });
  const estimates=new Map();
  const exportJobs = createExportJobs({
    journal,
    prepare: (args) => bundleExports.prepare(args),
  });
  const json = (res, status, body) => {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(JSON.stringify(body));
  };
  const fail = (status, message) =>
    Object.assign(new Error(message), { status });
  async function readJSON(req) {
    let total = 0;
    const chunks = [];
    for await (const chunk of req) {
      total += chunk.length;
      if (total > 4 * 1024 * 1024) throw fail(413, 'Request too large');
      chunks.push(chunk);
    }
    try {
      return JSON.parse(Buffer.concat(chunks));
    } catch {
      throw fail(400, 'Invalid JSON');
    }
  }
  async function file(req, res, filename, type, cacheSeconds = 0) {
    let meta;
    try {
      meta = await stat(filename);
    } catch {
      throw fail(404, 'File not found');
    }
    if (!meta.isFile()) throw fail(404, 'File not found');
    const cacheControl =
      cacheSeconds > 0
        ? `private, max-age=${Math.min(600, cacheSeconds)}, must-revalidate`
        : 'private, no-store';
    const etag =
      '"' +
      meta.size.toString(16) +
      '-' +
      Math.trunc(meta.mtimeMs).toString(16) +
      '"';
    if (cacheSeconds > 0 && req.headers['if-none-match'] === etag) {
      res.writeHead(304, { 'Cache-Control': cacheControl, ETag: etag });
      return res.end();
    }
    let start = 0,
      end = meta.size - 1;
    if (req.headers.range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      if (!m || (!m[1] && !m[2])) {
        res.writeHead(416, { 'Content-Range': `bytes */${meta.size}` });
        return res.end();
      }
      start = m[1] ? Number(m[1]) : Math.max(0, meta.size - Number(m[2]));
      end = m[1] ? (m[2] ? Math.min(end, Number(m[2])) : end) : end;
      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start > end ||
        start >= meta.size
      ) {
        res.writeHead(416, { 'Content-Range': `bytes */${meta.size}` });
        return res.end();
      }
    }
    res.writeHead(req.headers.range ? 206 : 200, {
      'Content-Type': type,
      'Content-Length': Math.max(0, end - start + 1),
      'Cache-Control': cacheControl,
      ...(cacheSeconds > 0 ? { ETag: etag } : {}),
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': 'bytes',
      ...(req.headers.range
        ? { 'Content-Range': `bytes ${start}-${end}/${meta.size}` }
        : {}),
    });
    if (req.method === 'HEAD' || meta.size === 0) return res.end();
    const stream = createReadStream(filename, { start, end });
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  }
  function clientFile(req, res, pathname) {
    const filename = path.resolve(clientDir, '.' + pathname);
    if (!filename.startsWith(path.resolve(clientDir) + path.sep))
      throw fail(404, 'File not found');
    const ext = path.extname(filename).slice(1),
      type =
        mediaTypes[ext] ||
        {
          js: 'text/javascript',
          mjs: 'text/javascript',
          wasm: 'application/wasm',
          bcmap: 'application/octet-stream',
          pfb: 'application/octet-stream',
          icc: 'application/octet-stream',
          ttf: 'font/ttf',
          otf: 'font/otf',
          css: 'text/css',
          ico: 'image/x-icon',
          woff2: 'font/woff2',
          svg: 'image/svg+xml',
        }[ext];
    if (!type) throw fail(404, 'File not found');
    return file(
      req,
      res,
      filename,
      type,
      /^\/(assets|templates)\//.test(pathname) ? 600 : 0,
    );
  }
  let uploads = 0;
  const mediaLibrary=createMediaLibrary(db,fail);
  const recordUpload=async (project,key,name,size)=>{
    mediaLibrary.record(project,key,name,size);
    await shareUploadBytes(db,dataDir,project,key,size);
  };
  const media = environment.MEDIA_ORIGIN
    ? await createMediaGateway({
        recordUpload,
        origin: environment.MEDIA_ORIGIN,
        editorOrigin: config.origin,
        dataDir,
        db,
        file,
        json,
        fail,
        environment,
      })
    : null;
  const { projectContext, createCustomPage, deletePage, restorePage, impact } =
    createProjectPages({ db, projects, fail, remember:(p,row)=>designService.remember(p,row) });
  const { commitLayout, shareChrome,checkLayout } = createDocumentStore({ db, fail });
  const live = createLiveHub();
  const designService = createTemplateDesign({ db, live, fail });
  const drafts = createDrafts({ db, fail });
  const briefs = createBriefs({ db, fail, designService, live });
  const sites=siteManager({db,dataDir,projects,live,commitLayout,fail,file,environment,bundleExports,
    origin:()=>keyOverride?'http://127.0.0.1:'+server.address().port:config.origin});
  const igemPublisher=createIgemPublisher({
    db,dataDir,
    // The browser runs on the Studio host. Only local desktop previews or a
    // deliberately configured, named operator may use that desktop.
    allowed:user=>Boolean(keyOverride && new URL(config.origin).hostname==='127.0.0.1') ||
      Boolean(environment.IGEM_PUBLISHER_EMAIL?.trim() && environment.IGEM_PUBLISHER_EMAIL.trim().toLowerCase()===user.email?.toLowerCase()),
    authorize:(project,user)=>{
      if(!projects.has(project.id,false))throw fail(404,'Project no longer available.');
      sites.check(project.id,user,'publish');
    },
    sourceRevision:p=>projectSource.preview(p).revision,
    prepare:args=>bundleExports.prepare({...args,
      template:templates[args.values['site:template']],
      project:projects.list().projects.find(p=>p.id===args.project.id)}),
    ...(keyOverride&&publisherAdapter?publisherAdapter:{}),
  });
  const purge = (user,targets) => purgeProjects({db,dataDir,sites,mcp,igemPublisher,fail,estimates},user,targets);
  const mcp = createMcp({
    purge,
    mediaLibrary, sites,
    checkLayout,
    restorePage, fonts, templateChanges, bundleExports, exportJobs,
    briefs,
    designService,
    db,
    projectSource,
    projects,
    projectContext,
    commitLayout,
    createCustomPage,
    deletePage,
    live,
    fail,
    readJSON,
    // Served from the media hostname by default: it is outside Cloudflare
    // Access, and the link's secret key authorises each request instead.
    publicOrigin:
      environment.MCP_ORIGIN || environment.MEDIA_ORIGIN || config.origin,
    clientDir,
    file,
    mediaUploadURL: media
      ? (body, user) => media.issueUpload(body, user)
      : null,
    mediaUploadOrigin: config.origin,
    environment,
    dataDir,
  });
  const stopCompaction = compactHistory(db);
  const changed = (req, projectId, ids) =>
    live.changed(projectId, ids, req.headers['x-prion-client']);
  const editorHost = new URL(config.origin).host;
  async function accessIdentity(req) {
    const token = req.headers['cf-access-jwt-assertion'];
    if (typeof token !== 'string') return;
    try {
      return await verifyAccessToken(token, config, keyOverride);
    } catch {
      return;
    }
  }
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, config.origin),
        pathname = decodeURIComponent(url.pathname);
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Permissions-Policy',
        'camera=(), microphone=(), geolocation=()',
      );
      // Only local fixtures inject a verification key. Production listens
      // exclusively on loopback and Nginx overwrites the protocol header.
      let user;
      if (!keyOverride) {
        if (req.headers['x-forwarded-proto'] !== 'https')
          return json(res, 403, {error:'HTTPS required.'});
        if (req.headers.host === editorHost) {
          user = await accessIdentity(req);
          if (!user) return json(res, 401, {error:'Cloudflare Access authentication required.'});
        }
      }
      if(await sites.serve(req,res,pathname))return;
      if(environment.STUDIO_PUBLIC_ORIGIN&&req.headers.host===new URL(environment.STUDIO_PUBLIC_ORIGIN).host)throw fail(404,'Website unavailable.');
      if (pathname === '/mcp' || pathname.startsWith('/mcp/'))
        return await mcp.handle(req, res, url);
      // AI previews on the media hostname need the public site bundle.
      if (
        media &&
        req.headers.host === media.host &&
        ['GET', 'HEAD'].includes(req.method) &&
        /^\/(assets|templates)\/[a-zA-Z0-9_./-]+$|^\/prion-hero\.png$/.test(
          pathname,
        ) &&
        !pathname.includes('..')
      ) {
        const type = {
          js: 'text/javascript',
          mjs: 'text/javascript',
          wasm: 'application/wasm',
          bcmap: 'application/octet-stream',
          pfb: 'application/octet-stream',
          icc: 'application/octet-stream',
          ttf: 'font/ttf',
          otf: 'font/otf',
          css: 'text/css',
          woff2: 'font/woff2',
          svg: 'image/svg+xml',
          png: 'image/png',
          jpg: 'image/jpeg',
          jpeg: 'image/jpeg',
          webp: 'image/webp',
          gif: 'image/gif',
        }[path.extname(pathname).slice(1)];
        if (!type) throw fail(404, 'File not found');
        return await file(req, res, path.join(clientDir, pathname), type, 600);
      }
      if (media && req.headers.host === media.host)
        return await media.handle(req, res, url, pathname);
      if (media && req.headers.host !== new URL(config.origin).host)
        throw fail(421, 'Unknown hostname');
      if (pathname === '/auth/logout') {
        res.writeHead(302, {
          Location: config.origin + '/cdn-cgi/access/logout',
        });
        return res.end();
      }
      user ??= await accessIdentity(req);
      if (!user) {
        if (
          pathname === '/auth/login' &&
          req.headers.host !== new URL(config.origin).host
        ) {
          res.writeHead(302, { Location: config.origin + '/workspace' });
          return res.end();
        }
        return json(res, 401, {
          error:
            'Cloudflare Access authentication required. Open ' +
            config.origin +
            ' and sign in. Check that the Access policy covers this hostname and allows your account.',
        });
      }
      if (pathname === '/auth/login') {
        res.writeHead(302, { Location: config.origin + '/workspace' });
        return res.end();
      }
      if (!['GET', 'HEAD', 'POST'].includes(req.method))
        return json(res, 405, { error: 'Method not allowed' });
      if (req.method === 'POST' && req.headers.origin !== config.origin)
        return json(res, 403, { error: 'Invalid origin' });
      if(pathname==='/api/fonts/google' && req.method==='GET') return json(res,200,await fonts.catalog());
      if(pathname==='/api/fonts/google/preview' && req.method==='GET'){
        const {data,type}=await fonts.preview(url.searchParams.get('family'));
        res.writeHead(200,{'Content-Type':type,'Content-Length':data.length,'Cache-Control':'private, max-age=86400','X-Content-Type-Options':'nosniff'});
        return res.end(data);
      }
      if (pathname === '/api/fonts') {
        if(req.method==='GET')return json(res,200,fonts.list());
        if(req.method!=='POST')throw fail(405,'Method not allowed.');
        if(url.searchParams.has('name')){const result=await fonts.upload(req,url.searchParams.get('name'));live.fonts();return json(res,200,result);}
        const body=await readJSON(req);
        const result=body?.action==='google'?await fonts.install(body.family):fonts.edit(body);
        live.fonts();
        return json(res,200,result);
      }
      if (pathname === '/api/session' && req.method === 'GET')
        return json(res, 200, {
          user: { id: user.userId, name: user.displayName },
        });
      const listing=()=>sites.list(user,projects.list());
      if (pathname === '/api/template-change') {
        if (req.method !== 'POST') throw fail(405, 'Method not allowed');
        const body = await readJSON(req);
        if (typeof body.id !== 'string') throw fail(400, 'Choose a project.');
        sites.check(body.id,user,body.action==='status'?'read':'edit');
        if (body.action === 'status')
          return json(res, 200, templateChanges.status(body.id));
        if (body.action === 'preview')
          return json(
            res,
            200,
            templateChanges.preview(body.id, body.templateId, user.userId),
          );
        if (body.action === 'apply' || body.action === 'rollback') {
          const result =
            body.action === 'apply'
              ? templateChanges.apply(body.id, body.token, user.userId)
              : templateChanges.rollback(
                  body.id,
                  body.changeId,
                  body.version,
                  user.userId,
                );
          live.changed(body.id, ['site:appearance'], '');
          return json(res, 200, result);
        }
        throw fail(400, 'Invalid template action.');
      }
      if (pathname === '/api/projects') {
        if (req.method === 'GET') return json(res, 200, listing());
        if (req.method !== 'POST') throw fail(405, 'Method not allowed');
        const body = await readJSON(req);
        if(body?.action==='starter')return json(res,201,{...sites.create(body,user),...listing()});
        if(body?.action==='purge'){
          const result=purge(user,body.targets);
          return json(res,200,{...listing(),...result});
        }
        if(body?.id&&body.action!=='team-template')sites.check(body.id,user,['delete','restore'].includes(body.action)?'owner':'edit');
        if(body?.projectId)sites.check(body.projectId,user,'edit');
        if(body?.replacementId)sites.check(body.replacementId,user,'edit');
        if(body?.action==='team-template'){
          const result=projects.manageTemplate(body,projectContext);
          return json(res,200,body.operation==='history'?result:{...listing(),...result});
        }
        if (body?.action === 'create') {
          if (
            typeof body.name !== 'string' ||
            !body.name.trim() ||
            body.name.trim().length > 80
          )
            throw fail(400, 'Use a project name between 1 and 80 characters.');
          if (projects.list().projects.length >= 50)
            throw fail(400, 'This server supports up to 50 projects.');
          const saved=projects.saved(body.templateId);
          if (!saved && !Object.hasOwn(templates, body.templateId))
            throw fail(400, 'Choose an available template or Blank canvas.');
          const id = projects.create(body.name.trim(), saved?.templateId ?? body.templateId, saved?.values);
          sites.grant(id,user);
          return json(res, 201, { ...listing(), id });
        }
        if (body?.action === 'rename') {
          projects.rename(body.id, body.name);
          return json(res, 200, listing());
        }
        if (body?.action === 'delete') {
          projects.remove(body.id, body.replacementId);
          return json(res, 200, listing());
        }
        if (body?.action === 'restore') {
          projects.restore(body.id);
          return json(res, 200, listing());
        }
        if (body?.action === 'default' && projects.has(body.id)) {
          projects.setDefault(body.id);
          return json(res, 200, listing());
        }
        throw fail(400, 'Invalid project request.');
      }
      if (
        req.method === 'POST' &&
        [
          '/api/website',
          '/api/export/bundles',
          '/api/export/website',
          '/api/template-design',
          '/api/content',
          '/api/pages',
          '/api/mcp-links',
        ].includes(pathname) &&
        !req.headers['x-prion-project'] &&
        projects.list().projects.length > 1
      )
        throw fail(
          409,
          'Refresh this editor before saving. Select the project you want to edit.',
        );
      if (pathname === '/upload-helper.zip') {
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="regelerate-upload-helper.zip"',
        );
        return await file(
          req,
          res,
          path.join(clientDir, 'upload-helper.zip'),
          'application/zip',
        );
      }
      if (pathname === '/studio-preview' && req.method === 'GET')
        return await file(
          req,
          res,
          path.join(clientDir, 'preview.html'),
          'text/html; charset=utf-8',
        );
      // Workspace assets belong to the authenticated Studio client. The last
      // site may have been trashed, leaving no project to resolve at all.
      const reading = req.method === 'GET' || req.method === 'HEAD';
      if (reading && (/^\/(assets|templates)\//.test(pathname) || pathname === '/prion-hero.png'))
        return await clientFile(req, res, pathname);
      if (reading && pathname.startsWith('/api/media/')) {
        const key = pathname.slice('/api/media/'.length);
        const fontType = fonts.mediaType(key);
        if (fontType) return await file(req, res, path.join(dataDir, 'media', key), fontType, 86400);
      }
      if (reading && (pathname === '/workspace' ||
          (pathname === '/' && !listing().projects.length)))
        return await file(
          req,
          res,
          path.join(clientDir, 'index.html'),
          'text/html; charset=utf-8',
        );
      const requestedProject =
        req.headers['x-prion-project'] ?? url.searchParams.get('project');
      const projectId = requestedProject ?? (listing().defaultId || projects.list().defaultId);
      const globalRoute =
        !pathname.startsWith('/api/') ||
        ['/api/media', '/api/media-ticket'].includes(pathname) ||
        pathname.startsWith('/api/media/');
      if (
        !projects.has(
          projectId,
          globalRoute || (pathname === '/api/export' && req.method === 'GET'),
        )
      )
        throw fail(404, 'Project not found.');
      const project = projectContext(projectId);
      if (pathname.startsWith('/api/')) {
        const scoped = ['/api/live','/api/content','/api/website'].includes(pathname);
        sites.check(projectId, user, req.method === 'POST' && !scoped ? 'edit' : 'read');
      }
      if(pathname==='/api/website'){
        if (!['GET', 'POST'].includes(req.method)) throw fail(405, 'Method not allowed.');
        if(!req.headers['x-prion-project'])throw fail(400,'Choose a project first.');
        const methods=sites.tools(project,user);
        const body=req.method==='GET'?{name:'get_website_settings'}:await readJSON(req);
        if(!Object.hasOwn(methods,body.name)||req.method==='HEAD')throw fail(403,'Action unavailable for this project role.');
        return json(res,200,await methods[body.name].run(body.args||{}));
      }
      if(pathname==='/api/media-library'){
        if (!req.headers['x-prion-project'])throw fail(400,'Choose a project to access media.');
        if(req.method==='GET')return json(res,200,{items:mediaLibrary.list(projectId,project.snapshot())});
        if(req.method==='POST'){
          const update=await readJSON(req);
          return json(res,200,{items:mediaLibrary.edit(projectId,project.snapshot(),update)});
        }
        throw fail(405,'Method not allowed.');
      }
      if (pathname === '/api/drafts') {
        if (!req.headers['x-prion-project'] || !project.templateId)
          throw fail(400, 'Choose a template project first.');
        if (req.method === 'GET') return json(res, 200, drafts.read(project, user));
        if (req.method !== 'POST') throw fail(405, 'Method not allowed.');
        const body = await readJSON(req);
        return json(res, 200, drafts.write(projectContext(projectId), user, body));
      }
      if (pathname === '/api/brief') {
        if (!req.headers['x-prion-project'])
          throw fail(400, 'Select the project first.');
        if (!['GET', 'POST'].includes(req.method))
          throw fail(405, 'Method not allowed.');
        const body =
          req.method === 'GET' ? { action: 'read' } : await readJSON(req);
        if (!body || typeof body.action !== 'string')
          throw fail(400, 'Choose a brief action.');
        return json(res, 200, await briefs.run(project, user, body, mcp.links));
      }
      if (pathname === '/api/template-design') {
        if (!req.headers['x-prion-project'])
          throw fail(400, 'Choose a project before opening its template.');
        const request =
          req.method === 'GET' ? { action: 'read' } : await readJSON(req);
        if(request?.action==='save'){
          // Manual Studio edits use one round trip through the same validation,
          // version and transaction checks as the explicit approval flow.
          if (request.teamSource || request.proposalSource || request.token ||
              !Number.isSafeInteger(request.version) || request.version < 0)
            throw fail(400,'A manual edit needs its original design revision.');
          // Rebase the undo stack in Studio before accepting a newer revision.
          if ((project.select.get(DESIGN)?.version ?? 0) !== request.version)
            throw fail(409, 'The design changed. Refresh the saved revision.');
          const actor='studio:'+user.userId;
          const ticket=designService.run(project,actor,user.displayName,{
            action:'preview',version:request.version,design:request.design
          });
          return json(res,200,designService.run(project,actor,user.displayName,{
            action:'apply',version:request.version,token:ticket.token
          }));
        }
        const teamGuard=briefs.reviewGuard(project,user,request?.teamSource,mcp.links);
        const guard=request?.proposalSource ? () => {
          mcp.links.verifyProposal(project,user,request.proposalSource);
          teamGuard?.();
        } : teamGuard;
        return json(
          res,
          200,
          designService.run(
            project,
            'studio:' + user.userId,
            user.displayName,
            request,
            undefined,
            guard,
          ),
        );
      }
      const {
        rows,
        people,
        pulse,
        insert,
        update,
        select,
        registry,
        corePages,
        defaults,
      } = project;
      if (pathname === '/api/source-preview' && req.method === 'GET') {
        const bundle = projectSource.preview(
          projectId,
          url.searchParams.get('files') === '1',
        );
        if (bundle.files) {
          bundle.files['server/source-preview-entry.tsx'] = await readFile(
            new URL('./source-preview-entry.tsx', import.meta.url),
            'utf8',
          );
          bundle.compiler = JSON.parse(
            await readFile(
              path.join(clientDir, 'assets/source-preview/manifest.json'),
              'utf8',
            ),
          );
        }
        return json(res, 200, bundle);
      }
      if (pathname === '/api/search-index' && req.method === 'GET') {
        const values = project.snapshot();
        return json(res, 200, buildSearchIndex(values));
      }
      if (pathname === '/api/mcp-links') {
        if (req.method === 'GET')
          return json(res, 200, { links: mcp.links.list(projectId, user),proposals:mcp.direct.list(projectId,user) });
        if (req.method !== 'POST')
          return json(res, 405, { error: 'Method not allowed' });
        const body = await readJSON(req);
        if(['review-direct','resolve-direct','approve-direct','discard-direct'].includes(body?.action))
          return json(res,200,mcp.direct.handle(projectId,user,body));
        if (body?.action === 'change-access')
          return json(res, 200, mcp.links.changeAccess(projectId, user, body));
        if(body?.action==='reconnect-proposal')
          return json(res,200,mcp.links.reconnect(projectId,user,body.id));
        if(body?.action==='discard-design-proposal')
          return json(res,200,mcp.links.discardDesign(projectId,user,body));
        if(['review-website','approve-website','discard-website','copy-website','merge-website'].includes(body?.action))
          return json(res,200,mcp.links.website(projectId,user,body));
        if (body?.action === 'template-draft')
          return json(res, 200, mcp.links.takeDraft(projectId, user, body.id, body.recover===true,body));
        if (body?.action === 'prepare-developer')
          return json(res, 200, mcp.links.prepareDeveloper(projectId, user, body));
        if (body?.action === 'revoke') {
          mcp.links.revoke(projectId, body.id);
          return json(res, 200, { links: mcp.links.list(projectId, user) });
        }
        if (body?.action === 'reveal')
          return json(res, 200, mcp.links.reveal(projectId, user, body.id));
        return json(res, 201, mcp.links.create(projectId, user, body));
      }
      if (pathname === '/api/live') {
        if (req.method === 'GET') {
          if (
            live.connect(req, res, {
              project: projectId,
              user,
              clientId: url.searchParams.get('clientId'),
              canvas: url.searchParams.get('canvas') === '1',
              page: url.searchParams.get('page'),
            })
          )
            return;
          throw fail(400, 'Invalid live connection.');
        }
        if (req.method !== 'POST')
          return json(res, 405, { error: 'Method not allowed' });
        const body = await readJSON(req);
        if (['canvas', 'prose', 'motion'].includes(body?.action))
          sites.check(projectId, user, 'edit');
        if(body?.action==='prose'){
          live.prose(projectId,user,body,fail);
          return json(res,200,{ok:true});
        }
        if (body?.action === 'motion') {
          live.motion(projectId,user,body,fail);
          return json(res,200,{ok:true});
        }
        if (body?.action === 'canvas') {
          live.canvas(project, user, body, fail);
          return json(res, 200, {ok:true});
        }
        return live.update(projectId, user, body)
          ? json(res, 200, { ok: true })
          : json(res, 404, { error: 'Live connection not found.' });
      }
      if (pathname === '/api/media-ticket' && req.method === 'POST') {
        if (!media) throw fail(404, 'Direct media is not configured');
        return json(
          res,
          200,
          await media.issueUpload(await readJSON(req), {...user,libraryProject:requestedProject}),
        );
      }
      if (pathname === '/api/pages' && req.method === 'POST') {
        const body = await readJSON(req);
        if (body?.action === 'trash') return json(res,200,{
          pages:project.trash(),canPurge:['owner','team'].includes(sites.role(projectId,user))
        });
        if (body?.action === 'purge') {
          sites.check(projectId,user,'owner');
          return json(res,200,project.purgePage(body.slug,body.saved));
        }
        if (body?.action === 'impact') return json(res,200,impact(project,body.slug));
        if (body?.action === 'sync-chrome') {
          const ids = shareChrome(project, body.page, user.displayName);
          changed(req, projectId, ids);
          return json(res, 200, { pages: ids.length });
        }
        if (body?.action === 'restore') {
          const result = restorePage(project, body.slug, user.displayName, body.saved===true);
          changed(req, projectId, result.ids);
          return json(res, 200, { rows: result.rows });
        }
        if (body?.action === 'delete') {
          const result = deletePage(project, body.slug, user.displayName);
          changed(req, projectId, result.ids);
          return json(res, 200, { rows: result.rows });
        }
        const result = createCustomPage(project, body, user.displayName);
        changed(req, projectId, result.ids);
        return json(res, 201, { page: result.page, rows: result.rows });
      }
      if(pathname==='/api/igem/publish'){
        if(!req.headers['x-prion-project'])throw fail(400,'Choose a project first.');
        if(!['GET','POST'].includes(req.method))throw fail(405,'Method not allowed.');
        const data=req.method==='POST'?await readJSON(req):null;
        return json(res,200,await igemPublisher.request(project,user,data));
      }
      if(pathname==='/api/export/pages-size' && req.method==='GET'){
        if(!requestedProject)throw fail(400,'Choose a project.');
        const values=project.snapshot();
        const hash=createHash('sha256').update(JSON.stringify(values)).digest('hex');
        let cached=estimates.get(projectId);
        if(cached?.hash!==hash){
          const result=bundleExports.estimate(values,templates[values['site:template']]);
          cached={hash,result};
          if(estimates.size>=24)estimates.delete(estimates.keys().next().value);
          estimates.set(projectId,cached);
          result.catch(()=>{if(estimates.get(projectId)===cached)estimates.delete(projectId)});
        }
        return json(res,200,await cached.result);
      }
      if (pathname === '/api/export/website' && req.method === 'POST') {
        const {base='/'}=await readJSON(req);
        if(typeof base!=='string'||base.length>200||!/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(base))
          throw fail(400,'Use a path like / or /my-site/.');
        const values=project.snapshot();
        return await bundleExports.portable({project: projects.list().projects.find(entry=>entry.id===projectId),values,template:templates[values['site:template']],base},res);
      }
      if (pathname === '/api/export/bundles' && req.method === 'POST') {
        const body = await readJSON(req);
        const values = project.snapshot();
        const args = {
          userId: user.userId,
          project: projects
            .list()
            .projects.find((entry) => entry.id === projectId),
          values,
          template: templates[values['site:template']],
          team: body.team,
          year: body.year,
          requiredPages: body.requiredPages,
        };
        if (req.headers.prefer?.includes('respond-async')) {
          res.setHeader('Preference-Applied', 'respond-async');
          return json(res, 202, exportJobs.start(args, body.requestId));
        }
        // Compatibility for older editor tabs; new editors always poll jobs.
        return json(res, 200, await bundleExports.prepare(args));
      }
      const exportJobRoute = /^\/api\/export\/jobs\/([a-f0-9-]{36})$/.exec(
        pathname,
      );
      if (exportJobRoute && req.method === 'GET')
        return json(
          res,
          200,
          exportJobs.get({
            id: exportJobRoute[1],
            userId: user.userId,
            projectId,
          }),
        );

      const bundleRoute =
        /^\/api\/export\/bundles\/([a-f0-9-]{36})\/(source|assets|media)$/.exec(
          pathname,
        );
      if (bundleRoute && req.method === 'GET')
        return await bundleExports.download({
          id: bundleRoute[1],
          key: bundleRoute[2],
          userId: user.userId,
          projectId,
          res,
        });
      if (pathname === '/api/export' && req.method === 'GET') {
        const values = project.snapshot();
        return json(res, 200, {
          format: 'prion-wiki-snapshot',
          version: 1,
          exportedAt: new Date().toISOString(),
          project: projects.list().projects.find((p) => p.id === projectId),
          values,
        });
      }
      if (pathname === '/api/content') {
        if (req.method === 'GET')
          return json(res, 200, {
            projectId,
            rows: resolveContentRows(defaults(), rows.all()),
            people: people.all(Date.now() - 20000),
          });
        if (req.method !== 'POST')
          return json(res, 405, { error: 'Method not allowed' });
        const body = await readJSON(req);
        if (!body || typeof body !== 'object')
          throw fail(400, 'Invalid content');
        if (body.presence) {
          pulse.run(user.userId, user.displayName, Date.now());
          db.prepare('DELETE FROM project_presence WHERE seen<?').run(
            Date.now() - 86400000,
          );
          db.prepare('DELETE FROM presence WHERE seen<?').run(
            Date.now() - 86400000,
          );
          return json(res, 200, { ok: true });
        }
        sites.check(projectId, user, 'edit');
        let { id, value, version } = body;
        if (
          typeof id !== 'string' ||
          id === CUSTOM_PAGES ||
          id === REMOVED_PAGES ||
          id === 'site:template' ||
          id === 'site:appearance' ||
          id === 'site:design' ||
          id === 'site:website' ||
          id === 'site:meta-title' ||
          id === 'site:meta-description' ||
          !Object.hasOwn(defaults(), id) ||
          typeof value !== 'string' ||
          (!value.trim() &&
            !id.startsWith('template:') &&
            !id.endsWith(':summary') &&
            !['intro', SITE_MENU, 'ai:brief'].includes(id)) ||
          (id.startsWith('layout:')
            ? (() => {
                try {
                  return JSON.stringify({ ...JSON.parse(value), customCss: '' })
                    .length;
                } catch {
                  return Infinity;
                }
              })()
            : value.length) >
            (siteFieldLimit(id) ?? (id === 'ai:brief'
                  ? 8000
                  : id.startsWith('layout:')
                    ? 1024 * 1024
                    : id.startsWith('wiki:')
                      ? 12000
                      : 2000)) ||
          !Number.isInteger(version) ||
          version < 0
        )
          throw fail(400, 'Invalid content');
        if(isTextField(id)){
          const current=select.get(id);
          if(current && current.version!==version){
            value=mergeField(project.textRevision(id,version),current.value,value,id,fail);
            if(value===current.value)return json(res,200,current);
            if(value.length>(id.startsWith('wiki:')?12000:2000) ||
              (!value.trim()&&!id.startsWith('template:')&&!id.endsWith(':summary')&&id!=='intro'))
              throw fail(400,'The merged text is empty or exceeds the field limit.');
            version=current.version;
          }
        }
        if ((id==='site:header'||id===SITE_MENU) && version!==(select.get(id)?.version??0)) {
          try { if(value)JSON.parse(value); } catch { throw fail(400,'Invalid settings'); }
          ({value,version}=project.mergeSetting(id,version,value));
          const latest=select.get(id);
          if(latest?.value===value)return json(res,200,latest);
          if(value.length>(id===SITE_MENU?24000:128*1024))throw fail(400,'Combined settings exceed the size limit.');
        }
        if (id === SITE_MENU && value) {
          let menu;
          try {
            menu = JSON.parse(value);
          } catch {}
          if (!validMenu(menu)) throw fail(400, 'Invalid menu');
        }
        if (id === 'site:header') {
          let header;
          try {
            header = JSON.parse(value);
          } catch {}
          if (!validHeader(header)) throw fail(400, 'Invalid header settings');
          const destinations = new Set([
            '/',
            ...corePages.map((p) => '/' + p.slug),
            ...parseCustomPages(registry()).map((p) => '/' + p.slug),
          ]);
          if (
            (header.brandHref &&
              !linkAllowed(header.brandHref, destinations)) ||
            header.links?.some((link) => !linkAllowed(link.href, destinations))
          )
            throw fail(
              400,
              'A header link points to a page that does not exist in this project.',
            );
        }
        const isLayout = id.startsWith('layout:');
        let layout;
        if (isLayout) {
          if (req.headers['x-prion-layout-protocol'] !== LAYOUT_WRITE_PROTOCOL)
            throw fail(
              409,
              'This editor tab is out of date. Reload before saving this page. Your saved content has not been changed.',
            );
          try {
            layout = JSON.parse(value);
          } catch {}
        }
        if (
          id === 'order' &&
          !/^(1,2,3|1,3,2|2,1,3|2,3,1|3,1,2|3,2,1)$/.test(value)
        )
          throw fail(400, 'Invalid topic order');
        if(!isLayout) {
          const current=select.get(id);
          if(current && current.version>version && current.value===value)return json(res,200,current);
        }
        const ids = isLayout
          ? commitLayout(project, {
              id,
              version,
              author: user.displayName,
              layout,
              serialized: value,
              allowMerge: true,
            })
          : (version === 0
                ? insert.run(id, value, user.displayName)
                : update.run(value, user.displayName, id, version)
              ).changes
            ? [id]
            : null;
        if (!ids)
          return json(res, 409, {
            error:
              'Someone updated this section. Your draft is kept; review the latest version before saving again.',
          });
        changed(req, projectId, ids);
        return json(res, 200, select.get(id));
      }
      if (pathname === '/api/media' && req.method === 'POST') {
        if (media)
          throw fail(409, 'Request a direct media upload authorization first.');
        if (uploads >= 2)
          throw fail(
            429,
            'Two uploads are already running. Please retry shortly.',
          );
        const name = (url.searchParams.get('name') || '').slice(0, 180),
          ext = name.split('.').pop().toLowerCase(),
          size = Number(req.headers['content-length']);
        if (!mediaTypes[ext]) throw fail(400, 'Unsupported media type');
        if (!Number.isSafeInteger(size) || size < 16 || size > 25 * 1024 * 1024)
          throw fail(413, 'Upload a file between 16 bytes and 25 MB.');
        const key = randomUUID() + '.' + ext,
          filename = path.join(dataDir, 'media', key);
        let handle,
          total = 0,
          header = Buffer.alloc(0),
          verified = false,
          complete = false;
        uploads++;
        try {
          handle = await open(filename, 'wx');
          for await (const chunk of req) {
            total += chunk.length;
            if (total > size) throw fail(413, 'Upload exceeds declared size');
            if (!verified) {
              header = Buffer.concat([header, chunk]);
              if (header.length < 16) continue;
              if (!matchesMedia(ext, header))
                throw fail(400, 'File contents do not match extension');
              verified = true;
              await handle.writeFile(header);
              header = null;
            } else await handle.writeFile(chunk);
          }
          if (!verified || total !== size) throw fail(400, 'Incomplete upload');
          complete = true;
        } finally {
          await handle?.close();
          if (!complete) await unlink(filename).catch(() => {});
          uploads--;
        }
        await recordUpload(requestedProject,key,name,size);
        return json(res, 200, {
          url: '/api/media/' + key,
          name,
          type: mediaTypes[ext],
          size,
        });
      }
      if (
        pathname.startsWith('/api/media/') &&
        ['GET', 'HEAD'].includes(req.method)
      ) {
        const key = pathname.slice('/api/media/'.length);
        if (!/^[a-f0-9-]+\.[a-z0-9]+$/.test(key))
          throw fail(404, 'File not found');
        if (url.searchParams.has('preview')) {
          const preview = await imagePreview(
            key,
            Number(url.searchParams.get('preview')),
          );
          return await file(req, res, preview, 'image/webp', 600);
        }
        // Parent-side Custom HTML resolution needs authenticated bytes, not a
        // cross-origin redirect. Keep the opaque frame isolated from this API.
        if (url.searchParams.get('inline') === '1') {
          const type = mediaTypes[key.split('.').pop()];
          if (!type || !/^(image|audio|video)\//.test(type))
            throw fail(400, 'Inline resolution supports images, audio and video only');
          return await file(
            req,
            res,
            path.join(dataDir, 'media', key),
            type,
            600,
          );
        }
        if (media) {
          res.writeHead(302, {
            Location: await media.readURL(key, user),
            'Cache-Control': 'private, no-store',
          });
          return res.end();
        }
        return await file(
          req,
          res,
          path.join(dataDir, 'media', key),
          mediaTypes[key.split('.').pop()] || 'application/octet-stream',
        );
      }
      if (pathname.startsWith('/api/')) throw fail(404, 'API route not found');
      if (!['GET', 'HEAD'].includes(req.method))
        throw fail(405, 'Method not allowed');
      const normal = pathname.replace(/\/$/, '') || '/';
      if (
        normal === '/' ||
        [...corePages, ...parseCustomPages(registry())].some(
          (p) => '/' + p.slug === normal,
        )
      )
        return await file(
          req,
          res,
          path.join(clientDir, 'index.html'),
          'text/html; charset=utf-8',
        );
      return await clientFile(req, res, pathname);
    } catch (error) {
      if (!res.headersSent)
        json(res, error.status || 500, {
          error: error.status ? error.message : 'Server error. Please retry.',
          ...(error.status === 422 && Array.isArray(error.mediaIssues)
            ? { mediaIssues: error.mediaIssues }
            : {}),
        });
      else res.destroy();
    }
  });
  server.requestTimeout = media
    ? Number(environment.MEDIA_UPLOAD_TIMEOUT_SECONDS || 1800) * 1000
    : 60000;
  server.headersTimeout = 15000;
  server.on('close', () => {
    stopCompaction();
    mcp.close();
    igemPublisher.close();
    exportJobs.close();
    bundleExports.close();
    journal.close();
    db.close();
  });
  // Open event streams would otherwise keep close() waiting forever.
  const close = server.close.bind(server);
  server.close = (callback) => {
    live.closeAll();
    mcp.closeStreams();
    return close(callback);
  };
  return server;
}
