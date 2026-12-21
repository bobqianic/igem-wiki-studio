// Shared by editor previews, package collection and the publication runtime.
// Only match literal media URLs. No script, filename or path is evaluated.
const mediaURL =
  /(?:https?:\/\/[^\s"'<>\\()]+|\/(?:api\/media|mcp\/media|(?:[\w.-]+\/){0,10}(?:templates|assets\/media))\/[\w./%-]+)\.(?:jpe?g|png|webp|gif|avif|svg|ico|mp4|webm|mp3|wav|ogg)\b(?:[?#][^\s"'<>\\)`,]*)?/gi;

export function mediaReferences(source: string) {
  return [...new Set(source.match(mediaURL) || [])];
}

export function replaceMedia(
  source: string,
  replacements: Map<string, string>,
) {
  return source.replace(
    mediaURL,
    (reference) => replacements.get(reference) ?? reference,
  );
}

export function artworkMedia(a: {
  markup: string;
  css?: string;
  javascript?: string;
}) {
  return mediaReferences([a.markup, a.css, a.javascript].join('\n')).flatMap(
    (ref) => {
      if (ref.startsWith('/mcp/')) return [];
      return [ref.startsWith('/') ? ref.split(/[?#]/)[0] : ref];
    },
  );
}

// Temporary media grants are valid only in the two read-only preview pages.
// Validation on the server, in the editor and during export stays strict.
export function isMediaPreview() {
  return (
    typeof window !== 'undefined' &&
    (window.location?.pathname === '/mcp/preview' ||
      window.location?.pathname === '/studio-preview')
  );
}

export function isTicketedMedia(src: string) {
  if (!isMediaPreview()) return false;
  const relative = src.startsWith(location.origin + '/')
    ? src.slice(location.origin.length)
    : src;
  return /^\/mcp\/media\/[a-f0-9-]{36}\.(?:png|jpeg|jpg|webp|gif|mp4|webm|mp3|wav|ogg|glb|pdf)\?ticket=[a-f0-9-]{36}$/.test(
    relative,
  );
}

export function containsMediaTicket(value: string) {
  return (
    value.includes('/mcp/media/') &&
    /\/mcp\/media\/[a-f0-9-]+\.[a-z0-9]+\?ticket=/i.test(value)
  );
}
