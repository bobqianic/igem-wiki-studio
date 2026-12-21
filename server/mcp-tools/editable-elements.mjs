import {
  embedURL,
  pageRules,
  readDesign,
  importVector,
  parseCanvasMarkup,
  nodeLocked,
  sidebarPlan,
} from '../shared.mjs';
import { canvasStyles, animate } from './native-motion.mjs';
import { collectMedia } from './import-media.mjs';

export const nativePolicy =
  'Create separate objects with insert_canvas_elements. Use header and footer once per page or edit existing site settings. Use sidebar or set_page_sidebar for chapter links. Prefer native animation presets and timeline tracks. Simple HTML and static SVG are converted automatically. Reserve HTML for self-contained widgets with unsupported behavior. Give codeReason for custom markup that cannot be converted. Check get_page.editability after edits.';
export const codeReason = {
  type: 'string',
  minLength: 1,
  maxLength: 320,
  description:
    'Explain why a self-contained component needs the sandbox, for example an interactive chart. Keep ordinary page content as separate native objects.',
};

export function editability(layout, project, slug) {
  const design = readDesign(project.select.get('site:design')?.value);
  const rules = pageRules(design, slug);
  const anyLocked = layout.nodes.some((n) => n.locked);
  const report = {
    objects: 0,
    native: 0,
    templateManaged: 0,
    locked: 0,
    vectorParts: 0,
    timelineTracks: 0,
    codeDependent: [],
    externalMedia: [],
    pageCss: !!layout.customCss?.trim(),
  };
  for (const n of layout.nodes) {
    if (n.deleted) continue;
    report.objects++;
    if (anyLocked && nodeLocked(layout, n.id)) report.locked++;
    if (n.vector) report.vectorParts += n.vector.parts.length;
    if (n.track) report.timelineTracks++;
    if (rules.get(n.id)?.artwork) {
      report.codeDependent.push({
        id: n.id,
        name: n.name || n.title || 'Custom artwork',
        reason: 'Artwork override',
        tool: 'get_template_artwork',
      });
    } else if (n.kind === 'html' && !n.vector) {
      report.codeDependent.push({
        id: n.id,
        name: n.name || n.title || 'HTML',
        reason:
          n.codeReason ||
          (n.javascript?.trim()
            ? 'Custom JavaScript'
            : 'Sandboxed HTML or SVG'),
        tool: 'get_section_code',
      });
    } else if (n.kind === 'template') report.templateManaged++;
    else report.native++;
    if (collectMedia([n]).sources.length) report.externalMedia.push(n.id);
  }
  if (report.pageCss) {
    report.pageCssNote =
      'Page CSS can override appearance and positioning. Inspect get_page_styles.';
  }
  return report;
}

function unsupported(message = 'Unsupported markup') {
  throw Error(message);
}
const text = (node) => node.value.replace(/\s+/g, ' ').trim();
const content = (node) =>
  (node.childNodes || []).filter(
    (n) => n.nodeName !== '#comment' && (n.nodeName !== '#text' || text(n)),
  );
function plain(node, depth = 0) {
  if (depth > 24) unsupported('Too many nested spans');
  return (node.childNodes || [])
    .map((n) => {
      if (n.nodeName === '#text') return n.value;
      if (n.nodeName === '#comment') return '';
      if (n.tagName === 'br') return '\n';
      if (n.tagName === 'span' && !n.attrs?.length) return plain(n, depth + 1);
      unsupported('Keep mixed inline formatting in native text runs');
    })
    .join('')
    .trim();
}
function vector(markup) {
  return importVector(markup.trim().replace(/^<\?xml[^>]*\?>\s*/i, ''));
}

// This is a deliberately small lossless subset. Unknown structures fail as a
// whole so a widget is never half-converted or silently stripped of its code.
function markupTree(source, css) {
  if (source.length > 131072 || (css?.length || 0) > 131072)
    unsupported('Split the markup into smaller sections');
  if (/<(?:html|head|body|title|meta|link|script)\b|<!doctype/i.test(source))
    unsupported('Supply page content as fragments');
  const parsed = parseCanvasMarkup(source, {
    sourceCodeLocationInfo: true,
    onParseError: (e) => unsupported(e.code),
  });
  const top = content(parsed),
    styleTags = top.filter((n) => n.tagName === 'style');
  const style = canvasStyles([...styleTags.map(plain), css || ''].join('\n'));
  let count = 0;
  function node(el, depth = 0) {
    if (depth > 24 || ++count > 200)
      unsupported('Split this into smaller batches');
    if (el.nodeName === '#text')
      return { kind: 'text', props: { body: text(el) } };
    const tag = el.tagName;
    const attrs = Object.fromEntries(
      (el.attrs || []).map((a) => [a.name, a.value]),
    );
    const children = content(el);
    const check = (...keys) => {
      if (
        Object.keys(attrs).some(
          (k) => !['id', 'class', 'style', 'aria-label', ...keys].includes(k),
        )
      )
        unsupported('Unsupported attribute on ' + tag);
    };
    const props = style.properties(tag, attrs);
    if (attrs['aria-label']) props.name = attrs['aria-label'];
    const result = { anchor: attrs.id, kind: 'text', props };
    if (tag === 'svg') {
      const { startOffset, endOffset } = el.sourceCodeLocation;
      result.kind = 'shape';
      Object.assign(props, {
        vector: vector(source.slice(startOffset, endOffset)),
        background: '',
        span: 12,
      });
    } else if (
      [
        'div',
        'main',
        'section',
        'article',
        'figure',
        'aside',
        'header',
        'nav',
        'footer',
      ].includes(tag)
    ) {
      check();
      result.kind = ['header', 'footer'].includes(tag) ? tag : 'section';
      if (tag === 'nav' || tag === 'aside') props.behavior = 'navigation';
      const nested = children.map((c) => node(c, depth + 1));
      result.children = nested.flatMap((c) =>
        ['header', 'footer'].includes(tag) &&
        c.props.behavior === 'navigation' &&
        !c.anchor &&
        Object.keys(c.props).length === 1
          ? c.children
          : [c],
      );
      const first = nested.find((c) => c.kind === 'text' && c.props.title);
      props.name ??= first?.props.title?.slice(0, 100) || attrs.id;
      if (!props.name) delete props.name;
    } else if (/^h[123]$/.test(tag)) {
      check();
      props.title = plain(el);
      props.headingLevel = Number(tag[1]);
    } else if (['p', 'span', 'figcaption'].includes(tag)) {
      check();
      props.body = plain(el);
    } else if (['img', 'video', 'audio'].includes(tag)) {
      check(
        'src',
        ...(tag === 'img' ? ['alt', 'loading', 'decoding'] : ['controls']),
      );
      if (!attrs.src || children.length) unsupported('Use a native media URL');
      result.kind = tag === 'img' ? 'image' : tag;
      Object.assign(props, { src: attrs.src, alt: attrs.alt || '' });
    } else if (tag === 'iframe') {
      check(
        'src',
        'allow',
        'allowfullscreen',
        'loading',
        'title',
        'frameborder',
      );
      if (!attrs.src || !embedURL(attrs.src) || children.length)
        unsupported('Use a supported video embed');
      result.kind = 'embed';
      props.src = attrs.src;
      if (attrs.title) props.name = attrs.title.slice(0, 100);
    } else if (tag === 'a' || tag === 'button') {
      check(...(tag === 'a' ? ['href'] : ['type']));
      if (tag === 'a' && !attrs.href)
        unsupported('Link is missing its destination');
      if (
        tag === 'a' &&
        children.length === 1 &&
        ['img', 'svg'].includes(children[0].tagName)
      ) {
        const child = node(children[0], depth + 1);
        if (child.anchor && attrs.id)
          unsupported('Separate the two anchor targets');
        return {
          ...child,
          anchor: attrs.id || child.anchor,
          props: { ...child.props, ...props, objectLink: attrs.href },
        };
      }
      result.kind = 'button';
      props.linkLabel = plain(el);
      if (attrs.href) props.linkTo = attrs.href;
    } else unsupported('Unsupported <' + tag + '>');
    return result;
  }
  const tree = top.filter((n) => n.tagName !== 'style').map((n) => node(n));
  style.check();
  if (!tree.length) unsupported('No visible objects');
  return tree;
}

export function expandElements(input, fail) {
  const reserved = new Set(input.map((e) => e.key));
  const out = [],
    expanded = Object.create(null),
    anchors = new Map(),
    references = [];
  let serial = 0;
  function nextKey() {
    let key;
    do {
      key = 'native' + ++serial;
    } while (reserved.has(key));
    reserved.add(key);
    return key;
  }
  function append(e, tree, depth = 0) {
    if (out.length >= 200)
      throw fail(
        400,
        'More than 200 canvas objects after conversion. Split this batch.',
      );
    const props = { ...tree.props, ...e.props };
    let kind = tree.kind;
    if (tree.anchor) {
      if (anchors.has(tree.anchor))
        throw fail(400, 'Duplicate HTML anchor: ' + tree.anchor);
      anchors.set(tree.anchor, e.key);
    }
    if (kind === 'header' || kind === 'footer') {
      if (e.parent || depth)
        throw fail(400, 'Use the site header or footer at page level.');
      props.siteRole = kind;
      props.name ??= kind === 'header' ? 'Site header' : 'Footer';
      kind = 'section';
    }
    if (kind === 'section') props.layoutMode ??= 'flow';
    if (tree.converted && !props.name) {
      const label =
        props.title ||
        props.body ||
        props.linkLabel ||
        props.alt ||
        (props.behavior === 'navigation'
          ? 'Chapter menu'
          : props.vector
            ? 'SVG graphic'
            : kind);
      props.name =
        String(label).trim().replace(/\s+/g, ' ').slice(0, 100) || kind;
    }
    if (tree.anchor || tree.converted) references.push(props);
    animate(props, e.animation, fail);
    out.push({
      key: e.key,
      kind,
      props,
      parent: e.parent,
      after: e.after,
      insideItem: e.insideItem,
    });
    for (const child of tree.children || [])
      append(
        { key: nextKey(), parent: e.key },
        { ...child, converted: true },
        depth + 1,
      );
  }
  for (const e of input) {
    const props = { ...e.props };
    const start = out.length;
    if (e.kind === 'svg') {
      try {
        props.vector = vector(props.svg);
      } catch {
        throw fail(
          400,
          'Use a supported static SVG with a viewBox, or keep complex artwork in a scoped HTML block.',
        );
      }
      delete props.svg;
      append(
        { ...e, props },
        { kind: 'shape', props: { background: '', span: 12 } },
      );
    } else if (e.kind === 'html') {
      const {
        html = '',
        css = '',
        javascript = '',
        codeReason: reason,
        ...rest
      } = props;
      if (
        [html, css, javascript].some((s) => typeof s !== 'string') ||
        (reason !== undefined &&
          (typeof reason !== 'string' || !reason.trim() || reason.length > 320))
      )
        throw fail(
          400,
          'Supply text for markup, styles, scripts and a short codeReason.',
        );
      const scripted = !!javascript.trim() || /<script\b/i.test(html);
      const drawing = /^\s*(?:<\?xml[^>]*>\s*)?<svg\b/i.test(html);
      if (/<(?:html|body)\b|<!doctype/i.test(html))
        throw fail(
          400,
          'Use native objects for a website. Send content fragments with insert_canvas_elements.',
        );
      if (
        (reason || scripted) &&
        (html.match(/<(?:main|section|header|footer)\b/gi) || []).length > 1
      )
        throw fail(
          400,
          'Split the page into native objects and keep scripts inside individual components.',
        );
      if (reason || scripted || !html.trim() || props.vector) {
        append(e, {
          kind: 'html',
          props: {
            ...props,
            codeReason:
              reason || (scripted ? 'Custom JavaScript' : 'Custom component'),
          },
        });
      } else if (
        drawing &&
        !css.trim() &&
        /^(\s*<svg\b[\s\S]*?<\/svg>\s*)$/i.test(html) &&
        (html.match(/<svg\b/gi) || []).length === 1
      ) {
        let drawingProps;
        try {
          drawingProps = { vector: vector(html) };
        } catch {
          drawingProps = {
            codeReason: 'Complex SVG needs the original markup',
          };
        }
        append(e, { kind: 'html', props: drawingProps });
      } else {
        let roots;
        try {
          roots = markupTree(html, css);
        } catch (err) {
          throw fail(
            400,
            e.key +
              ': ' +
              err.message +
              '. Use native layers or specify props.codeReason for a widget that needs custom code.',
          );
        }
        if (rest.title) {
          roots.unshift({ kind: 'text', props: { title: rest.title } });
          delete rest.title;
        }
        const separate =
          roots.length > 1 &&
          (roots.some((n) => ['header', 'footer'].includes(n.kind)) ||
            (!e.parent &&
              !e.animation &&
              !Object.keys(rest).length &&
              roots.some((n) => n.props.behavior === 'navigation')));
        if (
          separate &&
          (e.parent ||
            e.animation ||
            Object.keys(rest).some((k) => k !== 'name'))
        )
          throw fail(
            400,
            'Supply the header, content and footer as separate top-level elements.',
          );
        if (!separate && roots.length > 1)
          roots = [{ kind: 'section', props: {}, children: roots }];
        let previous = e.after;
        for (const [i, root] of roots.entries()) {
          const key = i ? nextKey() : e.key;
          append(
            { ...e, key, after: previous, props: i ? {} : rest },
            { ...root, converted: true },
          );
          previous = key;
        }
      }
    } else {
      if (props.codeReason !== undefined || props.svg !== undefined)
        throw fail(400, 'Use codeReason on html or svg markup on kind svg.');
      append(e, { kind: e.kind, props: {} });
    }
    if (e.kind === 'html' || e.kind === 'svg')
      expanded[e.key] = out.slice(start).map((r) => r.key);
  }
  for (const props of references)
    for (const k of ['linkTo', 'objectLink']) {
      const href = props[k];
      if (
        typeof href === 'string' &&
        href.startsWith('#') &&
        anchors.has(href.slice(1))
      )
        props[k] = '#{{' + anchors.get(href.slice(1)) + '}}';
    }
  return { elements: out, expanded };
}

// Caller supplies optionally hand-picked chapter keys. A new, unambiguous
// native chapter menu is bound automatically. Never take over an old menu.
export function configureSidebar(layout, slug, ids, settings, fail) {
  const plan = sidebarPlan(layout, false, undefined, slug);
  const menu = plan.menus.filter((m) => Object.values(ids).includes(m.id));
  if (settings === undefined && menu.length !== 1) return;
  if (
    settings !== undefined &&
    (!settings ||
      typeof settings !== 'object' ||
      Array.isArray(settings) ||
      Object.keys(settings).some(
        (k) => !['links', 'appearance', 'source', 'enabled'].includes(k),
      ) ||
      (settings.enabled !== undefined &&
        typeof settings.enabled !== 'boolean') ||
      (settings.source !== undefined &&
        !['sections', 'headings', 'manual'].includes(settings.source)))
  )
    throw fail(
      400,
      'Choose a sidebar source, links, enabled flag or appearance.',
    );
  const enabled =
    settings?.enabled ??
    (settings === undefined ? layout.pageIndex?.visible : undefined) ??
    true;
  const index = { ...layout.pageIndex, visible: enabled };
  if (menu.length === 1) {
    if (index.navigationId && index.navigationId !== menu[0].id)
      throw fail(400, 'Edit the existing chapter menu with set_page_sidebar.');
    index.navigationId = menu[0].id;
  }
  if (settings?.appearance !== undefined)
    index.appearance = settings.appearance;
  if (settings?.source !== undefined) index.source = settings.source;
  if (settings?.links !== undefined) {
    if (settings.source && settings.source !== 'manual')
      throw fail(400, 'Use sidebar.links with the manual source.');
    if (!Array.isArray(settings.links) || settings.links.length > 512)
      throw fail(400, 'Provide a list of sidebar links.');
    index.items = settings.links.map((link) => {
      if (
        !link ||
        typeof link.target !== 'string' ||
        Object.keys(link).some(
          (k) => !['target', 'label', 'description'].includes(k),
        )
      )
        throw fail(
          400,
          'Each sidebar link needs a target and optional label or description.',
        );
      const id = ids[link.target] || link.target;
      if (
        typeof id !== 'string' ||
        !layout.nodes.some(
          (n) => n.id === id && !n.deleted && !n.hidden && !n.siteRole,
        )
      )
        throw fail(400, 'Unknown or hidden sidebar destination.');
      return {
        key: 'section:' + id,
        label: link.label,
        description: link.description,
      };
    });
    index.order = index.items.map((i) => i.key);
    if (new Set(index.order).size !== index.order.length)
      throw fail(400, 'Choose each sidebar destination once.');
    index.source = 'manual';
  } else if (!index.source && !index.navigationId) index.source = 'sections';
  layout.sidebar = enabled;
  layout.pageIndex = index;
}
