// Field allowlist shared by MCP reads and edits.
export function allowedPageField(page, id) {
  if (id.startsWith('site:') && !['site:title', 'site:summary'].includes(id)) return false;
  if (
    id.startsWith('copy:' + page + ':') ||
    id.startsWith('template:' + page + ':') ||
    /^template:(header|footer):text[0-9]+$/.test(id)
  )
    return true;
  return page === 'home'
    ? /^(headline|intro|feature|featureBody|title[123]|body[123]|home:[a-z0-9-]+)$/.test(
        id,
      )
    : id.startsWith('wiki:' + page + ':') || id.startsWith(page + ':');
}
