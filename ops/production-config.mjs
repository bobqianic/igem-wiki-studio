// Shared by the installer, the Nginx renderer and the production entry point.
// Local preview has its own loopback-only entry point and ephemeral identity.
function hostname(value, key) {
  if (!/^https:\/\/[a-z0-9.-]+$/.test(value || ''))
    throw Error(
      key + ' must be a lowercase HTTPS origin without a path or port.',
    );
  const host = value.slice(8);
  const labels = host.split('.');
  if (
    host.length > 253 ||
    labels.length < 2 ||
    labels.some((s) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s)) ||
    !/[a-z]/.test(labels.at(-1)) ||
    new URL(value).hostname !== host ||
    /(^|\.)example\.(org|net|com)$/.test(host)
  )
    throw Error('Set ' + key + ' to your own fully qualified hostname.');
  return host;
}

export function deployment(env) {
  const editor = hostname(env.CF_ACCESS_ORIGIN, 'CF_ACCESS_ORIGIN');
  const media = hostname(env.MEDIA_ORIGIN, 'MEDIA_ORIGIN');
  if (editor === media) throw Error('Choose distinct editor and media hosts.');
  const team = hostname(
    env.CF_ACCESS_TEAM_DOMAIN?.replace(/\/$/, ''),
    'CF_ACCESS_TEAM_DOMAIN',
  );
  if (
    !/^[^.]+\.cloudflareaccess\.com$/.test(team) ||
    team === 'your-team.cloudflareaccess.com'
  )
    throw Error('Use your Cloudflare Zero Trust team domain.');
  if (!/^[a-f0-9]{64}$/i.test(env.CF_ACCESS_AUD || ''))
    throw Error(
      'Use the 64 hexadecimal characters of the Access application AUD tag.',
    );
  if (env.BIND_ADDRESS && env.BIND_ADDRESS !== '127.0.0.1')
    throw Error(
      'Production Studio must listen on 127.0.0.1 behind the HTTPS proxy.',
    );
  if (env.MCP_ORIGIN) hostname(env.MCP_ORIGIN, 'MCP_ORIGIN');
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw Error('PORT must be an unprivileged TCP port.');
  return { editor, media, port };
}
