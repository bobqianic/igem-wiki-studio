// Shared JSON-RPC test client. Every test supplies its own loopback fixture.
export function studioFixture(origin) {
  let id = 0;
  const api = async (url, data, project) => {
    const r = await fetch(origin + '/api/' + url, {
      method: data ? 'POST' : 'GET',
      headers: {
        origin,
        'content-type': 'application/json',
        'x-prion-layout-protocol': '2',
        ...(project ? { 'x-prion-project': project } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
    const result = await r.json();
    if (!r.ok) throw Error(url + ' ' + r.status + ' ' + result.error);
    return result;
  };
  const project = async (templateId) =>
    (
      await api('projects', {
        action: 'create',
        templateId,
        name: 'Parity ' + templateId,
      })
    ).id;
  const link = async (p, mode, page, workspaceTools=false) => {
    const grant =
      mode === 'developer'
        ? await api('mcp-links', { action: 'prepare-developer' }, p)
        : {};
    const obj = await api(
      'mcp-links',
      {
        name: 'Parity ' + mode,
        days: 1,
        mode,
        page,workspaceTools,
        ...(grant.confirmation
          ? { confirmation: grant.confirmation, confirmDeveloper: true }
          : {}),
      },
      p,
    );
    const key = new URL(obj.url).searchParams.get('key');
    const rpc = async (method, params = {}) => {
      const r = await fetch(origin + '/mcp?key=' + key, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
      });
      const body = await r.json();
      if (body.error || body.result?.isError)
        throw Error(body.error?.message || body.result.content[0].text);
      return body.result;
    };
    await rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'audit', version: '1' },
    });
    const { tools } = await rpc('tools/list');
    const call = async (name, args = {}) =>
      JSON.parse(
        (await rpc('tools/call', { name, arguments: args })).content[0].text,
      );
    return {
      connection: obj.link,
      rpc,
      call,
      tools,
      names: tools.map((t) => t.name),
      schema: (n) => tools.find((t) => t.name === n)?.inputSchema?.properties,
    };
  };

  return { api, project, link };
}
