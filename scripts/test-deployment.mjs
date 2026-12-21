import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { request } from 'node:http';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { deployment } from '../selfhost-dist/ops/production-config.mjs';
import { createAppServer } from '../selfhost-dist/server/app.mjs';
import { temporaryWorkspace } from './test-scratch.mjs';

const dataDir = await temporaryWorkspace('production');
const environment = {
  CF_ACCESS_ORIGIN: 'https://studio.team.test',
  CF_ACCESS_TEAM_DOMAIN: 'https://team.cloudflareaccess.com',
  CF_ACCESS_AUD: 'a'.repeat(64),
  MEDIA_ORIGIN: 'https://media.team.test',
  PORT: '4123',
};
assert.equal(deployment(environment).port, 4123);
for (const invalid of [
  { CF_ACCESS_TEAM_DOMAIN: 'https://team.cloudflareaccess.com.fake.test' },
  { CF_ACCESS_TEAM_DOMAIN: 'https://your-team.cloudflareaccess.com' },
  { CF_ACCESS_AUD: 'replace-with-your-application-audience' },
  { CF_ACCESS_AUD: '' },
  { CF_ACCESS_ORIGIN: 'http://studio.team.test' },
  { CF_ACCESS_ORIGIN: 'https://studio.team.test/path' },
  { MEDIA_ORIGIN: environment.CF_ACCESS_ORIGIN },
  { MEDIA_ORIGIN: 'http://media.team.test' },
  { MEDIA_ORIGIN: undefined },
  { MCP_ORIGIN: 'http://media.team.test' },
  { BIND_ADDRESS: '0.0.0.0' },
  { PORT: '1234;other' },
])
  assert.throws(() => deployment({ ...environment, ...invalid }));

const file = path.join(dataDir, 'production.env');
await writeFile(
  file,
  Object.entries(environment)
    .map(([k, v]) => k + '=' + v)
    .join('\n'),
);
const render = (...args) =>
  execFileSync(
    process.execPath,
    ['selfhost-dist/ops/render-nginx.mjs', file, ...args],
    { encoding: 'utf8' },
  );
assert.equal(render('--hosts').trim(), 'studio.team.test media.team.test');
const nginx = render();
assert.match(nginx, /return 308 https:/);
assert.match(nginx, /prion-cloudflare-allow\.conf;\s+deny all;/);
assert.equal(nginx.match(/listen 443 ssl;/g).length, 2);
assert.doesNotMatch(nginx, /__EDITOR_HOST__|__MEDIA_HOST__|127\.0\.0\.1:3000/);
assert.equal(
  nginx.match(/proxy_pass /g).length,
  nginx.match(/proxy_set_header X-Forwarded-Proto https;/g).length,
);

// Exercise the production request path without the preview's injected key.
const server = await createAppServer({
  dataDir,
  clientDir: path.resolve('selfhost-dist/client'),
  environment,
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
function status(url, host = 'studio.team.test', headers = {}) {
  return new Promise((resolve, reject) => {
    request(
      {
        hostname: '127.0.0.1',
        port: server.address().port,
        path: url,
        headers: { host, 'x-forwarded-proto': 'https', ...headers },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    )
      .on('error', reject)
      .end();
  });
}
try {
  assert.equal(
    await status('/workspace', undefined, { 'x-forwarded-proto': 'http' }),
    403,
  );
  assert.equal(
    await status('/mcp', 'media.team.test', { 'x-forwarded-proto': 'http' }),
    403,
  );
  for (const url of [
    '/',
    '/workspace',
    '/api/projects',
    '/studio-preview',
    '/_sites/main/',
    '/mcp',
  ]) {
    assert.equal(await status(url), 401, url);
  }
  assert.equal(
    await status('/api/session', undefined, {
      'cf-access-authenticated-user-email': 'user@team.test',
    }),
    401,
  );
  assert.equal(
    await status('/api/session', undefined, {
      'cf-access-jwt-assertion': 'not-a-jwt',
    }),
    401,
  );
  assert.equal(await status('/mcp', 'media.team.test'), 401);
  assert.equal(await status('/api/projects', 'media.team.test'), 404);
} finally {
  server.close();
  server.closeAllConnections();
}
console.log(
  'PASS production HTTPS, Cloudflare Access, media isolation and rendered Nginx config.',
);
