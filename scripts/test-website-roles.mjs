import assert from 'node:assert/strict';
import { temporaryWorkspace } from './test-scratch.mjs';
import path from 'node:path';
import { generateKeyPair, SignJWT } from 'jose';
import { createAppServer } from '../selfhost-dist/server/app.mjs';
const keys = await generateKeyPair('RS256');
const environment = {
  CF_ACCESS_TEAM_DOMAIN: 'https://example.cloudflareaccess.com',
  CF_ACCESS_AUD: 'mcp-test',
  IGEM_PUBLISHER_EMAIL: 'bob@example.com',
  CF_ACCESS_ORIGIN: 'https://editor.example.com',
};
const jwt = await new SignJWT({ email: 'ada@example.com' })
  .setProtectedHeader({ alg: 'RS256' })
  .setSubject('ada')
  .setIssuer(environment.CF_ACCESS_TEAM_DOMAIN)
  .setAudience(environment.CF_ACCESS_AUD)
  .setIssuedAt()
  .setExpirationTime('10m')
  .sign(keys.privateKey);
const bobJwt = await new SignJWT({ email: 'bob@example.com' })
  .setProtectedHeader({ alg: 'RS256' })
  .setSubject('bob')
  .setIssuer(environment.CF_ACCESS_TEAM_DOMAIN)
  .setAudience(environment.CF_ACCESS_AUD)
  .setIssuedAt()
  .setExpirationTime('10m')
  .sign(keys.privateKey);
const dataDir = await temporaryWorkspace('mcp-test');
let server = await createAppServer({
  environment,
  dataDir,
  clientDir: path.resolve('selfhost-dist/client'),
  keyOverride: keys.publicKey,
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
let origin = 'http://127.0.0.1:' + server.address().port;
const api = (url, body, project, as = jwt) =>
  fetch(origin + url, {
    method: body ? 'POST' : 'GET',
    headers: {
      origin: environment.CF_ACCESS_ORIGIN,
      'X-Prion-Layout-Protocol': '2',
      'cf-access-jwt-assertion': as,
      'Content-Type': 'application/json',
      ...(project ? { 'X-Prion-Project': project } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

const close = () =>
  new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
try {
  const { id } = await (
    await api('/api/projects', {
      action: 'starter',
      name: 'Private',
      starter: 'research',
    })
  ).json();
  const act = (name, args = {}, user = jwt) =>
    api('/api/website', { name, args }, id, user);
  const settings = async () => (await api('/api/website', null, id)).json();
  const set = async (roles) => {
    const s = await settings();
    const r = await act('set_project_access', {
      members: roles.map((role) => ({ email: 'bob@example.com', role })),
      restricted: true,
      ifVersion: s.access.version,
    });
    assert.equal(r.status, 200, await r.text());
  };
  const ai = await (
    await api(
      '/api/mcp-links',
      { mode: 'standard', name: 'Writer', days: 1 },
      id,
      bobJwt,
    )
  ).json();
  const key = new URL(ai.url).searchParams.get('key');
  const tools = () =>
    fetch(origin + '/mcp?key=' + key, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: {},
      }),
    });
  assert.equal((await tools()).status, 200);
  const stream = await api('/api/live?clientId=bob-identity',null,id,bobJwt);
  assert.equal(stream.status,200);
  await set([]);
  await stream.text();
  assert.equal((await tools()).status, 401);
  assert.equal((await api('/api/content', null, id, bobJwt)).status, 403);
  assert(
    !(await (await api('/api/projects', null, null, bobJwt)).json()).projects
      .length,
  );
  await set(['viewer']);
  assert.equal((await api('/api/content',{presence:true},id,bobJwt)).status,200);
  assert.equal((await api('/api/content',{id:'brand',value:'No',version:1},id,bobJwt)).status,403);
  for (const action of ['canvas','motion','prose'])
    assert.equal((await api('/api/live',{action},id,bobJwt)).status,403);
  assert.equal((await api('/api/media-ticket',{},id,bobJwt)).status,403);
  assert.equal((await api('/api/content', null, id, bobJwt)).status, 200);
  assert.equal(
    (await api('/api/pages', { title: 'Denied', slug: 'denied' }, id, bobJwt))
      .status,
    403,
  );
  assert.equal((await tools()).status, 401);
  const direct = (user, body = null) => api('/api/igem/publish', body, id, user);
  assert.equal((await (await direct(jwt)).json()).enabled, false);
  assert.equal((await direct(jwt, { action: 'start' })).status, 403);
  assert.equal((await direct(bobJwt)).status, 403);
  await set(['editor']);
  assert.equal((await direct(bobJwt, { action: 'start' })).status, 403);
  assert.equal((await tools()).status, 200);
  assert.equal((await act('prepare_website_release', {}, bobJwt)).status, 403);
  assert.equal((await act('set_project_access', {}, bobJwt)).status, 403);
  await set(['publisher']);
  assert.deepEqual(await (await direct(bobJwt)).json(), {
    enabled: true, connected: false, job: null,
  });
  assert.equal((await direct(bobJwt, { action: 'start' })).status, 400);
  console.log('PASS direct iGEM publishing requires the designated operator and project publish rights.');
  const preview = await (
    await act('prepare_website_release', {}, bobJwt)
  ).json();
  assert(preview.id);
  assert.equal(
    (
      await act(
        'manage_website_release',
        { operation: 'publish', id: preview.id, ifLive: '' },
        bobJwt,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await act('set_website_domain', {
        domain: 'unauthorized.example',
        ifDomain: '',
      })
    ).status,
    400,
  );
  await close();
  environment.STUDIO_DOMAINS = JSON.stringify({ 'example.test': id });
  server = await createAppServer({
    environment,
    dataDir,
    clientDir: path.resolve('selfhost-dist/client'),
    keyOverride: keys.publicKey,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  assert.equal((await settings()).publication.active, preview.id);
  assert.equal(
    (await act('set_website_domain', { domain: 'example.test', ifDomain: '' }))
      .status,
    200,
  );
  const { get } = await import('node:http');
  const domainGet = (path) =>
    new Promise((resolve, reject) =>
      get(origin + path, { headers: { host: 'example.test' } }, (res) => {
        let s = '';
        res.on('data', (b) => (s += b));
        res.on('end', () => resolve([res.statusCode, s]));
      }).on('error', reject),
    );
  const [code, page] = await domainGet('/');
  assert.equal(code, 200);
  assert(page.includes('href="/contact/"'));
  assert.equal((await domainGet('/contact'))[0], 302);
  assert.equal((await domainGet('/api/content'))[0], 404);
  assert.equal(
    (await act('set_website_domain', { domain: '', ifDomain: 'example.test' }))
      .status,
    200,
  );
  assert.equal((await domainGet('/'))[0], 404);
  const retired = await (await api('/api/projects', {
    action:'create', name:'Delete rights', templateId:'blank',
  })).json();
  const trash = await (await api('/api/projects', {
    action:'delete', id:retired.id,
  })).json();
  const target = trash.deletedProjects.find(p=>p.id===retired.id);
  assert(target.canPurge);
  const forbidden = await (await api('/api/projects',null,null,bobJwt)).json();
  assert.equal(forbidden.deletedProjects.find(p=>p.id===target.id).canPurge,false);
  const purge = {action:'purge',targets:[target]};
  assert.equal((await api('/api/projects',purge,null,bobJwt)).status,403);
  assert.equal((await api('/api/projects',purge)).status,200);
  console.log('PASS project editors cannot permanently delete a project owned by someone else.');
  console.log(
    'PASS project owner, editor, viewer, publisher, MCP revocation, release persistence and custom host routing.',
  );
} finally {
  await close();
}
