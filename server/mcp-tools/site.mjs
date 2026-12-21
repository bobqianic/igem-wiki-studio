import { nativePolicy } from './editable-elements.mjs';
import {
  resolveMenu,
  SITE_MENU,
  newGroupId,
  movePage,
  buildSearchIndex,
  createWebsiteSearch,
  sectionAnchor,
  sectionLinkTargets,
} from '../shared.mjs';
import { sourceNotice } from '../project-source.mjs';

export function siteTools({
  metadata,
  siteData,
  project,
  pageList,
  link,
  seen,
  projectName,
  projectTemplate,
  loadingInfo,
  brief,
  pageGuide,
  pageStatus,
  scopedOnly,
  fail,
  saveMenu,
  page,
  publicOrigin,
  token,
  previewChecklist,
  readLayout,
  describe,
  pageStyles,
}) {
  return {
    get_site_overview: {
      description:
        'Call this first. Returns the project name, the team’s brief for AI assistants, your task, what you may edit, the header menu (groups of pages), every page with its purpose on an iGEM wiki and whether it still has untouched template content, and the recommended workflow.',
      inputSchema: { type: 'object', properties: {} },
      run() {
        const data = siteData();
        const { groups, unplaced } = resolveMenu(data);
        const menuRow = project.select.get(SITE_MENU);
        const menuGroup = new Map(
          groups.flatMap((g) => g.pages.map((p) => [p.slug, g.label])),
        );
        const pages = pageList(project).filter(
          (p) => !link.page || p.slug === link.page,
        );
        seen(link.page || 'home');
        return {
          project: projectName(),
          metadata: metadata(),
          creationPolicy: nativePolicy,
          accessMode: link.mode || 'standard',
          connectionPolicy:
            'Use the direct MCP connector. Do not create local proxies, tunnels, relays or localhost bridges. If direct connection fails, report it and ask for connector configuration.',
          sourceAccess:
            link.mode === 'developer'
              ? sourceNotice
              : 'Source tools require confirmed Developer access in Studio.',
          template: project.templateId || 'classic',
          projectTemplate: projectTemplate(),
          loadingAnimation: loadingInfo(),
          teamBrief:
            brief() ||
            'No brief yet. Ask the user for the project facts you need (organism, goal, results, team) rather than guessing.',
          yourTask:
            link.task || 'No specific task: follow the user’s instructions.',
          scope: link.mode === 'readonly'
            ? link.page
              ? 'Read only. Page content is limited to ' + link.page + '. Shared settings and navigation are visible.'
              : 'Read only. Inspect the saved project and team feedback. No changes or drafts allowed.'
            : link.mode === 'template'
            ? 'Create or edit a private draft. Only the owner can apply changes.'
            : link.page
            ? `You may edit only the "${link.page}" page and cannot change the menu or pages.`
            : 'You may edit every page, the header menu, and add or delete pages.',
          menu: {
            version: menuRow?.version || 0,
            groups: groups.map((g) => ({
              group: g.label,
              pages: g.pages.map((p) => p.slug),
            })),
            notInMenu: unplaced.map((p) => p.slug),
          },
          pages: pages.map((p) => ({
            slug: p.slug,
            title: p.title,
            custom: p.custom,
            menuGroup:
              p.slug === 'home' ? '(home)' : menuGroup.get(p.slug) || null,
            purpose:
              pageGuide[p.slug] ||
              (p.custom ? 'A page the team created.' : 'A template page.'),
            ...pageStatus(p.slug),
          })),
          workflow: link.mode === 'readonly' ? [
            'Use list_pages, get_page and get_page_styles to inspect saved content.',
            'Use get_preview_url to view the saved page. Keep this URL private.',
            'Report findings to the user. This link cannot make changes.',
          ] : [
            'Read the brief and your task; ask the user if essential facts are missing.',
            'get_page for each page you will change.',
            'get_project_template to inspect the current appearance; includeStyles=true returns template CSS.',
            'get_loading_animation / update_loading_animation configure the exported website’s visitor entrance animation, including first visit only, uploaded image and minimum display time. Project-wide Full access is sufficient. preserve the returned version and prepare a fresh export after saving.',
            'get_page_styles before styling a page: shared, template and page CSS plus section style settings in one read-only response.',
            'Use update_text for existing template fields. Create individual objects with insert_canvas_elements. Check get_editability_report before handoff.',
            'Keep headings short and informative: they form the page index.',
            'The current design is projectTemplate.appearance, not the legacy template field. set_page_sidebar toggles the section index, including Blank content restyled with Luca; pass the version from get_page.',
            'Use get_preview_url and follow its inspection checklist: scroll through the entire page to the footer on desktop and mobile, check lazy-loaded/nested content, then capture full-page or overlapping screenshots. State explicitly if your check was partial.',
            'Summarise what you changed and any [TODO] placeholders left for the team.',
          ],
        };
      },
    },
    move_page_in_menu: {
      description:
        'Place a page in a header menu group (by group name; a new name creates the group) at an optional position (0 = first), or remove it from the menu with group null.',
      inputSchema: {
        type: 'object',
        properties: {
          slug: { type: 'string' },
          group: { type: ['string', 'null'] },
          position: { type: 'integer' },
          ifVersion: { type: 'integer', description: 'menu.version from get_site_overview' },
        },
        required: ['slug', 'group', 'ifVersion'],
      },
      run({ slug, group, position, ifVersion }) {
        scopedOnly();
        if (slug === 'home' || !pageList(project).some((p) => p.slug === slug))
          throw fail(404, `Page "${slug}" cannot be placed in the menu.`);
        let menu = project.menuAt(ifVersion);
        let target = null;
        if (group !== null && group !== undefined) {
          const label = String(group).trim().slice(0, 40);
          target = menu.groups.find(
            (g) => g.label.toLowerCase() === label.toLowerCase(),
          );
          if (!target) {
            target = { id: newGroupId(menu), label, pages: [] };
            menu = { groups: [...menu.groups, target] };
          }
        }
        saveMenu(
          movePage(menu, slug, target?.id ?? null, position ?? Infinity),
          ifVersion,
        );
        return { ok: true, slug, group: target?.label ?? null };
      },
    },
    set_menu: {
      description:
        'Replace the whole header menu: an ordered list of groups, each with a label and ordered page slugs. Pages left out are not in the menu. Pass ifVersion (menu.version from get_site_overview).',
      inputSchema: {
        type: 'object',
        properties: {
          groups: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                pages: { type: 'array', items: { type: 'string' } },
              },
              required: ['label', 'pages'],
            },
          },
          ifVersion: { type: 'integer' },
        },
        required: ['groups', 'ifVersion'],
      },
      run({ groups, ifVersion }) {
        scopedOnly();
        if (!Array.isArray(groups)) throw fail(400, '`groups` must be a list.');
        const known = new Set(pageList(project).map((p) => p.slug));
        const unknown = groups
          .flatMap((g) => g?.pages || [])
          .filter((slug) => !known.has(slug));
        if (unknown.length)
          throw fail(400, 'Unknown pages: ' + unknown.join(', '));
        saveMenu(
          {
            groups: groups.map((g, i) => ({
              id: 'group-' + (i + 1),
              label: String(g.label ?? '').trim(),
              pages: g.pages,
            })),
          },
          ifVersion,
        );
        return { ok: true };
      },
    },
    get_preview_url: {
      description:
        'Get a private read-only preview of the saved page using the installed template/components. Returns a mandatory full-page inspection checklist. Open directly in your browser, scroll in overlapping steps from header to footer to load and inspect every visible section, check nested content, and repeat on desktop/mobile. One viewport screenshot is not a full preview. Developer source overrides are not shown by this tool. In signed-in Studio, open Preview to build and inspect them before export.',
      inputSchema: {
        type: 'object',
        properties: { page: { type: 'string', description: 'Page slug' } },
        required: ['page'],
      },
      run({ page: slug }) {
        slug = page(slug);
        return {
          url:
            publicOrigin +
            '/mcp/preview?page=' +
            encodeURIComponent(slug) +
            '&key=' +
            encodeURIComponent(token),
          note: "This server cannot take screenshots itself. Render the URL in your browser tool. The URL contains this link's secret key: do not share it.",
          renderingScope:
            'Saved page content and styles with the installed release. Developer source workspace overrides are not rendered by this preview.',
          inspection: {
            viewports: {
              desktop: { width: 1440, height: 900 },
              mobile: { width: 390, height: 844 },
            },
            checklist: previewChecklist,
            completion:
              'Report full or partial coverage, actual viewport sizes, whether the footer/real bottom was reached, interactions checked, and any remaining gaps. Never include the private URL/key in your report.',
          },
        };
      },
    },
    list_pages: {
      description:
        'List the pages of this wiki (slug and title). Page-limited links list only their page.',
      inputSchema: { type: 'object', properties: {} },
      run() {
        const pages = pageList(project).filter(
          (p) => !link.page || p.slug === link.page,
        );
        return { pages, scope: link.page ? 'page' : 'project' };
      },
    },
    search_project: {
      description:
        'Search the current saved wiki content using website search ranking and typo correction. Returns up to one best match per page, with excerpts, editable page slugs and section IDs/links where available. Page-limited links search only their page. Excludes hidden/deleted content and backup/test/scratch pages, as public search does. Does not search source code or PDF file contents. Read get_page before editing results.',
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            minLength: 1,
            maxLength: 200,
            description: 'Words or topic to find in visible page content',
          },
          page: {
            type: 'string',
            description: 'Optional exact Studio page slug from list_pages',
          },
          limit: { type: 'integer', minimum: 1, maximum: 50, default: 10 },
        },
        required: ['query'],
      },
      async run({ query, page: requestedPage, limit = 10 }) {
        if (typeof query !== 'string' || !query.trim() || query.length > 200)
          throw fail(400, 'query must contain 1 to 200 characters.');
        if (!Number.isInteger(limit) || limit < 1 || limit > 50)
          throw fail(400, 'limit must be an integer from 1 to 50.');
        const scope =
          requestedPage === undefined ? link.page : page(requestedPage);
        const data = siteData();
        const values = Object.fromEntries(
          Object.entries(data).map(([id, row]) => [id, row.value]),
        );
        // Filter before ranking and vocabulary preparation: neither excerpts
        // nor typo suggestions may disclose another page through a scoped link.
        const index = buildSearchIndex(values, scope ? { pages: [scope] } : {});
        const found = await createWebsiteSearch(async () => index).search(
          query,
          { limit },
        );
        const results = found.map((result) => {
          const colon = result.id.indexOf(':');
          const slug = result.id.slice(0, colon);
          const key = result.id.slice(colon + 1);
          const { layout } = readLayout(project, slug);
          const section =
            key === 'page'
              ? undefined
              : layout.nodes.find(
                  (node) =>
                    node.id === key ||
                    node.items?.some((item) => node.id + ':' + item.id === key),
                );
          const item = section?.items?.find(
            (item) => section.id + ':' + item.id === key,
          );
          const candidate = section ? sectionAnchor(section.id, item?.id) : '';
          const anchor =
            candidate &&
            sectionLinkTargets(data, slug, layout).some(
              (target) => target.anchor === candidate,
            )
              ? candidate
              : '';
          return {
            ...result,
            page: slug,
            url:
              (slug === 'home' ? '/' : '/' + slug) +
              (anchor ? '#' + anchor : ''),
            ...(section ? { sectionId: section.id } : {}),
            ...(item ? { itemId: item.id } : {}),
          };
        });
        return {
          query: query.trim(),
          scope: scope || 'project',
          count: results.length,
          results,
        };
      },
    },
    get_page: {
      description:
        'Read a page and its editability report, including sections in order (ids, kinds, headings, text, styles) and, for template sections, their editable text fields. Pass includeStyles=true to include the full get_page_styles preview response alongside the content.',
      inputSchema: {
        type: 'object',
        properties: {
          page: { type: 'string', description: 'Page slug' },
          includeStyles: { type: 'boolean', default: false },
        },
        required: ['page'],
      },
      run({ page: slug, includeStyles }) {
        if (includeStyles !== undefined && typeof includeStyles !== 'boolean')
          throw fail(400, 'includeStyles must be a boolean.');
        slug = page(slug);
        const { layout, version } = readLayout(project, slug);
        seen(slug);
        return {
          purpose:
            pageGuide[slug] ||
            (pageList(project).find((p) => p.slug === slug)?.custom
              ? 'A page the team created.'
              : 'A template page.'),
          ...pageStatus(slug),
          ...describe(project, slug, layout, version),
          ...(includeStyles ? { styles: pageStyles(slug) } : {}),
        };
      },
    },
  };
}
