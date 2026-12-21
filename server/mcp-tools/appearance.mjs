import { mergeField } from '../snapshot-merge.mjs';
import { validLoading, HEADER_FIELD } from '../shared.mjs';

export function appearanceTools({
  pageStyles,
  fail,
  projectTemplate,
  loadingInfo,
  link,
  loadingState,
  project,
  author,
  live,
}) {
  return {
    get_page_styles: {
      description:
        'Read the styling of one authorized page together: deployed shared styles, active template/appearance CSS, raw and compiled page custom CSS, layout and section style settings, and sandboxed HTML CSS. Returns stylesheet order and layout version without changing content. Includes responsive rules; not browser-computed styles. Call before editing page styles.',
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: 'object',
        properties: {
          page: {
            type: 'string',
            description: 'Page slug from get_site_overview.',
          },
          view: {
            type: 'string',
            enum: ['preview', 'editor'],
            default: 'preview',
          },
          includeShared: {
            type: 'boolean',
            default: true,
            description:
              'Include the deployed shared CSS. Set false for a smaller follow-up response.',
          },
        },
        required: ['page'],
        additionalProperties: false,
      },
      run({ page: slug, ...options }) {
        return pageStyles(slug, options);
      },
    },
    get_project_template: {
      description:
        'Read only: identify this project’s currently selected template appearance and original content template, including their names. Optionally return the same template CSS used by the renderer. Does not change the template, content, or settings. Use get_page for saved content and page CSS, and get_preview_url for visual inspection.',
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: 'object',
        properties: {
          includeStyles: {
            type: 'boolean',
            description:
              'Include the combined template and appearance CSS (can be large).',
          },
        },
        additionalProperties: false,
      },
      run(args) {
        if (
          Object.keys(args).some((key) => key !== 'includeStyles') ||
          (args.includeStyles !== undefined &&
            typeof args.includeStyles !== 'boolean')
        )
          throw fail(
            400,
            'Only the optional boolean includeStyles is accepted. The project is determined by this MCP link.',
          );
        return projectTemplate(args.includeStyles === true);
      },
    },
    get_loading_animation: {
      description:
        'Read the project-wide visitor loading animation, effective defaults, header version and edit permission. This is the animation shown when visitors enter the exported website, not Studio’s own loading screen.',
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      run(args) {
        if (Object.keys(args).length)
          throw fail(400, 'get_loading_animation takes no arguments.');
        return loadingInfo();
      },
    },
    update_loading_animation: {
      description:
        'Save a partial patch to the project-wide visitor loading animation, preserving other header settings. Global settings require project-wide access. First read get_loading_animation and pass its version as ifVersion. For an uploaded animated image on the first visit use enabled:true, frequency:"first", animation:"custom", image:the uploaded media URL, duration:3400 and timeout:5000. Empty customCss with custom animation displays the image without an extra preset effect. To hide the built-in spinner and Skip button while keeping the image/custom animation, set showSymbol:false and showSkip:false; do not disable the loader. firstVisitExpiryMinutes defaults to 30. For a smooth SVG/canvas/JavaScript animation use animation:"vector", customHtml (inline markup), customJs (code executed after markup) and customCss. The code runs in an opaque sandbox with no parent DOM access, network requests or external libraries; use self-contained SVG/canvas and browser animation APIs. Each markup/JS field allows 64000 characters. These controls do not require source editing; app/site-loading.js stays read-only. Use upload_media/list_media for an actual image URL, never invent one. Prepare a fresh export after saving.',
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        type: 'object',
        properties: {
          ifVersion: {
            type: 'integer',
            minimum: 0,
            description: 'Header version returned by get_loading_animation.',
          },
          settings: {
            type: 'object',
            additionalProperties: false,
            minProperties: 1,
            properties: {
              enabled: { type: 'boolean' },
              showSymbol: {
                type: 'boolean',
                description:
                  'Show the built-in fallback spinner/dots; false preserves the custom image and CSS.',
              },
              showSkip: {
                type: 'boolean',
                description:
                  'Show Skip animation. Escape and timeout remain available; preview always has Close.',
              },
              firstVisitExpiryMinutes: {
                type: 'integer',
                minimum: 1,
                maximum: 10080,
                description:
                  'For first frequency, replay after this many minutes since completion/dismissal. Default 30; shared across tabs.',
              },
              frequency: {
                type: 'string',
                enum: ['session', 'first', 'always'],
              },
              animation: {
                type: 'string',
                enum: ['pulse', 'spin', 'dots', 'custom', 'vector'],
              },
              image: {
                type: 'string',
                maxLength: 2048,
                description:
                  'Uploaded image URL, or empty string to remove it. Prefer Studio media library URLs.',
              },
              message: { type: 'string', maxLength: 160 },
              background: { type: 'string', pattern: '^#[a-fA-F0-9]{6}$' },
              color: { type: 'string', pattern: '^#[a-fA-F0-9]{6}$' },
              duration: {
                type: 'number',
                minimum: 0,
                maximum: 5000,
                description: 'Minimum display time in milliseconds.',
              },
              timeout: {
                type: 'number',
                minimum: 1000,
                maximum: 10000,
                description: 'Maximum wait in milliseconds, at least duration.',
              },
              customHtml: {
                type: 'string',
                maxLength: 64000,
                description:
                  'Vector mode: self-contained HTML/SVG/canvas markup inside .loader-mark; no script, iframe, object, embed, base, link or meta tags. Put JavaScript in customJs.',
              },
              customJs: {
                type: 'string',
                maxLength: 64000,
                description:
                  'Vector mode: inline JavaScript runs after markup in an opaque sandbox. DOM/SVG/canvas and requestAnimationFrame/Web Animations available; network and parent access blocked.',
              },
              customCss: {
                type: 'string',
                maxLength: 8000,
                description:
                  'Animation CSS; no external url(), @import or closing style tags. Vector mode permits local SVG references such as url(#goo).',
              },
            },
          },
        },
        required: ['settings', 'ifVersion'],
        additionalProperties: false,
      },
      run(args) {
        if (link.page)
          throw fail(
            403,
            'Loading animation is project-wide. Use a whole-project MCP link to edit it.',
          );
        const { settings, ifVersion } = args;
        if (
          Object.keys(args).some(
            (key) => !['settings', 'ifVersion'].includes(key),
          ) ||
          !Number.isSafeInteger(ifVersion) ||
          ifVersion < 0
        )
          throw fail(
            400,
            'Pass settings and a non-negative integer ifVersion from get_loading_animation.',
          );
        if (
          !settings ||
          typeof settings !== 'object' ||
          Array.isArray(settings) ||
          !Object.keys(settings).length
        )
          throw fail(
            400,
            'settings must be a non-empty loading animation patch.',
          );
        const current = loadingState();
        const next = { ...current.settings, ...settings };
        if ((current.row?.version || 0) !== ifVersion) {
          const previous = loadingState(ifVersion);
          const offer=()=>({kind:'loading',base:previous.settings,desired:{...previous.settings,...settings}});
          const editable = ['message', 'customHtml', 'customCss', 'customJs'];
          for (const key of editable)
            if (
              Object.hasOwn(settings, key) &&
              typeof settings[key] === 'string'
            )
              next[key] = mergeField(
                previous.settings[key] ?? '',
                current.settings[key] ?? '',
                settings[key],
                'Loading animation/' + key,
                fail,offer,
              );
          const conflicts = Object.keys(settings).filter(
            (k) =>
              !editable.includes(k) &&
              current.settings[k] !== settings[k] &&
              previous.settings[k] !== current.settings[k],
          );
          if (conflicts.length)
            throw Object.assign(fail(
              409,
              'Conflict. Loading settings changed: ' +
                conflicts.join(', ') +
                '. Read get_loading_animation again.',
            ),{directEdit:offer()});
        }
        if (!validLoading(next))
          throw fail(
            400,
            'Invalid loading animation settings. Check supported fields, image URL, colours, CSS and timing: duration 0–5000 ms; timeout 1000–10000 ms and at least duration.',
          );
        const value = JSON.stringify({ ...current.header, loading: next });
        const result = current.row
          ? project.update.run(value, author, HEADER_FIELD, current.row.version)
          : project.insert.run(HEADER_FIELD, value, author);
        if (!result.changes)
          throw fail(
            409,
            'Conflict: the header or loading animation changed. Read get_loading_animation and retry.',
          );
        live.changed(project.id, [HEADER_FIELD], '');
        return { ok: true, ...loadingInfo() };
      },
    },
  };
}
