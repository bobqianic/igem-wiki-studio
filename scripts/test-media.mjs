import assert from 'node:assert/strict';
import { temporaryWorkspace } from './test-scratch.mjs';
import path from 'node:path';
import { generateKeyPair, SignJWT } from 'jose';
import { createAppServer } from '../selfhost-dist/server/app.mjs';
// Never upload to a developer's running server or replace their homepage.
const environment = {
  CF_ACCESS_TEAM_DOMAIN: 'https://example.cloudflareaccess.com',
  CF_ACCESS_AUD: 'test-media',
  CF_ACCESS_ORIGIN: 'https://editor.example.com',
};
const keys = await generateKeyPair('RS256');
const token = await new SignJWT({ email: 'owner@example.com' })
  .setProtectedHeader({ alg: 'RS256' })
  .setSubject('media-test')
  .setIssuer(environment.CF_ACCESS_TEAM_DOMAIN)
  .setAudience(environment.CF_ACCESS_AUD)
  .setIssuedAt()
  .setExpirationTime('5m')
  .sign(keys.privateKey);
const server = await createAppServer({
  environment,
  dataDir: await temporaryWorkspace('media-test'),
  clientDir: path.resolve('selfhost-dist/client'),
  keyOverride: keys.publicKey,
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const headers = {
  'cf-access-jwt-assertion': token,
  origin: environment.CF_ACCESS_ORIGIN,
  'x-prion-layout-protocol': '2',
};
try {
  const creation = await fetch(origin + '/api/projects', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'create',
      name: 'Media test',
      templateId: 'blank',
    }),
  });
  assert.equal(creation.status, 201);
  headers['x-prion-project'] = (await creation.json()).id;
  async function upload(name, body, auth = true) {
    return fetch(origin + '/api/media?name=' + name, {
      method: 'POST',
      headers: {
        origin: environment.CF_ACCESS_ORIGIN,
        'Content-Type': 'application/octet-stream',
        ...(auth ? headers : {}),
      },
      body,
    });
  }
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jh4kAAAAASUVORK5CYII=',
    'base64',
  );
  const result = await upload('fixture.png', png);
  const saved = await result.json();
  console.log('upload', result.status, saved);
  assert.equal(result.status, 200);
  const get = await fetch(origin + saved.url, { headers });
  assert.equal(get.status, 200);
  assert.deepEqual(Buffer.from(await get.arrayBuffer()), png);
  const range = await fetch(origin + saved.url, {
    headers: { ...headers, Range: 'bytes=0-15' },
  });
  assert.equal(range.status, 206);
  assert.equal((await range.arrayBuffer()).byteLength, 16);
  assert.equal((await fetch(origin + saved.url)).status, 401);
  assert.equal((await upload('fixture.png', png, false)).status, 401);
  assert.equal((await upload('fake.pdf', png)).status, 400);
  assert.equal((await upload('unsafe.html', png)).status, 400);
  const content = await (
    await fetch(origin + '/api/content', { headers })
  ).json();
  const row = content.rows.find((x) => x.id === 'layout:home');
  const version = row?.version || 0;
  const layout = {
    order: ['block-test'],
    nodes: [
      {
        id: 'block-test',
        kind: 'image',
        title: 'Test media',
        body: '',
        src: saved.url,
        caption: 'Verification fixture',
        alt: 'Test',
        span: 6,
        align: 'center',
        background: '#eeeeee',
        padding: 20,
        hidden: false,
      },
    ],
    gap: 24,
    width: 'full',
    sidebar: true,
  };
  async function save(value, v = version) {
    return fetch(origin + '/api/content', {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: 'layout:home',
        value: JSON.stringify(value),
        version: v,
      }),
    });
  }
  assert.equal((await save(layout)).status, 200);
  assert.equal(
    (await save(layout)).status,
    200,
    'Identical retries are idempotent',
  );
  assert.equal(
    (
      await save({
        ...layout,
        nodes: [{ ...layout.nodes[0], title: 'Different upload' }],
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await save(
        {
          ...layout,
          nodes: [{ ...layout.nodes[0], src: 'javascript:alert(1)' }],
        },
        version + 1,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await save(
        { ...layout, order: ['block-test', 'block-test'] },
        version + 1,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await save(
        row
          ? JSON.parse(row.value)
          : { order: [], nodes: [], gap: 0, width: 'full', sidebar: true },
        version + 1,
      )
    ).status,
    200,
  );
  console.log(
    'Media and layout tests passed: upload/download, byte range, auth, type rejection, persistence, conflict rejection, URL validation, duplicate rejection, restore.',
  );
} finally {
  server.close();
  server.closeAllConnections();
}
