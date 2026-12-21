import { randomUUID } from 'node:crypto';
import {
  readDesign,
  sidebarPlan,
  newNode,
  nodeLocked,
  insertNode,
  patchNodes,
  moveBefore,
  applySelectionStyle,
  removeNodes,
} from '../shared.mjs';

export const sidebarStyleSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['preset'],
  properties: {
    preset: { type: 'string', enum: ['card', 'minimal'] },
    start: { type: 'string', enum: ['expanded', 'compact'] },
    side: { type: 'string', enum: ['left', 'right'] },
    markers: { type: 'string', enum: ['lines', 'dots', 'hexagons'] },
    placement: { type: 'string', enum: ['column', 'overlay'] },
    preview: { type: 'string', enum: ['full', 'title', 'off'] },
    numbers: { type: 'boolean' },
    title: { type: 'string', maxLength: 64 },
    background: { type: 'string', pattern: '^#[a-fA-F0-9]{6}$' },
    color: { type: 'string', pattern: '^#[a-fA-F0-9]{6}$' },
    accent: { type: 'string', pattern: '^#[a-fA-F0-9]{6}$' },
    radius: { type: 'integer', minimum: 0, maximum: 28 },
    fontSize: { type: 'integer', minimum: 11, maximum: 20 },
    spacing: { type: 'integer', minimum: 3, maximum: 16 },
  },
};

export function sectionsTools({
  page,
  mediaKinds,
  fail,
  writeLayout,
  accordionItems,
  node,
  seen,
  editableKeys,
  readLayout,
  project,
}) {
  function guardedLayout(slug, expected, change) {
    if (!Number.isSafeInteger(expected) || expected < 0)
      throw fail(409, 'Conflict. Pass ifVersion from get_page.');
    return writeLayout(slug, change, expected);
  }
  const revision = {
    type: 'integer',
    minimum: 0,
    description: 'Current page version from get_page.',
  };
  return {
    add_section: {
      description:
        'Add a section. Default is a heading + paragraph text block placed after `after` (a section id) or at the end. subsection=true makes an H3 subsection. Use kind image/video/embed/button with src or linkTo. Use animation for timeline effects, and video or audio for media. HTML fragments are converted to editable layers. Sandboxed widgets may include iGEM Video Universe, YouTube or Vimeo iframe embeds; keep player query settings such as title=0 and warningTitle=0 and include allow="autoplay; fullscreen; picture-in-picture" on the iframe. No external scripts or fetch. Use kind equation with LaTeX math source in body (no document preamble). Use kind references with references [{id,text,url}] and cite using [@SECTION_ID/ENTRY_ID] or [@SECTION_ID/ENTRY_ID|(Archer et al., 2010)] for a custom label in page text. Use kind "accordion" with `items` for collapsible sections (FAQ-style): readers can open several at once, and opening one never changes the address or scrolls the page.',
      inputSchema: {
        type: 'object',
        properties: {
          page: { type: 'string' },
          heading: { type: 'string' },
          shape: {
            type: 'string',
            enum: [
              'rectangle',
              'ellipse',
              'triangle',
              'diamond',
              'line',
              'arrow',
            ],
          },
          body: { type: 'string' },
          kind: {
            type: 'string',
            enum: [
              'text',
              'image',
              'video',
              'audio',
              'pdf',
              'model',
              'embed',
              'button',
              'section',
              'accordion',
              'equation',
              'references',
              'html',
              'shape',
            ],
          },
          html: { type: 'string' },
          css: { type: 'string' },
          javascript: { type: 'string' },
          references: {
            type: 'array',
            description:
              'For references blocks: entries with stable id, text and optional https URL. Cite using [@SECTION_ID/ENTRY_ID] for numbered citations or [@SECTION_ID/ENTRY_ID|(Archer et al., 2010)] for a custom plain-text label. Both link to the exact reference. get_page linkTargets also includes individual references for ordinary Markdown links, including cross-page links; use the returned href unchanged (encoded percent signs are supported).',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                text: { type: 'string' },
                url: { type: 'string' },
              },
              required: ['id', 'text', 'url'],
            },
          },
          items: {
            type: 'array',
            description:
              'For kind "accordion": the collapsible sections in order. open=true shows one expanded when the page loads.',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                body: { type: 'string' },
                open: { type: 'boolean' },
              },
              required: ['title', 'body'],
            },
          },
          after: {
            type: 'string',
            description: 'Section id to insert after',
          },
          inside: {
            type: 'string',
            description:
              'Text block, frame, template section or accordion id to place this inside. An accordion also requires insideItem.',
          },
          insideItem: {
            type: 'string',
            description:
              'Subsection item id from get_page; required when inside is an accordion.',
          },
          subsection: { type: 'boolean' },
          src: {
            type: 'string',
            description:
              'HTTPS media URL or permanent /api/media/ URL returned by upload tools',
          },
          alt: { type: 'string' },
          caption: { type: 'string' },
          linkTo: { type: 'string' },
          objectLink: { type: 'string', description: 'Make the object clickable without adding a button. Use a page path, get_page linkTargets href, or URL.' },
          linkLabel: { type: 'string' },
        },
        required: ['page', 'heading'],
      },
      run(input) {
        const slug = page(input.page);
        const kind = input.kind || 'text';
        if (
          ![
            'text',
            'button',
            'section',
            'accordion',
            'equation',
            'references',
            'html',
            'shape',
            ...mediaKinds,
          ].includes(kind)
        )
          throw fail(400, 'Unsupported section kind.');
        const heading = String(input.heading ?? '').slice(0, 300);
        const id = randomUUID();
        let label = heading;
        writeLayout(slug, (layout) => {
          const n = {
            ...newNode(id, kind, heading),
            name: (heading || kind).slice(0, 100),
            ...(kind === 'shape' ? { shape: input.shape || 'rectangle' } : {}),
            padding: kind === 'section' ? 24 : 8,
            body: String(input.body ?? '').slice(0, 12000),
            ...(input.subsection ? { headingLevel: 3 } : {}),
            ...(input.src ? { src: String(input.src) } : {}),
            ...(input.alt ? { alt: String(input.alt).slice(0, 1000) } : {}),
            ...(input.caption
              ? { caption: String(input.caption).slice(0, 2000) }
              : {}),
            ...(input.linkTo ? { linkTo: String(input.linkTo) } : {}),
            ...(input.objectLink ? { objectLink: input.objectLink } : {}),
            ...(input.linkLabel
              ? { linkLabel: String(input.linkLabel).slice(0, 150) }
              : {}),
            ...(kind === 'section' ? { layoutMode: 'flow' } : {}),
            ...(kind === 'html'
              ? {
                  html: input.html ?? '',
                  css: input.css ?? '',
                  javascript: input.javascript ?? '',
                  minHeight: 360,
                }
              : {}),
            ...(kind === 'references'
              ? { references: input.references || [] }
              : {}),
            ...(kind === 'accordion'
              ? { items: accordionItems(input.items ?? []) }
              : {}),
          };
          if (input.inside) {
            const parent = node(layout, input.inside);
            if (
              !['section', 'template', 'accordion', 'text'].includes(
                parent.kind,
              )
            )
              throw fail(
                400,
                '`inside` must be a frame, template section or collapsible.',
              );
            if (
              parent.kind === 'accordion' &&
              !parent.items?.some((item) => item.id === input.insideItem)
            )
              throw fail(
                400,
                'Choose a valid insideItem subsection id from get_page.',
              );
            if (nodeLocked(layout, parent.id))
              throw fail(423, 'That section is locked in Studio.');
          }
          if (input.after) node(layout, input.after);
          const parentId =
            input.inside ||
            layout.nodes.find((c) => c.id === 'custom-content')?.id;
          if (parentId && nodeLocked(layout, parentId))
            throw fail(423, 'That section is locked in Studio.');
          label = n.name;
          if (
            input.insideItem !== undefined &&
            (!input.inside || node(layout, input.inside).kind !== 'accordion')
          )
            throw fail(
              400,
              'insideItem requires an accordion inside destination.',
            );
          return insertNode(layout, n, {
            inside: input.inside,
            insideItem: input.insideItem,
            after: input.after,
          });
        });
        seen(slug, id, label);
        return { ok: true, id };
      },
    },
    update_section: {
      description:
        'For large custom HTML code use get_section_code_upload_url (128 KiB); replace_section_text patches a small exact match. Before uploading production code check for unnecessary tests/debug content. Change properties of a section: title, body, items (the full list of collapsible sections for an accordion; keep each existing id to keep it stable), name, hidden, headingLevel (1, 2 or 3), indexLabel, indexHidden, span/tabletSpan/mobileSpan (1-12), minHeight (px), x/freeWidth (%), y/freeHeight (px) for free-placement children, shape (rectangle/ellipse/triangle/diamond/line/arrow), zIndex (integer layer order; higher covers lower within the same container), align, colours (#RRGGBB), spacing, font sizes, src/alt/caption, objectLink (whole object to a page, linkTargets href or URL), linkTo/linkLabel (button). Use null to clear a property.',
      inputSchema: {
        type: 'object',
        properties: {
          page: { type: 'string' },
          id: { type: 'string' },
          changes: { type: 'object' },
        },
        required: ['page', 'id', 'changes'],
      },
      run({ page: slug, id, changes, ifVersion }) {
        slug = page(slug);
        if (!changes || typeof changes !== 'object' || Array.isArray(changes))
          throw fail(400, '`changes` must be an object.');
        const bad = Object.keys(changes).filter((k) => !editableKeys.has(k));
        if (bad.length) throw fail(400, 'Cannot change: ' + bad.join(', '));
        let label = '';
        guardedLayout(slug, ifVersion, (layout) => {
          const target = node(layout, id);
          if (nodeLocked(layout, id))
            throw fail(423, 'That section is locked in Studio.');
          if (
            target.kind === 'template' &&
            ('title' in changes || 'body' in changes)
          )
            throw fail(
              400,
              'Template section text is edited with update_text (see its texts in get_page).',
            );
          if (
            ['x', 'y', 'freeWidth', 'freeHeight'].some(
              (key) => changes[key] !== undefined && changes[key] !== null,
            ) &&
            !target.positioned &&
            changes.positioned !== true &&
            layout.nodes.find((n) => n.id === target.parentId)?.layoutMode !==
              'free'
          )
            throw fail(
              400,
              'x/y/freeWidth/freeHeight only apply inside a free-placement section. For a visual move use move_section with offset: {x, y} in pixels; use span/minHeight to resize in responsive flow.',
            );
          label = target.name || target.title || target.kind;
          const preparedItems =
            'items' in changes
              ? accordionItems(changes.items ?? [])
              : undefined;
          const next = patchNodes(
            layout,
            [id],
            preparedItems ? { items: preparedItems } : {},
          );
          if (preparedItems && next === layout)
            throw fail(
              423,
              'Unlock nested elements before removing their subsection.',
            );
          next.nodes = next.nodes.map((n) => {
            if (n.id !== id) return n;
            const copy = { ...n };
            for (const [key, value] of Object.entries(changes))
              if (key === 'items' && value !== null) copy.items = preparedItems;
              else if (value === null && key === 'span') copy.span = 12;
              else if (value === null) delete copy[key];
              else copy[key] = value;
            return copy;
          });
          return next;
        });
        seen(slug, id, label);
        return { ok: true, id };
      },
    },
    move_section: {
      description:
        'Move any section, including Custom HTML. Use offset: {x, y} for an absolute visual offset in pixels from its normal layout position (negative values allowed; {x:0,y:0} resets). This preserves parent layout, size, content and page order. scope can be all, tablet or mobile. To reorder, provide after (empty string means first); without offset, omitting after also means first. Both may be supplied together. No developer permission is needed.',
      inputSchema: {
        type: 'object',
        properties: {
          page: { type: 'string' },
          id: { type: 'string' },
          after: { type: 'string' },
          ifVersion: revision,
          offset: {
            type: 'object',
            properties: { x: { type: 'number' }, y: { type: 'number' } },
            required: ['x', 'y'],
            additionalProperties: false,
          },
          scope: { type: 'string', enum: ['all', 'tablet', 'mobile'] },
        },
        required: ['page', 'id', 'ifVersion'],
      },
      run({ page: slug, id, after, offset, scope = 'all', ifVersion }) {
        if (
          offset !== undefined &&
          (!offset ||
            typeof offset !== 'object' ||
            Array.isArray(offset) ||
            !Number.isFinite(offset.x) ||
            !Number.isFinite(offset.y) ||
            Object.keys(offset).some((k) => !['x', 'y'].includes(k)))
        )
          throw fail(400, '`offset` must contain finite x and y pixel values.');
        if (!['all', 'tablet', 'mobile'].includes(scope))
          throw fail(400, 'Invalid movement scope.');
        slug = page(slug);
        const currentLayout = readLayout(project, slug).layout;
        node(currentLayout, id);
        if (after) node(currentLayout, after);
        if (nodeLocked(currentLayout, id))
          throw fail(423, 'That section is locked in Studio.');
        guardedLayout(slug, ifVersion, (layout) => {
          const target = node(layout, id);
          if (nodeLocked(layout, id))
            throw fail(423, 'That section is locked in Studio.');
          const siblings = layout.order.filter(
            (other) =>
              other !== id &&
              layout.nodes.find((n) => n.id === other)?.parentId ===
                target.parentId &&
              layout.nodes.find((n) => n.id === other)?.parentItemId ===
                target.parentItemId,
          );
          if (after && !siblings.includes(after))
            throw fail(
              400,
              '`after` must be a section with the same parent and subsection.',
            );
          const next = after
            ? siblings[siblings.indexOf(after) + 1]
            : siblings[0];
          const moved =
            offset !== undefined && after === undefined
              ? layout
              : moveBefore(layout, [id], next ?? null);
          if (offset === undefined) return moved;
          return {
            ...moved,
            customCss: applySelectionStyle(
              moved.customCss || '',
              `[data-layer-id="${id}"]`,
              'translate',
              `${offset.x}px ${offset.y}px`,
              scope,
            ),
          };
        });
        seen(slug, id);
        return {
          ok: true,
          id,
          ...(offset !== undefined
            ? {
                offset,
                scope,
                positioning: 'visual offset; surrounding layout preserved',
              }
            : {}),
        };
      },
    },
    delete_section: {
      description:
        'Delete a custom section (and anything inside it). Template sections are hidden instead so they can be restored in Studio.',
      inputSchema: {
        type: 'object',
        properties: {
          page: { type: 'string' },
          id: { type: 'string' },
          ifVersion: revision,
        },
        required: ['page', 'id', 'ifVersion'],
      },
      run({ page: slug, id, ifVersion }) {
        slug = page(slug);
        guardedLayout(slug, ifVersion, (layout) => {
          node(layout, id);
          const next = removeNodes(layout, [id]);
          if (JSON.stringify(next) === JSON.stringify(layout))
            throw fail(423, 'That section (or something inside it) is locked.');
          return next;
        });
        seen(slug);
        return { ok: true, id };
      },
    },
    style_element: {
      description:
        "Style one element without rewriting the page CSS. `selector` must come from get_page (an element's selector, a section's selector or selectors.heading/body). `styles` maps CSS properties to values; allowed properties: font-family, font-size, font-weight, font-style, color, text-align, line-height, letter-spacing, background-color, border-radius, padding, object-fit, display, rotate, translate, width, max-width, height, max-height, box-sizing. For an image use its exact img selector, width, height:auto and max-height:none; use update_section zIndex on the image layer to stack it. To resize a nested text box, set width and max-width:100% on its exact selector; text reflows without resizing its section. `scope` limits the change to tablet (≤1000px) or mobile (≤760px) screens.",
      inputSchema: {
        type: 'object',
        properties: {
          page: { type: 'string' },
          selector: { type: 'string' },
          styles: { type: 'object' },
          ifVersion: revision,
          scope: { type: 'string', enum: ['all', 'tablet', 'mobile'] },
        },
        required: ['page', 'selector', 'styles', 'ifVersion'],
      },
      run({ page: slug, selector, styles, scope = 'all', ifVersion }) {
        slug = page(slug);
        if (!styles || typeof styles !== 'object' || Array.isArray(styles))
          throw fail(400, '`styles` must map CSS properties to values.');
        const layerId = /^\[data-layer-id="([a-zA-Z0-9-]+)"\]/.exec(
          String(selector),
        )?.[1];
        const live = readLayout(project, slug).layout;
        if (layerId && nodeLocked(live, layerId))
          throw fail(423, 'That section is locked in Studio.');
        guardedLayout(slug, ifVersion, (layout) => {
          if (
            layerId &&
            layout.nodes.some((n) => n.id === layerId) &&
            !live.nodes.some((n) => n.id === layerId)
          )
            throw fail(
              409,
              'The section changed or was deleted. Read get_page again.',
            );
          if (!layerId || !layout.nodes.some((n) => n.id === layerId))
            throw fail(
              400,
              'Use a selector from get_page for a section on this page.',
            );
          if (nodeLocked(layout, layerId))
            throw fail(423, 'That section is locked in Studio.');
          let css = layout.customCss || '';
          for (const [property, value] of Object.entries(styles))
            try {
              css = applySelectionStyle(
                css,
                String(selector),
                property,
                String(value),
                scope,
              );
            } catch (error) {
              throw fail(400, `${property}: ${error.message}`);
            }
          return { ...layout, customCss: css };
        });
        seen(slug, layerId);
        return { ok: true, selector };
      },
    },
    set_page_sidebar: {
      description:
        'Enable or disable the page section index. Reuse the single dedicated same-page chapter menu automatically or choose its navigationId from get_page.pageIndex.menus. Set source to menu, sections, headings or manual (items only). Use placement:overlay to float over full-width artwork without squeezing it. To restore original canvas buttons use enabled:false, navigationId:null. Keeps all content, images, section settings, CSS and the selected template. Read get_page first and pass its version. Pass optional items (replaces pageIndex.settings.items) to edit titles, hover descriptions or visibility by key. Omit description for automatic text or use an empty string for no excerpt. Add a link to a visible section even without a heading using key section:<layerId> and a label. Pass order as an ordered list of keys. Empty arrays restore defaults. Set appearance to a card or minimal object for a page override, {preset:"template"} for this page-specific native layout, or null to inherit the site style. Omit it to keep current settings. Use update_theme with theme.sidebarAppearance for the project default. Colors use #RRGGBB.',
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: 'object',
        properties: {
          page: { type: 'string' },
          enabled: { type: 'boolean' },
          navigationId: {
            type: ['string','null'], maxLength: 512,
            description: 'Bind a dedicated chapter menu from get_page.pageIndex.menus. Its buttons remain saved. To restore the original, use null with enabled:false.',
          },
          source: { type: 'string', enum: ['menu', 'sections', 'headings', 'manual'] },
          appearance: {
            anyOf: [
              { type: 'null' },
              sidebarStyleSchema,
              {
                type: 'object',
                properties: { preset: { const: 'template' } },
                required: ['preset'],
                additionalProperties: false,
              },
            ],
          },
          items: {
            type: 'array',
            maxItems: 512,
            items: {
              type: 'object',
              required: ['key'],
              additionalProperties: false,
              properties: {
                key: { type: 'string', minLength: 1, maxLength: 512 },
                label: { type: 'string', maxLength: 160 },
                description: { type: 'string', maxLength: 500 },
                hidden: { type: 'boolean' },
              },
            },
          },
          order: {
            type: 'array',
            maxItems: 512,
            uniqueItems: true,
            items: { type: 'string', minLength: 1, maxLength: 512 },
          },
          ifVersion: {
            type: 'integer',
            minimum: 0,
            description: 'Current layout version from get_page.',
          },
        },
        required: ['page', 'enabled', 'ifVersion'],
        additionalProperties: false,
      },
      run(args) {
        const slug = page(args.page);
        if (
          Object.keys(args).some(
            (key) =>
              ![
                'page',
                'enabled',
                'navigationId',
                'source',
                'items',
                'order',
                'appearance',
                'ifVersion',
              ].includes(key),
          ) ||
          typeof args.enabled !== 'boolean' ||
          !Number.isInteger(args.ifVersion) ||
          args.ifVersion < 0
        )
          throw fail(
            400,
            'Provide page, boolean enabled, and integer ifVersion from get_page.',
          );
        const current = readLayout(project, slug);
        guardedLayout(slug, args.ifVersion, (layout) => {
          if (
            current.version !== args.ifVersion &&
            // A stale reassertion of the old flag has no delta to merge.
            // Send actual changes through the normal three-way review.
            layout.sidebar === args.enabled &&
            layout.sidebar !== current.layout.sidebar &&
            current.layout.sidebar !== args.enabled
          )
            throw fail(
              409,
              'Conflict. The sidebar visibility changed. Read get_page again.',
            );
          const plan = sidebarPlan(layout, args.enabled, undefined, slug);
          const requested = args.navigationId;
          if (requested === null && args.enabled)
            throw fail(400, 'Restore the original menu with enabled:false and navigationId:null.');
          if (requested != null && !plan.menus.some(menu => menu.id === requested))
            throw fail(400, 'Choose a dedicated chapter menu from get_page.pageIndex.menus.');
          const navigationId = requested === null ? undefined
            : requested ?? layout.pageIndex?.navigationId ?? plan.suggested?.id;
          if (args.source !== undefined && !['menu', 'sections', 'headings', 'manual'].includes(args.source))
            throw fail(400, 'Choose menu, sections, headings or manual.');
          if (args.source === 'menu' && !plan.menus.some(menu => menu.id === navigationId))
            throw fail(400, 'Select a chapter menu from get_page.pageIndex.menus.');
          if (
            !layout.pageIndex && !navigationId && args.source === undefined &&
            args.appearance == null &&
            args.items === undefined &&
            args.order === undefined &&
            readDesign(project.select.get('site:design')?.value).theme
              .sidebar === undefined
          )
            return { ...layout, sidebar: args.enabled };
          const pageIndex = { ...layout.pageIndex, visible: args.enabled };
          if (navigationId) pageIndex.navigationId = navigationId;
          else delete pageIndex.navigationId;
          if (requested === null || args.source === 'menu') delete pageIndex.source;
          else if (args.source !== undefined) pageIndex.source = args.source;
          if (args.appearance === null) delete pageIndex.appearance;
          else if (args.appearance !== undefined)
            pageIndex.appearance = args.appearance;
          for (const field of ['items', 'order']) {
            if (args[field] !== undefined) {
              if (!Array.isArray(args[field]))
                throw fail(400, 'Sidebar items and order must be arrays.');
              pageIndex[field] = args[field];
            }
          }
          return { ...layout, sidebar: args.enabled, pageIndex };
        });
        seen(slug);
        return {
          ok: true,
          page: slug,
          sidebar: args.enabled,
          version: readLayout(project, slug).version,
        };
      },
    },
    set_page_css: {
      description:
        'Replace the page\'s custom CSS. Selectors are scoped to the page; target sections with [data-layer-id="<id>"].',
      inputSchema: {
        type: 'object',
        properties: {
          page: { type: 'string' },
          css: { type: 'string' },
          ifVersion: {
            type: 'integer',
            description:
              'The page version from get_page. Independent page edits merge automatically. Competing edits to this CSS require review.',
          },
        },
        required: ['page', 'css', 'ifVersion'],
      },
      run({ page: slug, css, ifVersion }) {
        slug = page(slug);
        if (typeof css !== 'string') throw fail(400, '`css` must be text.');
        guardedLayout(slug, ifVersion, (layout) => ({
          ...layout,
          customCss: css,
        }));
        seen(slug);
        return { ok: true };
      },
    },
  };
}
