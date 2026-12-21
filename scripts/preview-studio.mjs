// Loopback-only fixture for the built Studio application. No production settings.
import { generateKeyPair, SignJWT } from 'jose';
import { createAppServer } from '../selfhost-dist/server/app.mjs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
const host = '127.0.0.1';
export async function localEditor(
  port = 4174,
  dataDir = fileURLToPath(
    new URL('../work/local-preview-data/', import.meta.url),
  ),
  publisherAdapter,
) {
  let authority = host + ':' + port;
  let local = 'http://' + authority;
  const environment = {
    CF_ACCESS_TEAM_DOMAIN: 'https://example.cloudflareaccess.com',
    CF_ACCESS_AUD: randomUUID(),
    MCP_ORIGIN: local,
    CF_ACCESS_ORIGIN: 'https://' + authority,
  };
  const keys = await generateKeyPair('RS256');
  async function fixtureIdentity() {
    return new SignJWT({ email: 'studio@local.test' })
      .setProtectedHeader({ alg: 'RS256' })
      .setSubject('studio-local-editor')
      .setIssuer(environment.CF_ACCESS_TEAM_DOMAIN)
      .setAudience(environment.CF_ACCESS_AUD)
      .setIssuedAt()
      .setExpirationTime('2h')
      .sign(keys.privateKey);
  }
  let identity = await fixtureIdentity();
  const renewal = setInterval(async () => {
    identity = await fixtureIdentity();
  }, 3600000);
  renewal.unref();
  const server = await createAppServer({
    environment,
    keyOverride: keys.publicKey,
    publisherAdapter,
    dataDir,
    clientDir: fileURLToPath(
      new URL('../selfhost-dist/client/', import.meta.url),
    ),
  });
  const [serve] = server.listeners('request');
  server.off('request', serve);
  server.on('request', (req, res) => {
    const { origin, host: requestedHost } = req.headers;
    const readOnly = req.method === 'GET' || req.method === 'HEAD';
    const crossSite = ['cross-site', 'same-site'].includes(
      req.headers['sec-fetch-site'],
    );
    const topNavigation =
      req.headers['sec-fetch-mode'] === 'navigate' &&
      req.headers['sec-fetch-dest'] === 'document';
    if (
      requestedHost !== authority ||
      !/^\/(?!\/)/.test(req.url) ||
      (!readOnly &&
        origin !== local &&
        !(origin === undefined && /^\/mcp(?:\?|\/|$)/.test(req.url))) ||
      (origin && origin !== local && req.url.startsWith('/api/')) ||
      (crossSite && !topNavigation && !/^\/(assets|templates)\//.test(req.url))
    ) {
      res.writeHead(403);
      return res.end('Local Studio requests only.');
    }
    if (
      ['/auth/login', '/auth/logout', '/cdn-cgi/access/logout'].includes(
        req.url.split('?')[0],
      )
    ) {
      res.writeHead(302, { Location: '/workspace' });
      return res.end();
    }
    if (origin === local) req.headers.origin = environment.CF_ACCESS_ORIGIN;
    req.headers['cf-access-jwt-assertion'] = identity;
    return serve.call(server, req, res);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  authority = host + ':' + server.address().port;
  local = 'http://' + authority;
  server.once('close', () => clearInterval(renewal));
  return server;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const server = await localEditor(
    Number(process.env.STUDIO_PREVIEW_PORT || 4174),
  );
  console.log(
    'Local Studio http://127.0.0.1:' + server.address().port + '/workspace',
    'pid',
    process.pid,
  );
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => {
      server.close();
      server.closeAllConnections();
    });
}

// Preserve coverage for existing artboard bookmarks without adding a mode switch to Edit.
export async function openLegacyArtboard(page) {
  const url = new URL(page.url());
  url.searchParams.delete('design');
  url.searchParams.set('manual', '1');
  await page.goto(url.href);
  await page.locator('.studio-stage').waitFor();
}
