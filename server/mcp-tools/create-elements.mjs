import { randomUUID } from 'node:crypto';
import {
  insertNode,
  newNode,
  nodeLocked,
  validateLayout,
  sectionAnchor,
  templateOutline,
} from '../shared.mjs';
import { tool, bool, version, str, object, choice } from './editing.mjs';
import { collectMedia, nativeMedia } from './import-media.mjs';
import {
  expandElements,
  configureSidebar,
  editability,
  nativePolicy,
  codeReason,
} from './editable-elements.mjs';
import { animationSchema } from './native-motion.mjs';
import { sidebarStyleSchema } from './sections.mjs';

const kinds = [
  'header',
  'footer',
  'svg',
  'section',
  'text',
  'button',
  'shape',
  'accordion',
  'references',
  'equation',
  'html',
  'embed',
  ...nativeMedia,
];
const keyPattern = /^[a-zA-Z][\w-]{0,63}$/;
const element = object(
  {
    key: {
      type: 'string',
      pattern: keyPattern.source,
      description:
        'Unique within this call. Used to address the new object and returned in ids.',
    },
    kind: choice(...kinds),
    animation: animationSchema,
    parent: {
      type: 'string',
      description:
        'Earlier key in this batch, or an existing page container ID.',
    },
    insideItem: str,
    after: {
      type: 'string',
      description: 'Earlier sibling key or existing sibling ID.',
    },
    props: {
      type: 'object',
      description:
        'Editable update_section properties, including name, title, body, objectLink (whole object), linkLabel, linkTo (button), src, alt, span/tabletSpan/mobileSpan (1–12), layoutMode (flow/free), padding, fontSize, headingSize, background, textColor, align and objectFit. For absolute children use positioned:true, x/freeWidth in percent and y/freeHeight in px. Use objectLink:"#{{key}}" or button linkTo:"#{{key}}" to jump to a new object.',
    },
  },
  ['key', 'kind'],
);
const controls = { page: str, ifVersion: version, designVersion: version };
const importOption = {
  type: 'boolean',
  default: true,
  description:
    'Save public HTTPS media in the library and use local URLs. Set false to leave references external.',
};

export function bindCanvasCreation({
  tools,
  project,
  siteData,
  link,
  fail,
  page,
  readLayout,
  writeLayout,
  seen,
  editableKeys,
  accordionItems,
  mediaUploads,
  guard,
}) {
  const fetchFiles = (sources, slug, onVector) =>
    mediaUploads.importExternal(sources, link, slug, guard, onVector);
  function fresh(slug, a) {
    const saved = readLayout(project, slug);
    if (
      !Number.isSafeInteger(a.ifVersion) ||
      saved.version !== a.ifVersion ||
      !Number.isSafeInteger(a.designVersion) ||
      a.designVersion !== (project.select.get('site:design')?.version || 0)
    )
      throw fail(
        409,
        'The page or design changed. Read get_page before applying this batch.',
      );
    return saved.layout;
  }
  function commit(slug, a, next) {
    guard();
    fresh(page(slug), a);
    if (!validateLayout(next))
      throw fail(
        400,
        'Invalid canvas properties. Check sizes, colors, links and nesting.',
      );
    writeLayout(slug, () => next, a.ifVersion);
    seen(slug);
    return {
      ok: true,
      page: slug,
      version: readLayout(project, slug).version,
      designVersion: a.designVersion,
    };
  }
  async function localize(nodes, slug, creating = false) {
    const refs = collectMedia(nodes);
    if (!refs.sources.length) return [];
    const vectors = new Map();
    const items = await fetchFiles(
      refs.sources,
      slug,
      creating ? (url, drawing) => vectors.set(url, drawing) : undefined,
    );
    const drawings = nodes
      .filter(
        (n) =>
          n.kind === 'image' &&
          !n.imageCrop &&
          !n.imageAspect &&
          vectors.has(n.src),
      )
      .map((n) => [n, vectors.get(n.src)]);
    refs.apply(items, fail);
    for (const [n, vector] of drawings) {
      n.kind = 'shape';
      n.vector = vector;
      n.minHeight ??= 160;
    }
    return items;
  }

  tools.import_external_media = tool(
    'Download public HTTPS images, video, audio, PDF or GLB into the project media library. Up to 32 URLs per request, 25 MiB each and 100 MiB total. Static SVG and AVIF become WebP. Returns imported[{source,url,kind,size,reused}]. Repeated files reuse project media. Does not edit a page.',
    {
      page: str,
      urls: { type: 'array', items: str, minItems: 1, maxItems: 32 },
    },
    ['page', 'urls'],
    async (a) => ({
      ok: true,
      imported: await fetchFiles(a.urls, page(a.page)),
    }),
  );
  tools.localize_page_media = tool(
    'Import external HTTPS media in native canvas objects and literal HTML src, poster, srcset and widget CSS url() references. Rewrites only those fields in one page edit. Optional ids limit this to the listed objects. Does not fetch hyperlinks, scripts or embedded players. Use scanOnly to list sources first.',
    { ...controls, ids: { type: 'array', items: str }, scanOnly: bool },
    Object.keys(controls),
    async (a) => {
      const slug = page(a.page);
      const next = structuredClone(fresh(slug, a));
      if (
        a.ids !== undefined &&
        (!Array.isArray(a.ids) ||
          !a.ids.length ||
          a.ids.some((id) => !next.nodes.some((n) => n.id === id)))
      )
        throw fail(400, 'Choose one or more existing IDs.');
      const targets = next.nodes.filter(
        (n) =>
          (!a.ids || a.ids.includes(n.id)) && collectMedia([n]).sources.length,
      );
      if (a.scanOnly !== undefined && typeof a.scanOnly !== 'boolean')
        throw fail(400, 'scanOnly must be a boolean.');
      if (a.scanOnly)
        return {
          sources: collectMedia(targets).sources,
          ids: targets.map((n) => n.id),
        };
      if (!targets.length)
        return {
          ok: true,
          page: slug,
          version: a.ifVersion,
          designVersion: a.designVersion,
          imported: [],
          updated: [],
        };
      if (targets.some((n) => nodeLocked(next, n.id)))
        throw fail(423, 'Unlock the affected objects or choose specific IDs.');
      const imported = await localize(targets, slug);
      return {
        ...commit(slug, a, next),
        imported,
        updated: targets.map((n) => n.id),
      };
    },
  );
  tools.insert_canvas_elements = tool(
    nativePolicy +
      ' Create up to 200 objects including expanded HTML. Supply parents before children. For kind svg use props.svg with a viewBox. For kind html send props.html, props.css and optionally props.javascript or props.codeReason. Use a sidebar.links array of target keys to build an index. Per element supply animation or props.track and props.playback. Returns ids by key, expanded keys, media and an editability report. Read get_page first.',
    {
      ...controls,
      elements: { type: 'array', minItems: 1, maxItems: 200, items: element },
      importExternal: importOption,
      sidebar: object({
        enabled: bool,
        source: choice('headings', 'sections', 'manual'),
        appearance: sidebarStyleSchema,
        links: {
          type: 'array',
          items: object(
            {
              target: {
                type: 'string',
                description: 'Batch key or existing layer ID',
              },
              label: str,
              description: str,
            },
            ['target'],
          ),
        },
      }),
      css: {
        type: 'string',
        description:
          'Optional scoped page CSS to append. {{key}} expands to the new [data-layer-id="…"] selector.',
      },
    },
    [...Object.keys(controls), 'elements'],
    async (a) => {
      const slug = page(a.page);
      let next = structuredClone(fresh(slug, a));
      if (
        !Array.isArray(a.elements) ||
        !a.elements.length ||
        a.elements.length > 200 ||
        (a.css !== undefined && typeof a.css !== 'string') ||
        (a.importExternal !== undefined &&
          typeof a.importExternal !== 'boolean')
      )
        throw fail(
          400,
          'Provide 1–200 elements, optional CSS text and a boolean importExternal.',
        );
      const reserved = new Set();
      for (const e of a.elements) {
        if (
          !e ||
          typeof e.key !== 'string' ||
          !keyPattern.test(e.key) ||
          reserved.has(e.key) ||
          (e.props !== undefined &&
            (!e.props ||
              typeof e.props !== 'object' ||
              Array.isArray(e.props))) ||
          next.nodes.some((n) => n.id === e.key) ||
          !kinds.includes(e.kind) ||
          Object.keys(e).some((k) => !Object.hasOwn(element.properties, k))
        )
          throw fail(
            400,
            'Each element needs a unique new key, a supported kind, and editable fields inside props.',
          );
        reserved.add(e.key);
      }
      const { elements, expanded } = expandElements(
        structuredClone(a.elements),
        fail,
      );
      const ids = Object.create(null);
      for (const e of elements) {
        if (next.nodes.some((n) => n.id === e.key))
          throw fail(400, 'Choose a unique batch key.');
        ids[e.key] = randomUUID();
      }
      const resolve = (key) => {
        if (key === undefined) return undefined;
        const id = ids[key] || key;
        const target = next.nodes.find((n) => n.id === id);
        if (typeof key !== 'string' || !target || target.deleted)
          throw fail(
            400,
            'Unknown destination or forward parent. Put parents and anchors first.',
          );
        if (nodeLocked(next, id))
          throw fail(423, 'Unlock the destination first.');
        return id;
      };
      const regions = elements.some((e) => e.props.siteRole)
        ? templateOutline(
            {
              ...siteData(),
              ['layout:' + slug]: { value: JSON.stringify(next) },
            },
            slug,
          )
        : [];
      const start = next.nodes.length;
      for (const e of elements) {
        const props = e.props === undefined ? {} : e.props;
        if (
          !props ||
          typeof props !== 'object' ||
          Array.isArray(props) ||
          Object.keys(props).some(
            (k) =>
              (!editableKeys.has(k) &&
                !['siteRole', 'codeReason'].includes(k)) ||
              props[k] == null,
          )
        )
          throw fail(
            400,
            'Unknown or null property for ' +
              e.key +
              '. Use update_section properties.',
          );
        const n = { ...newNode(ids[e.key], e.kind), name: e.key, ...props };
        if (n.kind === 'html' && !n.vector) n.minHeight ??= 360;
        if (
          n.kind !== 'html' &&
          ['html', 'css', 'javascript', 'codeReason'].some((k) => k in props)
        )
          throw fail(400, 'Use kind html for markup or scripts.');
        if (
          n.siteRole &&
          (e.parent ||
            n.kind !== 'section' ||
            regions.some((item) =>
              ['layer', n.siteRole].includes(item[n.siteRole + 'Part']),
            ) ||
            next.nodes.some(
              (row) =>
                !row.deleted &&
                (row.siteRole === n.siteRole ||
                  (row.kind === 'section' &&
                    row.name?.trim().toLowerCase() ===
                      (n.siteRole === 'header' ? 'site header' : 'footer'))),
            ))
        )
          throw fail(
            400,
            'Use the existing ' +
              n.siteRole +
              ' in get_template_structure or create one page-level region.',
          );
        if (n.kind === 'section') n.layoutMode ??= 'flow';
        if (n.items) n.items = accordionItems(n.items);
        for (const key of ['linkTo', 'objectLink']) {
          const href = n[key];
          if (typeof href !== 'string' || !href.startsWith('#{{')) continue;
          const target = ids[href.slice(3, -2)];
          if (!target || !href.endsWith('}}'))
            throw fail(400, 'Unknown jump target on ' + e.key);
          n[key] = '#' + sectionAnchor(target);
        }
        const inside = resolve(e.parent),
          after = resolve(e.after);
        if (after) {
          const sibling = next.nodes.find((node) => node.id === after);
          const parent =
            inside ??
            next.nodes.find((node) => node.id === 'custom-content')?.id;
          if (
            sibling.parentId !== parent ||
            sibling.parentItemId !== e.insideItem
          )
            throw fail(400, 'The after anchor must be a sibling of ' + e.key);
        }
        if (['x', 'y', 'freeWidth', 'freeHeight'].some((k) => k in props)) {
          if (!inside)
            throw fail(400, 'Choose a parent for positioned elements.');
          n.positioned = true;
        }
        try {
          next = insertNode(next, n, {
            inside,
            insideItem: e.insideItem,
            after,
          });
        } catch (err) {
          throw fail(400, e.key + ': ' + err.message);
        }
      }
      const previousCss = next.customCss;
      if (a.css) {
        const css = a.css.replace(/\{\{([\w-]+)\}\}/g, (_, key) => {
          if (!ids[key]) throw fail(400, 'Unknown CSS key: ' + key);
          return '[data-layer-id="' + ids[key] + '"]';
        });
        if (collectMedia([{ kind: 'html', css }]).sources.length)
          throw fail(
            400,
            'Page CSS cannot load files. Use an image layer or a media reference inside a custom widget.',
          );
        next.customCss = [previousCss, css].filter(Boolean).join('\n');
      }
      configureSidebar(next, slug, ids, a.sidebar, fail);
      if (!validateLayout(next))
        throw fail(
          400,
          'Invalid canvas properties or CSS. Check sizes, colors, links, nesting and scoped styles.',
        );
      const imported =
        a.importExternal === false
          ? []
          : await localize(next.nodes.slice(start), slug, true);
      return {
        ...commit(slug, a, next),
        ids,
        expanded,
        imported,
        editability: editability(next, project, slug),
      };
    },
  );
  // Existing callers still receive one id for the root of a converted fragment.
  // Reuse the batch transaction for all code, motion and media creation.
  const add = tools.add_section;
  const originalAdd = add.run;
  const schema = add.inputSchema.properties;
  schema.kind.enum.push('header', 'footer', 'svg');
  Object.assign(schema, {
    svg: str,
    codeReason,
    animation: animationSchema,
    importExternal: importOption,
  });
  add.inputSchema.required = ['page'];
  add.description +=
    ' ' +
    nativePolicy +
    ' Use svg for vector markup. Supply codeReason at the top level for a custom widget.';
  add.run = (a) => {
    const slug = page(a.page);
    const kind = a.kind || 'text';
    if (a.importExternal !== undefined && typeof a.importExternal !== 'boolean')
      throw fail(400, 'importExternal must be a boolean.');
    if (
      !['html', 'svg', 'header', 'footer'].includes(kind) &&
      a.animation === undefined &&
      !collectMedia([{ ...a, kind }]).sources.length
    ) {
      const result = originalAdd(a);
      return {
        ...result,
        editability: editability(
          readLayout(project, slug).layout,
          project,
          slug,
        ),
      };
    }
    const props = {};
    for (const field of [
      'shape',
      'body',
      'src',
      'alt',
      'caption',
      'linkTo',
      'linkLabel',
      'objectLink',
      'items',
      'references',
      'html',
      'css',
      'javascript',
      'svg',
      'codeReason',
    ]) {
      if (a[field] !== undefined) props[field] = a[field];
    }
    if (a.heading) {
      props.name = String(a.heading).slice(0, 100);
      if (!['header', 'footer', 'svg'].includes(kind))
        props.title = String(a.heading).slice(0, 300);
    }
    if (a.subsection) props.headingLevel = 3;
    const saved = readLayout(project, slug);
    let key = 'newObject';
    while (saved.layout.nodes.some((n) => n.id === key))
      key = 'n' + randomUUID();
    return tools.insert_canvas_elements
      .run({
        page: slug,
        ifVersion: saved.version,
        designVersion: project.select.get('site:design')?.version || 0,
        elements: [
          {
            key,
            kind,
            props,
            parent: a.inside,
            insideItem: a.insideItem,
            after: a.after || undefined,
            animation: a.animation,
          },
        ],
        importExternal: a.importExternal,
      })
      .then((result) => ({ ...result, id: result.ids[key] }));
  };
  const update = tools.update_section;
  const originalUpdate = update.run;
  update.description +=
    ' Set behavior to navigation or marquee for a section, find-links or toggle-motion for a button, or float or parallax for an object. Clear with null. New public HTTPS media are imported by default.';
  update.inputSchema.properties.importExternal = importOption;
  update.run = (a) => {
    if (a.importExternal === false) return originalUpdate(a);
    if (a.importExternal !== undefined && typeof a.importExternal !== 'boolean')
      throw fail(400, 'importExternal must be a boolean.');
    const slug = page(a.page);
    const saved = readLayout(project, slug);
    const current = saved.layout.nodes.find((n) => n.id === a.id);
    const props = structuredClone(a.changes);
    const media = { ...props, kind: current?.kind };
    if (!collectMedia([media]).sources.length) return originalUpdate(a);
    fresh(slug, a);
    if (!current || nodeLocked(saved.layout, a.id))
      throw fail(400, 'Choose an unlocked object.');
    return localize([media], slug).then((imported) => {
      guard();
      fresh(page(slug), a);
      for (const field of ['src', 'html', 'css'])
        if (field in media) props[field] = media[field];
      return { ...originalUpdate({ ...a, changes: props }), imported };
    });
  };
  tools.insert_canvas_elements.description +=
    ' Optional props.behavior values include navigation and marquee on sections, find-links and toggle-motion on buttons, and float or parallax on objects. Set scene, constraints, track, playback and vector as described in update_scene_objects.';
}
