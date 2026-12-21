// Publication policy only: never mutate the project's saved Studio values.
// Match complete slug segments, so scientific pages such as testing-methods
// and contest remain published. Keep this aligned with the search index.
export const isDevelopmentPage = (slug) =>
  /(?:^|-)(?:backup|test|scratch)(?:-|$)/i.test(slug);

export function publicationValues(values, pages = []) {
  const options = values['site:website']
    ? JSON.parse(values['site:website'])
    : null;
  const custom = JSON.parse(values['pages:custom'] || '[]');
  const removed = JSON.parse(values['pages:removed'] || '[]');
  const excludedPages = [
    ...new Set(
      [
        ...pages.map((page) => page.slug),
        ...custom.map((page) => page.slug),
        ...removed,
        ...Object.keys(values)
          .filter((key) => key.startsWith('layout:'))
          .map((key) => key.slice(7)),
      ].filter((slug) =>
        options
          ? options.pages?.[slug]?.draft === true
          : isDevelopmentPage(slug),
      ),
    ),
  ].sort();
  const excluded = new Set(excludedPages);
  const result = Object.fromEntries(
    Object.entries(values).filter(([key]) => {
      const [prefix, slug] = key.split(':');
      return (
        !excluded.has(prefix) &&
        !(
          ['layout', 'copy', 'template', 'wiki'].includes(prefix) &&
          excluded.has(slug)
        )
      );
    }),
  );
  if (excluded.size) {
    // Suppress only links to excluded pages in the publication snapshot.
    // The saved layout still has its original buttons when the page is restored.
    const paths = new Set(
      [...excluded].flatMap((slug) => {
        const o = options?.pages?.[slug];
        return [slug, o?.path, ...(o?.redirects || [])]
          .filter(Boolean)
          .map((s) => '/' + s);
      }),
    );
    const hidden = (href) =>
      typeof href === 'string' &&
      paths.has(href.split(/[?#]/)[0].replace(/\/$/, ''));
    for (const [k, value] of Object.entries(result)) {
      if (k === 'site:design' && value) {
        const design = JSON.parse(value);
        for (const part of [
          ...design.rules,
          ...design.components.flatMap((c) => c.blocks),
          ...design.placements.flatMap((p) => Object.values(p.overrides || {})),
        ])
          for (const field of ['objectLink', 'groupLink'])
            if (hidden(part[field])) part[field] = '';
        result[k] = JSON.stringify(design);
      }
      if (!k.startsWith('layout:') || !value) continue;
      const layout = JSON.parse(value);
      let changed = false;
      for (const node of layout.nodes || []) {
        if (hidden(node.objectLink)) {
          delete node.objectLink;
          changed = true;
        }
        if (hidden(node.linkTo)) {
          if (node.kind === 'button') node.hidden = true;
          delete node.linkTo;
          changed = true;
        }
      }
      if (changed) result[k] = JSON.stringify(layout);
    }
    if (options?.footerLinks)
      result['site:website'] = JSON.stringify({
        ...options,
        footerLinks: options.footerLinks.filter((l) => !hidden(l.href)),
      });
    result['pages:custom'] = JSON.stringify(
      custom.filter((page) => !excluded.has(page.slug)),
    );
    result['pages:removed'] = JSON.stringify([
      ...new Set([...removed, ...excludedPages]),
    ]);
  }
  return { values: result, excludedPages };
}

// Shared by Studio and the offline publisher to prevent a valid site header
// or menu being rejected after the team has already uploaded its assets.
export function siteFieldLimit(key) {
  if (key === 'site:website') return 128 * 1024;
  if (key === 'site:header') return 128 * 1024;
  if (key === 'site:menu') return 24000;
}
