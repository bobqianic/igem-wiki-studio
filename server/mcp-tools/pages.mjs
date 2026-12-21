import { createHash } from 'node:crypto';

// A deletion also updates links and shared design on other pages. Bind the
// impact confirmation to the saved project, including template text edits.
function removalVersion(project, slug) {
  const revisions = project.rows
    .all()
    .map(({ id, version }) => [id, version])
    .sort();
  return createHash('sha256')
    .update(JSON.stringify([project.id, slug, revisions]))
    .digest('hex');
}
export function pagesTools({
  fail,
  scopedOnly,
  page,
  createCustomPage,
  project,
  author,
  live,
  seen,
  movePageInMenu,
  deletePage,
}) {
  return {
    duplicate_page: {
      description:
        'Duplicate a saved page into a new independent page. Copies layout, text, images and custom CSS, sharing media files. Does not copy unsaved editor drafts. Full access is sufficient.',
      inputSchema: {
        type: 'object',
        properties: {
          source: { type: 'string' },
          title: { type: 'string' },
          slug: { type: 'string' },
          sourceVersion: { type: 'integer' },
        },
        required: ['source', 'title', 'slug'],
      },
      run({ source, title, slug, sourceVersion }) {
        scopedOnly();
        page(source);
        const result = createCustomPage(
          project,
          { source, title, slug, sourceVersion },
          author,
        );
        live.changed(project.id, result.ids, '');
        seen(slug);
        return { ok: true, page: result.page };
      },
    },
    create_page: {
      description:
        'Create a new page with a title and a unique lowercase address (letters, numbers, hyphens). Give menuGroup (a group name) to add it to the header menu; otherwise it is not linked from the menu.',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          slug: { type: 'string' },
          menuGroup: { type: 'string' },
        },
        required: ['title', 'slug'],
      },
      run({ title, slug, menuGroup }) {
        scopedOnly();
        const result = createCustomPage(project, { title, slug }, author);
        live.changed(project.id, result.ids, '');
        if (menuGroup) movePageInMenu({ slug, group: menuGroup });
        seen(slug);
        return {
          ok: true,
          page: { slug: result.page.slug, title: result.page.title },
        };
      },
    },
    delete_page: {
      description:
        'Move a page and its content to Trash and remove structured links. Restore with restore_page. The home page cannot be deleted. First call with inspectOnly true, review affected references and pass its version as ifVersion to confirm.',
      inputSchema: {
        type: 'object',
        properties: {
          slug: { type: 'string' },
          inspectOnly: { type: 'boolean' },
          ifVersion: { type: 'string' },
        },
        required: ['slug'],
      },
      run({ slug, inspectOnly, ifVersion }) {
        scopedOnly();
        if (slug === 'home')
          throw fail(400, 'The home page cannot be deleted.');
        page(slug);
        const version = removalVersion(project, slug);
        if (inspectOnly) return { ...project.impact(slug), version };
        if (version !== ifVersion)
          throw fail(
            409,
            'Conflict. Inspect delete_page with inspectOnly true and pass its version as ifVersion.',
          );
        const result = deletePage(project, slug, author);
        live.changed(project.id, result.ids, '');
        return {
          ok: true,
          removedLinksIn: result.ids.filter((id) => id !== 'pages:custom'),
        };
      },
    },
  };
}
