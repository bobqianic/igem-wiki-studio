import { testTeamBrief } from './check-team-brief.mjs';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { generateKeyPair, SignJWT } from 'jose';
import { createAppServer } from '../selfhost-dist/server/app.mjs';
const keys = await generateKeyPair('RS256');
const environment = {
  CF_ACCESS_TEAM_DOMAIN: 'https://example.cloudflareaccess.com',
  CF_ACCESS_AUD: 'mcp-test',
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
const dataDir = await mkdtemp(path.resolve('work/mcp-test-'));
const server = await createAppServer({
  environment,
  dataDir,
  clientDir: path.resolve('selfhost-dist/client'),
  keyOverride: keys.publicKey,
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = 'http://127.0.0.1:' + server.address().port;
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
let rpcId = 0;
async function rpc(key, method, params, raw = false) {
  const response = await fetch(origin + '/mcp?key=' + key, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
  });
  if (raw) return response;
  assert.equal(response.status, 200, method);
  return (await response.json()).result;
}
async function call(key, name, args) {
  const result = await rpc(key, 'tools/call', { name, arguments: args });
  if (result.isError)
    throw Object.assign(Error(result.content[0].text), { tool: true });
  return JSON.parse(result.content[0].text);
}
const rejects = async (promise, pattern) => {
  const error = await promise.then(
    () => null,
    (e) => e,
  );
  assert.ok(error?.tool, 'expected a tool error');
  assert.match(error.message, pattern);
};
const route = '/api/template-design';
try {
  const create = async (templateId, name) =>
    (
      await (
        await api('/api/projects', { action: 'create', name, templateId })
      ).json()
    ).id;
  const project = await create('regelerate', 'Template test');
  const other = await create('blank', 'Unrelated project');
  await testTeamBrief({
    api,
    create,
    call,
    rejects,
    rpc,
    ada: jwt,
    bob: bobJwt,
  });
  const makeLink = async (name, scope) =>
    new URL(
      (
        await (
          await api('/api/mcp-links', { name, days: 1, ...scope }, project)
        ).json()
      ).url,
    ).searchParams.get('key');
  const key = await makeLink('Design test'),
    limited = await makeLink('Page access', { page: 'home' });
  const read = async (id = project) => (await api(route, null, id)).json();
  const write = async (action, extra, as = jwt) =>
    api(route, { action, ...extra }, project, as);
  const invoke = (tool, input) => call(key, tool, input);
  const { design, version } = await read();
  const recovery = async (p = project, user = jwt) =>
    (await api('/api/drafts', null, p, user)).json();
  const sync = (data, user = jwt) => api('/api/drafts', data, project, user);
  const { account, template } = await recovery();
  const value = {
    page: 'home',
    design: { ...design, theme: { accent: '#125588' } },
    version,
    fromAi: false,
    mode: 'design',
  };
  const body = {
    kind: 'design',
    version: 0,
    mutation: crypto.randomUUID(),
    account,
    template,
    value,
  };
  assert.equal((await api('/api/drafts')).status, 400);
  assert.equal((await sync({ ...body, kind: 'unknown' })).status, 400);
  assert.equal((await sync({ ...body, value: { page: 'home' } })).status, 400);
  assert.equal((await sync(body, bobJwt)).status, 409);
  assert.equal((await sync({ ...body, template: 'other' })).status, 409);
  assert.equal((await sync(body)).status, 200);
  assert.equal((await (await sync(body)).json()).version, 1);
  assert.deepEqual((await recovery()).drafts.design.value, value);
  assert.deepEqual((await recovery(other)).drafts, {});
  assert.deepEqual((await recovery(project, bobJwt)).drafts, {});
  assert.equal(
    (await sync({ ...body, mutation: crypto.randomUUID(), value: null }))
      .status,
    409,
  );
  assert.equal(
    (
      await sync({
        ...body,
        version: 1,
        mutation: crypto.randomUUID(),
        value: null,
      })
    ).status,
    200,
  );
  assert.equal((await sync(body)).status, 409);
  assert.equal((await recovery()).drafts.design.value, null);
  assert.deepEqual((await read()).design, design);
  console.log(
    'Passed private draft ownership, independent projects, idempotent retry and stale-device deletion guards.',
  );
  const start = await invoke('get_template_structure', { page: 'home' });
  const before = await (await api('/api/export', null, project)).json();
  assert.equal(start.version, version);
  assert.deepEqual(start.design, design);
  const title = start.tree.find((n) => n.text?.includes('A gel made'));
  assert.ok(title, 'text from original imported layer');
  const tools = await rpc(limited, 'tools/list', {});
  for (const n of [
    'get_edit_brief',
    'get_template_structure',
    'get_template_artwork',
    'update_template_animation',
    'update_template_artwork',
    'update_template',
    'update_theme',
    'create_component',
    'update_component',
    'preview_changes',
    'apply_template_changes',
    'rollback_changes',
  ]) {
    assert.ok(!tools.tools.some((t) => t.name === n));
  }
  const graphic = start.tree.find((t) => t.tag === 'svg');
  const original = await invoke('get_template_artwork', {
    target: graphic.key,
  });
  assert.match(original.artwork.javascript, /requestAnimationFrame/);
  assert.match(original.artwork.css, /sketch-wash/);
  const visual = {
    version,
    scope: 'home',
    target: graphic.key,
    previewOnly: true,
  };
  const visualPreview = await invoke('update_template_artwork', {
    ...visual,
    artwork: { ...original.artwork, speed: 2 },
  });
  assert.deepEqual(visualPreview.affected, ['home']);
  await rejects(
    invoke('update_template_artwork', {
      ...visual,
      artwork: { markup: '<svg></svg>', javascript: 'const !!!!!' },
    }),
    /JavaScript/,
  );
  await rejects(
    invoke('update_template_animation', {
      ...visual,
      motion: { preset: 'spin', duration: -1 },
    }),
    /duration/,
  );
  await rejects(
    invoke('update_template_artwork', {
      ...visual,
      artwork: { markup: '<div></div>' },
    }),
    /SVG/,
  );
  await rejects(
    invoke('update_template_artwork', {
      ...visual,
      target: title.key,
      artwork: { markup: '<svg></svg>' },
    }),
    /SVG/,
  );
  const draftLink = await makeLink('AI suggestions', { mode: 'template' });
  const draft = await call(draftLink, 'update_template_artwork', {
    ...visual,
    previewOnly: false,
    artwork: { ...original.artwork, speed: 0.5 },
  });
  assert.equal((await read()).version, version);
  await call(draftLink, 'update_template_animation', {
    ...visual,
    motion: { preset: 'rise' },
  });
  const composite = await call(draftLink, 'get_template_structure', {
    page: 'home',
  });
  assert.equal(composite.design.rules[0].artwork.speed, 0.5);
  assert.equal(composite.design.rules[0].motion.preset, 'rise');
  assert.equal(composite.draftExpires, null);
  assert.ok(composite.draftSavedAt);
  const links = await (await api('/api/mcp-links', null, project)).json();
  const link = links.links.find((l) => l.mode === 'template');
  assert.ok(link.pending);
  let secondKey;
  {
    const note = {
      id: 'pin-a',
      body: 'Change heading',
      done: false,
      page: 'home',
      element: title.key,
      instance: '',
      block: '',
      label: 'Heading',
      tag: 'h1',
      excerpt: 'site text',
      section: 'hero',
      style: 'color: blue',
      viewport: [820, 660],
      box: [20, 40, 730, 160],
      point: [0.25, 0.5],
      revision: version,
    };
    const get = (p = project, user = jwt) =>
      api('/api/brief', null, p, user).then((r) => r.json());
    const post = (data, as = jwt) => api('/api/brief', data, project, as);
    const save = {
      action: 'save',
      notes: [note, { ...note, id: 'pin-b', done: true }],
      version: 0,
    };
    assert.equal((await post({ ...save, notes: [note, note] })).status, 400);
    assert.equal((await post(save)).status, 200);
    assert.equal((await post(save)).status, 409);
    assert.deepEqual((await get()).notes, save.notes);
    assert.deepEqual((await get(other)).notes, []);
    assert.deepEqual((await get(project, bobJwt)).notes, []);
    assert.deepEqual(
      (await call(draftLink, 'get_edit_brief', {})).requests,
      [],
    );
    const share = { action: 'share', version: 1, link: link.id };
    assert.equal(
      (
        await post({
          ...share,
          link: links.links.find((l) => l.page === 'home').id,
        })
      ).status,
      403,
    );
    assert.equal((await post({ ...share, version: 0 }, bobJwt)).status, 400);
    assert.equal((await post(share)).status, 200);
    const packet = await call(draftLink, 'get_edit_brief', {});
    assert.equal(packet.stale, false);
    assert.equal(packet.requests.length, 1);
    assert.equal(packet.requests[0].state, 'current');
    assert.equal(packet.requests[0].target.key, title.key);
    assert.deepEqual((await invoke('get_edit_brief', {})).requests, []);
    // Distinct accounts may pin the same object. Only a live proposal
    // reserves it. Sharing pins never exposes another author's work.
    const second = await (
      await api(
        '/api/mcp-links',
        { name: 'Second proposal', days: 1, mode: 'template' },
        project,
        bobJwt,
      )
    ).json();
    secondKey = new URL(second.url).searchParams.get('key');
    const secondShare = { ...share, link: second.link.id };
    const secondNote = { ...note, body: 'Second private instruction' };
    assert.equal(
      (await post({ ...save, notes: [secondNote] }, bobJwt)).status,
      200,
    );
    assert.equal((await post(secondShare, bobJwt)).status, 200);
    const checkSecond = () => call(secondKey, 'get_edit_brief', {});
    assert.deepEqual((await checkSecond()).blocked, []);
    const previewTitle = (key) =>
      call(key, 'preview_changes', {
        version,
        page: 'home',
        rule: { target: title.key, scope: 'home', text: 'New proposal' },
      });
    await previewTitle(draftLink);
    const waiting = await checkSecond();
    assert.deepEqual(waiting.blocked, [1]);
    // Saved proposals still protect overlapping requests after the old timeout.
    const now = Date.now;
    try {
      Date.now = () => now() + 11 * 60000;
      assert.deepEqual((await checkSecond()).blocked, [1]);
    } finally {
      Date.now = now;
    }
    assert.equal(JSON.stringify(waiting).includes(note.body), false);
    await rejects(previewTitle(secondKey), /proposal is pending/);
    const ownLinks = await (
      await api('/api/mcp-links', null, project, bobJwt)
    ).json();
    assert.deepEqual(
      ownLinks.links.find((l) => l.id === second.link.id).brief.blocked,
      [1],
    );
    assert.equal(
      (
        await post(
          {
            ...save,
            version: 1,
            notes: [{ ...secondNote, element: graphic.key }],
          },
          bobJwt,
        )
      ).status,
      200,
    );
    assert.equal(
      (await post({ ...secondShare, version: 2 }, bobJwt)).status,
      200,
    );
    assert.deepEqual((await checkSecond()).blocked, []);
    await call(secondKey, 'preview_changes', {
      version,
      page: 'home',
      rule: { target: graphic.key, scope: 'home', motion: { preset: 'rise' } },
    });
    assert.equal(
      (await post({ ...save, version: 2, notes: [secondNote] }, bobJwt)).status,
      200,
    );
    assert.equal(
      (await post({ ...secondShare, version: 3 }, bobJwt)).status,
      200,
    );
    await rejects(previewTitle(secondKey), /proposal is pending/);
    for (const action of ['generate', 'copy']) {
      const disabled = await post({ action, version: 1 });
      assert.equal(disabled.status, 400);
      assert.match((await disabled.json()).error, /Unknown brief action/);
    }
    assert.equal((await read()).version, version);
    assert.equal(
      (
        await post({
          ...save,
          version: 1,
          notes: [{ ...note, body: 'Private update' }],
        })
      ).status,
      200,
    );
    assert.equal(
      (await call(draftLink, 'get_edit_brief', {})).requests[0].request,
      note.body,
    );
    assert.equal(
      (await post({ action: 'unshare', link: link.id })).status,
      200,
    );
    assert.deepEqual(
      (await call(draftLink, 'get_edit_brief', {})).requests,
      [],
    );
    assert.deepEqual((await checkSecond()).blocked, []);
    await previewTitle(secondKey);
    console.log(
      'Passed overlapping brief guard, privacy, unrelated proposal and release on unshare.',
    );
  }

  const open = { action: 'template-draft', id: link.id };
  assert.equal(
    (await api('/api/mcp-links', open, project, bobJwt)).status,
    403,
  );
  const fromAI = await (await api('/api/mcp-links', open, project)).json();
  assert.equal(fromAI.design.rules[0].artwork.speed, 0.5);
  assert.equal(
    (await write('apply', { version, token: draft.token })).status,
    409,
  );
  const logo = start.tree.find((n) => n.headerPart === 'logo');
  assert.ok(logo?.src);
  assert.ok(start.tree.some((n) => n.headerPart === 'tagline'));
  const footerLogo = start.tree.find((n) => n.footerPart === 'logo');
  const top = start.tree.find((n) => n.footerPart === 'action');
  assert.ok(footerLogo?.src);
  assert.equal(top.text, 'Back to top ↑');
  const headerTarget = start.tree.find((n) => n.headerPart === 'header').key;
  const previewMenu = (navigation, overrides = {}) =>
    invoke('preview_changes', {
      page: 'home',
      version,
      rule: {
        scope: '*',
        target: headerTarget,
        headerLayout: 'center',
        headerGap: 16,
        navigation,
        ...overrides,
      },
    });
  const navLink = { id: 'visit', label: 'Visit', href: '/description' };
  const dropdown = { id: 'about', label: 'About', links: [navLink] };
  assert.ok((await previewMenu([dropdown])).previewURL.includes('&draft='));
  await rejects(previewMenu([dropdown, navLink]), /unique/i);
  await rejects(previewMenu([{ ...dropdown, links: [] }]), /dropdown/i);
  await rejects(
    previewMenu([
      { ...dropdown, links: [{ ...navLink, href: 'javascript:void(0)' }] },
    ]),
    /destination/i,
  );
  await rejects(
    previewMenu([{ ...navLink, href: '/does-not-exist' }]),
    /navigation link/i,
  );
  await rejects(previewMenu([], { target: logo.key }), /header container/i);
  const footerTarget = start.tree.find((n) => n.footerPart === 'footer').key;
  const boxPreview = (settings) =>
    invoke('preview_changes', {
      page: 'home',
      version,
      rule: { scope: 'home', target: logo.key, ...settings },
    });
  assert.ok(
    (
      await boxPreview({
        groupId: 'heading-cluster',
        boxWidth: 156,
        boxHeight: 84,
        offsetX: -8,
        offsetY: 13,
        compactBox: { boxWidth: 90, boxHeight: 48 },
      })
    ).previewURL.includes('&draft='),
  );
  await rejects(boxPreview({ groupId: 'bad id' }), /group ID/i);
  await rejects(boxPreview({ boxWidth: 0 }), /width/i);
  await rejects(boxPreview({ boxWidth: 6001 }), /width/i);
  assert.ok((await boxPreview({ boxHeight: 6001, compactBox: { boxHeight: 60000 } })).previewURL);
  await rejects(boxPreview({ compactBox: { boxHeight: 60001 } }), /height/i);
  await rejects(boxPreview({ compactBox: { offsetY: -4001 } }), /4000/i);
  await rejects(boxPreview({ offsetX: 1.5 }), /4000/i);
  const footerRule = {
    scope: '*',
    target: footerTarget,
    footerLayout: 'columns',
    footerAlign: 'center',
    footerGap: 18,
    footerPadding: 28,
    footerLinks: [
      {
        id: 'team',
        text: 'Meet us',
        href: '/description',
        linkImage: logo.src,
        linkWidth: 64,
      },
    ],
    footerOrder: ['team', top.key],
  };
  const linksPreview = await invoke('preview_changes', {
    page: 'home',
    version,
    rule: footerRule,
  });
  assert.ok(linksPreview.previewURL.includes('&draft='));
  const badFooter = (patch, pattern) =>
    rejects(
      invoke('preview_changes', {
        page: 'home',
        version,
        rule: { ...footerRule, ...patch },
      }),
      pattern,
    );
  await badFooter(
    {
      footerLinks: [{ id: 'team', text: 'Missing', href: '/not-a-real-page' }],
    },
    /footer link/i,
  );
  await badFooter(
    {
      footerLinks: [
        { id: 'team', text: 'Invalid', href: 'javascript:void(0)' },
      ],
    },
    /footer/i,
  );
  await badFooter({ footerOrder: ['team', 'team'] }, /only once/i);
  await badFooter({ footerGap: -1 }, /spacing/i);
  await badFooter(
    { footerLinks: [{ id: 'bad', linkImage: 'javascript:void(0)' }] },
    /image/i,
  );
  await badFooter({ footerLinks: [{ id: 'bad', linkWidth: -1 }] }, /width/i);
  await badFooter({ target: logo.key }, /footer container/i);
  const foot = await invoke('preview_changes', {
    page: 'home',
    version,
    rule: { scope: '*', target: footerLogo.key, logoSize: 46 },
  });
  assert.ok(foot.previewURL.includes('&draft='));
  await rejects(
    invoke('preview_changes', {
      page: 'home',
      version,
      rule: {
        scope: 'home',
        target: footerLogo.key,
        footerHeading: 'Invalid block',
      },
    }),
    /footer text/i,
  );
  const sizing = { target: logo.key, scope: '*', logoSize: 54 };
  const logoPreview = await invoke('preview_changes', {
    page: 'home',
    version,
    rule: sizing,
  });
  assert.ok(logoPreview.previewURL.includes('&draft='));
  await rejects(
    invoke('preview_changes', {
      page: 'home',
      version,
      rule: { ...sizing, logoSize: 180 },
    }),
    /logo size/i,
  );
  await rejects(
    invoke('preview_changes', {
      page: 'home',
      version,
      rule: { ...sizing, target: title.key },
    }),
    /header logo/i,
  );
  const rule = {
    target: title.key,
    scope: 'home',
    text: 'Edited in template',
    style: { color: '#1208ad' },
  };
  const preview = await invoke('preview_changes', {
    page: 'home',
    version,
    rule,
  });
  assert.ok(preview.previewURL.includes('&draft='));
  assert.equal((await read()).version, version);
  const candidate = await (
    await fetch(
      origin + '/mcp/preview-data?key=' + key + '&draft=' + preview.token,
    )
  ).json();
  assert.equal(
    JSON.parse(candidate.data['site:design'].value).rules[0].text,
    rule.text,
  );
  assert.equal(
    (await write('apply', { version, token: preview.token })).status,
    409,
  );
  const first = await invoke('apply_template_changes', {
    token: preview.token,
    version,
  });
  assert.equal(first.version, version + 1);
  assert.equal((await call(secondKey, 'get_edit_brief', {})).stale, true);
  await rejects(
    call(secondKey, 'preview_changes', {
      version: first.version,
      page: 'home',
      rule,
    }),
    /stale/,
  );
  assert.equal((await api('/api/mcp-links', open, project)).status, 409);
  const combined=await invoke('update_theme', { version, theme: { accent: '#124567' } });
  assert.equal(combined.design.theme.accent,'#124567');
  assert.equal(combined.design.rules.find(r=>r.target===rule.target).text,rule.text);
  await rejects(invoke('update_theme',{version,theme:{accent:'#884455'}}),/changed.*accent/);
  const sidebarAppearance = {
    preset: 'card',
    side: 'right',
    accent: '#446688',
  };
  await rejects(
    invoke('update_theme', {
      version: first.version,
      theme: { sidebarAppearance: { preset: 'card', radius: 999 } },
    }),
    /Invalid sidebar style/,
  );
  const theme = await invoke('update_theme', {
    version: first.version,
    theme: {
      maxWidth: 880,
      heading: '#bb4466',
      sidebar: false,
      sidebarAppearance,
    },
  });
  const inherited = await invoke('get_page', { page: 'home' });
  assert.equal(inherited.pageIndex.enabled, false);
  assert.deepEqual(inherited.pageIndex.effectiveAppearance, sidebarAppearance);
  assert.equal(inherited.pageIndex.styleSource, 'site');
  const component = {
    id: 'cta',
    name: 'Callout',
    blocks: [
      { id: 'col', kind: 'stack' },
      { id: 'intro', kind: 'heading', text: 'A linked heading', parent: 'col' },
    ],
  };
  const placement = { id: 'top', component: 'cta', scope: '*', slot: 'start' };
  const box = {
    x: 24,
    y: 20,
    w: 420,
    h: 54,
    family: 'Georgia, serif',
    runs: [{ text: 'A linked heading', style: { italic: true } }],
  };
  const copyPreview = (canvas, hiddenOn = { home: ['intro'] }) =>
    invoke('create_component', {
      version: theme.version,
      previewOnly: true,
      component: {
        ...component,
        blocks: [{ ...component.blocks[1], parent: undefined, canvas }],
      },
      placement: { ...placement, hiddenOn },
    });
  assert.ok((await copyPreview(box)).previewURL.includes('&draft='));
  const styledBox = {
    ...box,
    styles: [
      {
        path: '',
        values: { 'border-radius': '6px 0px', 'font-size': '45.25px' },
      },
      { path: 'span:1/', values: { color: 'rgb(47, 84, 117)' } },
    ],
  };
  assert.ok((await copyPreview(styledBox)).previewURL.includes('&draft='));
  for (const row of [
    { path: 'span:1/}body{', values: { color: 'red' } },
    {
      path: '',
      values: { 'background-image': 'url(https://example.com/image.png)' },
    },
    { path: '', values: { 'font-size': '12px;display:none' } },
  ])
    await rejects(copyPreview({ ...box, styles: [row] }), /appearance/i);
  await rejects(copyPreview({ ...box, w: -5 }), /dimensions/i);
  await rejects(
    copyPreview({ ...box, family: 'Arial; color:red' }),
    /font family/i,
  );
  await rejects(copyPreview(box, { 'bad slug': ['intro'] }), /visibility/i);
  const created = await invoke('create_component', {
    component,
    version: theme.version,
    placement,
  });
  const placed = await invoke('update_template', {
    version: created.version,
    placements: [
      placement,
      {
        ...placement,
        id: 'second',
        slot: 'end',
        scope: 'home',
        overrides: { intro: { text: 'Custom copy' } },
      },
    ],
  });
  const stack = { page: 'home', source: 'top/intro', rank: 1, relative: true };
  const previewStack = (...stacking) =>
    invoke('update_template', {
      version: placed.version,
      previewOnly: true,
      stacking,
    });
  assert.deepEqual(
    (await previewStack(stack, { ...stack, source: title.key, rank: 2 }))
      .affected,
    ['home'],
  );
  await rejects(previewStack(stack, stack), /unique/i);
  await rejects(
    previewStack({ ...stack, source: 'missing' }),
    /editable object/i,
  );
  await rejects(previewStack({ ...stack, page: '*' }), /page/i);
  await rejects(
    previewStack({ ...stack, rank: 0 }),
    /position|minimum|at least|expected|valid/i,
  );
  const mount = {
    page: 'home',
    source: 'top/intro',
    parent: 'second/col',
    x: 12,
    y: 20,
    w: 220,
    h: 60,
  };
  const previewMounts = (...mounts) =>
    invoke('update_template', {
      version: placed.version,
      previewOnly: true,
      mounts,
    });
  assert.deepEqual((await previewMounts(mount)).affected, ['home']);
  assert.deepEqual((await previewMounts({ ...mount, parent: '' })).affected, [
    'home',
  ]);
  await rejects(previewMounts({ ...mount, parent: 'top/intro' }), /itself/i);
  await rejects(previewMounts({ ...mount, parent: 'second/intro' }), /frame/i);
  await rejects(previewMounts({ ...mount, parent: 'missing' }), /frame/i);
  await rejects(previewMounts({ ...mount, w: -10 }), /bounds/i);
  const styledMove = (values, path = '') =>
    previewMounts({ ...mount, styles: [{ path, values }] });
  assert.deepEqual(
    (
      await styledMove(
        { 'font-weight': '700', color: 'rgb(2, 4, 6)' },
        'span:1/',
      )
    ).affected,
    ['home'],
  );
  await rejects(styledMove({ color: 'red;display:none' }), /appearance/i);
  await rejects(
    styledMove({ 'background-image': 'url(https://example.test/file)' }),
    /appearance/i,
  );
  await rejects(styledMove({ color: 'red' }, 'div}'), /appearance/i);
  await rejects(
    previewMounts(
      { ...mount, source: 'top/col' },
      { ...mount, source: 'second/col', parent: 'top/col' },
    ),
    /itself/i,
  );
  component.blocks[1].text = 'Updated everywhere';
  const edited = await invoke('update_component', {
    version: placed.version,
    component,
  });
  assert.equal(edited.design.placements[1].overrides.intro.text, 'Custom copy');
  assert.equal(
    edited.design.components[0].blocks[1].text,
    'Updated everywhere',
  );
  assert.equal((await read()).version, edited.version);
  assert.equal((await read(other)).design.placements.length, 0);
  const saved = await (await api('/api/export', null, project)).json();
  for (const [id, value] of Object.entries(before.values))
    if (id !== 'site:design') assert.equal(saved.values[id], value);
  const ui = await (
    await write('preview', {
      version: edited.version,
      design: { ...edited.design, theme: { accent: '#ff0000' } },
    })
  ).json();
  assert.equal(ui.affected.length, 20);
  assert.equal(
    (await write('apply', { version: edited.version, token: ui.token }, bobJwt))
      .status,
    409,
  );
  const applied = await (
    await write('apply', { version: edited.version, token: ui.token })
  ).json();
  assert.equal(applied.design.theme.accent, '#ff0000');
  const rep = await invoke('get_template_structure', { page: 'home' });
  assert.equal(rep.design.theme.accent, '#ff0000');
  assert.equal(
    (
      await api(
        '/api/content',
        { id: 'site:design', value: '{}', version: applied.version },
        project,
      )
    ).status,
    400,
  );
  for (const bad of [
    { ...design, theme: { color: 'red;display:none' } },
    { ...design, rules: [{ ...rule, href: 'javascript:void(0)' }] },
    { ...design, rules: [{ ...rule, target: 'notfound' }] },
    { ...design, placements: [placement] },
  ]) {
    assert.equal(
      (await write('preview', { version: applied.version, design: bad }))
        .status,
      400,
    );
  }
  const old = await invoke('rollback_changes', {
    revision: version,
    version: applied.version,
  });
  assert.deepEqual(old.design, design);
  assert.equal(old.version, applied.version + 1);
  const repeat = await invoke('rollback_changes', {
    revision: version,
    version: old.version,
  });
  assert.deepEqual(repeat, old, 'restoring identical content is a no-op');
  const newest = await (
    await write('preview', { version: old.version, design: edited.design })
  ).json();
  const rows = (await (await api('/api/content', null, project)).json()).rows;
  const brand = rows.find((r) => r.id === 'brand');
  assert.equal(
    (
      await api(
        '/api/content',
        { id: 'brand', value: 'Changed elsewhere', version: brand.version },
        project,
      )
    ).status,
    200,
  );
  assert.equal(
    (await write('apply', { version: old.version, token: newest.token }))
      .status,
    409,
  );
  console.log(
    'PASS: MCP and editor share project-scoped template edits, preview ownership, revision checks, component overrides, export, validation and rollback.',
  );
} finally {
  server.close();
  server.closeAllConnections();
}
