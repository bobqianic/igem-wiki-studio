// Shared by the offline compiler and the server's two-ZIP handoff.
// This version must match the pinned pdfjs-dist dependency.
export const PDF_WORKER_SOURCE = '/templates/runtime/pdfjs-6.4.299-worker.js';
// Literal static references in widgets, CSS backgrounds and JavaScript photo
// arrays. Ordinary external links and Video Universe players are not assets.
export function externalStaticAssets(code = '') {
  const urls = new Set();
  const add = (url) => {
    if (/^(?:https?:)?\/\//i.test(url)) urls.add(url);
  };
  for (const [url] of code.matchAll(/(?:https?:)?\/\/[^\s"'`<>\\)]+/gi)) {
    if (
      /\.(?:jpe?g|png|webp|gif|avif|svg|ico|pdf|woff2?|ttf|otf|glb|gltf|obj|stl|ply)(?:[?#]|$)/i.test(
        url,
      )
    )
      add(url);
  }
  // Image CDNs often omit filename extensions.
  for (const [tag] of code.matchAll(/<img\b[^>]*>/gi))
    for (const match of tag.matchAll(
      /\b(src|srcset)\s*=\s*["']([^"']+)["']/gi,
    )) {
      if (match[1].toLowerCase() === 'src') add(match[2]);
      else
        for (const entry of match[2].split(/,\s*(?=(?:https?:)?\/\/)/i))
          add(entry.trim().split(/\s+/)[0]);
    }
  for (const match of code.matchAll(
    /url\(\s*["']?((?:https?:)?\/\/[^"')\s]+)["']?\s*\)/gi,
  ))
    add(match[1]);
  return [...urls];
}
// Card widgets often keep filenames in data arrays and concatenate the media
// prefix at runtime. Collect literal upload IDs without evaluating custom code.
export function dynamicHtmlImages(code) {
  if (!code.includes('/api/media/')) return [];
  return [
    ...new Set(
      [
        ...code.matchAll(
          /(?:["'`]|&quot;|&#39;|&#x27;)([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.(?:jpe?g|png|webp|gif|avif|svg|ico))(?:["'`]|&quot;|&#39;|&#x27;)/gi,
        ),
      ].map((match) => '/api/media/' + match[1]),
    ),
  ];
}
// Tab icons use the same source in the editor, preview and published HTML.
export function siteIcon(values) {
  let logo;
  try {
    logo = JSON.parse(values['site:header'] || '{}').logo;
  } catch {}
  if (
    typeof logo === 'string' &&
    /^(?:https:\/\/|\/(?!\/))/.test(logo) &&
    !/[<>"\s]/.test(logo)
  )
    return logo;
  return values['site:template'] && values['site:template'] !== 'blank'
    ? '/templates/notebook-purple/favicon.svg'
    : '/templates/notebook-purple/studio-icon.svg';
}

export function exportMedia(
  values,
  template,
  expandLayers = (layers) => layers,
  locations = new Map(),
  library = [],
  hiddenTextPages,
) {
  const refs = new Map();
  const pageTitles = new Map(
    [
      ...(template?.pages || []),
      ...JSON.parse(values['pages:custom'] || '[]'),
    ].map((page) => [page.slug, page.title || page.slug]),
  );
  const add = (source, kind, location) => {
    refs.set(source, kind);
    const entries = locations.get(source) || [];
    if (
      !entries.some(
        (entry) => JSON.stringify(entry) === JSON.stringify(location),
      )
    )
      entries.push(location);
    locations.set(source, entries);
  };
  const at = (page, node, field) => ({
    page,
    pageTitle: pageTitles.get(page) || (page === 'home' ? 'Home' : page),
    layerId: node?.id,
    layerName:
      node?.name ||
      node?.title ||
      node?.label ||
      node?.kind ||
      'Template element',
    field,
  });
  if (!template)
    add('/prion-hero.png', 'image', at('home', { name: 'Hero' }, 'Image'));
  add(siteIcon(values), 'image', {
    pageTitle: 'Site settings',
    layerName: 'Tab icon',
    field: 'Image',
  });
  for (const font of templateFonts(values, library))
    add(font.source, 'font', {
      pageTitle: 'Template styles',
      layerName: font.family,
      field: 'Font',
    });
  const ruleFor = publicationRules(values);
  const removed = new Set(JSON.parse(values['pages:removed'] || '[]'));
  const visible = (node, nodes, page) => {
    const visited = new Set();
    while (node && !visited.has(node.id)) {
      if (node.hidden || node.deleted || ruleFor(page, node.id)?.hidden)
        return false;
      visited.add(node.id);
      node = nodes.find((parent) => parent.id === node.parentId);
    }
    return true;
  };
  const copies = JSON.parse(values['pages:custom'] || '[]').flatMap((copy) => {
    const original =
      template &&
      copy.sourceTemplate === template.id &&
      template.pages.find((page) => page.slug === copy.sourcePage);
    return original
      ? [{ ...original, slug: copy.slug, title: copy.title }]
      : [];
  });
  for (const page of [...(template?.pages || []), ...copies]) {
    if (removed.has(page.slug)) continue;
    const nodes = JSON.parse(
      values['layout:' + page.slug] || '{"nodes":[]}',
    ).nodes;
    for (const layer of expandLayers(page.layers)) {
      const saved = nodes.find((node) => node.id === layer.id);
      if (
        !visible(saved || { id: layer.id, ...layer.defaults }, nodes, page.slug)
      )
        continue;
      if (layer.sponsorSlot && saved?.src) {
        add(
          saved.src,
          'image',
          at(page.slug, { ...layer, ...saved }, 'Image source'),
        );
        continue;
      }
      const collect = (node) => {
        if (!node || typeof node === 'string') return;
        const src = node.a?.src;
        if (src)
          add(
            src,
            ['audio', 'video', 'iframe'].includes(node.t)
              ? node.t === 'iframe'
                ? 'embed'
                : node.t
              : 'image',
            at(page.slug, { ...layer, ...saved }, node.t + ' source'),
          );
        if (node.a?.poster)
          add(
            node.a.poster,
            'image',
            at(page.slug, { ...layer, ...saved }, 'Video poster'),
          );
        node.c?.forEach(collect);
      };
      collect(layer.ast);
    }
  }
  for (const [key, value] of Object.entries(values)) {
    if (!key.startsWith('layout:') || removed.has(key.slice(7))) continue;
    const { nodes, customCss } = JSON.parse(value);
    for (const source of externalStaticAssets(customCss))
      add(
        source,
        /\.pdf(?:[?#]|$)/i.test(source) ? 'pdf' : 'image',
        at(key.slice(7), { name: 'Page styles' }, 'CSS'),
      );
    for (const node of nodes) {
      if (!visible(node, nodes, key.slice(7))) {
        if (
          hiddenTextPages &&
          [
            node.title,
            node.body,
            node.caption,
            node.alt,
            node.html,
            node.javascript,
            node.css,
            node.equation,
          ].some((value) => typeof value === 'string' && value.trim())
        )
          hiddenTextPages.add(pageTitles.get(key.slice(7)) || key.slice(7));
        continue;
      }
      const src = ruleFor(key.slice(7), node.id)?.src ?? node.src;
      if (src) add(src, node.kind, at(key.slice(7), node, 'Media source'));
      if (node.kind !== 'html')
        for (const source of externalStaticAssets(node.body || ''))
          add(
            source,
            /\.pdf(?:[?#]|$)/i.test(source) ? 'pdf' : 'image',
            at(key.slice(7), node, 'Content'),
          );
      if (node.kind === 'html') {
        const code = [node.html, node.css, node.javascript]
          .filter(Boolean)
          .join('\n');
        for (const source of externalStaticAssets(code))
          add(
            source,
            /\.pdf(?:[?#]|$)/i.test(source) ? 'pdf' : 'image',
            at(key.slice(7), node, 'Custom HTML / CSS / JavaScript'),
          );
        for (const source of dynamicHtmlImages(code))
          add(
            source,
            'image',
            at(key.slice(7), node, 'Custom HTML / CSS / JavaScript'),
          );
        // Explicit local asset references in snippets participate in the normal export mapping.
        for (const [source] of code.matchAll(
          /\/api\/media\/[a-f0-9-]+\.[a-z0-9]+|\/templates\/[a-zA-Z0-9_./-]+/g,
        )) {
          if (source.includes('..')) continue;
          add(
            source,
            /\.(mp4|webm|mov|m4v|avi|mkv)$/i.test(source)
              ? 'video'
              : /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(source)
                ? 'audio'
                : /\.pdf$/i.test(source)
                  ? 'pdf'
                  : 'image',
            at(key.slice(7), node, 'Custom HTML / CSS / JavaScript'),
          );
        }
      }
    }
  }
  if (values['site:design']) {
    const d = JSON.parse(values['site:design']);
    const renderedPages = [
      ...new Set([
        'home',
        ...pageTitles.keys(),
        ...Object.keys(values)
          .filter((key) => key.startsWith('layout:'))
          .map((key) => key.slice(7)),
      ]),
    ].filter((page) => !removed.has(page));
    for (const item of [
      // A page override can reveal a site-wide rule.
      ...d.rules.filter((rule) =>
        renderedPages.some(
          (page) =>
            (rule.scope === '*' ||
              rule.scope === page ||
              (rule.scope === ':content' && page !== 'home')) &&
            !ruleFor(page, rule.target)?.hidden,
        ),
      ),
      ...d.components.flatMap((c) => c.blocks),
      ...d.placements.flatMap((p) => Object.values(p.overrides || {})),
    ]) {
      for (const link of [item, ...(item.footerLinks || [])])
        if (link.linkImage)
          add(link.linkImage, 'image', {
            pageTitle: 'Site design',
            layerName: 'Footer link',
            field: 'Image source',
          });
      if (item.src)
        add(item.src, 'image', {
          pageTitle: 'Site design',
          layerName: 'Template',
          field: 'Image source',
        });
      if (item.artwork && !item.hidden) {
        const art = item.artwork;
        const code = [art.markup, art.css, art.javascript]
          .filter(Boolean)
          .join('\n');
        const sources = new Set([
          ...externalStaticAssets(code),
          ...dynamicHtmlImages(code),
        ]);
        for (const [src] of code.matchAll(
          /(?:https?:\/\/[\w.:[\]-]+)?\/(?:api\/media\/[a-f0-9-]+\.[a-z0-9]+|templates\/[\w./-]+\.[a-z0-9]+)\b/gi,
        )) {
          if (!src.includes('..')) sources.add(src);
        }
        for (const src of sources) {
          const kind = /\.(mp4|webm|mov|m4v|avi|mkv)(?:[?#]|$)/i.test(src)
            ? 'video'
            : /\.(mp3|wav|ogg|m4a|aac|flac)(?:[?#]|$)/i.test(src)
              ? 'audio'
              : /\.pdf(?:[?#]|$)/i.test(src)
                ? 'pdf'
                : 'image';
          add(src, kind, {
            pageTitle: 'Site design',
            layerName: item.id || item.target || 'Widget',
            field: 'Artwork',
          });
        }
      }
    }
  }
  const header = JSON.parse(values['site:header'] || '{}');
  if (
    header.loading?.enabled &&
    header.loading.animation !== 'vector' &&
    header.loading.image
  )
    add(header.loading.image, 'image', {
      pageTitle: 'Site settings',
      layerName: 'Loading animation',
      field: 'Image source',
    });
  const logo = header.logo;
  if (logo)
    add(logo, 'image', {
      pageTitle: 'Site settings',
      layerName: 'Header logo',
      field: 'Image source',
    });
  return refs;
}

// Fixed folder names keep live and offline handoffs consistent and path-safe.
export function mediaFolder(source, kind, values = {}) {
  if (kind === 'runtime') return 'runtime';
  if (kind === 'font') return 'fonts';
  if (kind === 'audio') return 'audio';
  if (kind === 'video' || kind === 'embed') return 'videos';
  let pathname;
  try {
    pathname = decodeURIComponent(
      new URL(source, 'https://export.invalid').pathname,
    ).toLowerCase();
  } catch {
    pathname = String(source).split(/[?#]/)[0].toLowerCase();
  }
  if (kind === 'model' || /\.(glb|gltf|obj|stl|ply)$/.test(pathname))
    return 'models';
  if (/\.(woff2?|ttf|otf)$/.test(pathname)) return 'fonts';
  if (/\.(pdf|docx?|xlsx?|pptx?|csv|txt|zip)$/.test(pathname))
    return 'documents';
  let logo;
  try {
    logo = JSON.parse(values['site:header'] || '{}').logo;
  } catch {}
  if (
    source === logo ||
    /(?:^|[/_.-])(?:logos?|sponsors?)(?:[/_.-]|$)/.test(pathname)
  )
    return 'logos';
  if (/(?:^|[/_.-])(?:icons?|favicon)(?:[/_.-]|$)/.test(pathname))
    return 'icons';
  if (/(?:^|[/_.-])(?:banners?|hero|covers?)(?:[/_.-]|$)/.test(pathname))
    return 'banners';
  return 'images';
}

export const bundledFonts = [
  {
    source: '/templates/fonts/dmsans-DMSans-opsz-wght.ttf',
    family: 'DM Sans',
    weight: '100 1000',
    style: 'normal',
    license: 'dmsans',
  },
  {
    source: '/templates/fonts/dmsans-DMSans-Italic-opsz-wght.ttf',
    family: 'DM Sans',
    weight: '100 1000',
    style: 'italic',
    license: 'dmsans',
  },
  {
    source: '/templates/fonts/caveat-Caveat-wght.ttf',
    family: 'Caveat',
    weight: '400 700',
    style: 'normal',
    license: 'caveat',
  },
  {
    source:
      '/templates/fonts/librecaslondisplay-LibreCaslonDisplay-Regular.ttf',
    family: 'Libre Caslon Display',
    weight: '400',
    style: 'normal',
    license: 'librecaslondisplay',
  },
];
export const fontLicenses = {
  dmsans:
    'Copyright 2014 The DM Sans Project Authors (https://github.com/googlefonts/dm-fonts)\n\nThis Font Software is licensed under the SIL Open Font License, Version 1.1.\nThis license is copied below, and is also available with a FAQ at:\nhttps://scripts.sil.org/OFL\n\n\n-----------------------------------------------------------\nSIL OPEN FONT LICENSE Version 1.1 - 26 February 2007\n-----------------------------------------------------------\n\nPREAMBLE\nThe goals of the Open Font License (OFL) are to stimulate worldwide\ndevelopment of collaborative font projects, to support the font creation\nefforts of academic and linguistic communities, and to provide a free and\nopen framework in which fonts may be shared and improved in partnership\nwith others.\n\nThe OFL allows the licensed fonts to be used, studied, modified and\nredistributed freely as long as they are not sold by themselves. The\nfonts, including any derivative works, can be bundled, embedded, \nredistributed and/or sold with any software provided that any reserved\nnames are not used by derivative works. The fonts and derivatives,\nhowever, cannot be released under any other type of license. The\nrequirement for fonts to remain under this license does not apply\nto any document created using the fonts or their derivatives.\n\nDEFINITIONS\n"Font Software" refers to the set of files released by the Copyright\nHolder(s) under this license and clearly marked as such. This may\ninclude source files, build scripts and documentation.\n\n"Reserved Font Name" refers to any names specified as such after the\ncopyright statement(s).\n\n"Original Version" refers to the collection of Font Software components as\ndistributed by the Copyright Holder(s).\n\n"Modified Version" refers to any derivative made by adding to, deleting,\nor substituting -- in part or in whole -- any of the components of the\nOriginal Version, by changing formats or by porting the Font Software to a\nnew environment.\n\n"Author" refers to any designer, engineer, programmer, technical\nwriter or other person who contributed to the Font Software.\n\nPERMISSION & CONDITIONS\nPermission is hereby granted, free of charge, to any person obtaining\na copy of the Font Software, to use, study, copy, merge, embed, modify,\nredistribute, and sell modified and unmodified copies of the Font\nSoftware, subject to the following conditions:\n\n1) Neither the Font Software nor any of its individual components,\nin Original or Modified Versions, may be sold by itself.\n\n2) Original or Modified Versions of the Font Software may be bundled,\nredistributed and/or sold with any software, provided that each copy\ncontains the above copyright notice and this license. These can be\nincluded either as stand-alone text files, human-readable headers or\nin the appropriate machine-readable metadata fields within text or\nbinary files as long as those fields can be easily viewed by the user.\n\n3) No Modified Version of the Font Software may use the Reserved Font\nName(s) unless explicit written permission is granted by the corresponding\nCopyright Holder. This restriction only applies to the primary font name as\npresented to the users.\n\n4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font\nSoftware shall not be used to promote, endorse or advertise any\nModified Version, except to acknowledge the contribution(s) of the\nCopyright Holder(s) and the Author(s) or with their explicit written\npermission.\n\n5) The Font Software, modified or unmodified, in part or in whole,\nmust be distributed entirely under this license, and must not be\ndistributed under any other license. The requirement for fonts to\nremain under this license does not apply to any document created\nusing the Font Software.\n\nTERMINATION\nThis license becomes null and void if any of the above conditions are\nnot met.\n\nDISCLAIMER\nTHE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,\nEXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF\nMERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT\nOF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE\nCOPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,\nINCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL\nDAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING\nFROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM\nOTHER DEALINGS IN THE FONT SOFTWARE.\n',
  caveat:
    'Copyright 2014 The Caveat Project Authors (https://github.com/googlefonts/caveat)\n\nThis Font Software is licensed under the SIL Open Font License, Version 1.1.\nThis license is copied below, and is also available with a FAQ at:\nhttp://scripts.sil.org/OFL\n\n\n-----------------------------------------------------------\nSIL OPEN FONT LICENSE Version 1.1 - 26 February 2007\n-----------------------------------------------------------\n\nPREAMBLE\nThe goals of the Open Font License (OFL) are to stimulate worldwide\ndevelopment of collaborative font projects, to support the font creation\nefforts of academic and linguistic communities, and to provide a free and\nopen framework in which fonts may be shared and improved in partnership\nwith others.\n\nThe OFL allows the licensed fonts to be used, studied, modified and\nredistributed freely as long as they are not sold by themselves. The\nfonts, including any derivative works, can be bundled, embedded, \nredistributed and/or sold with any software provided that any reserved\nnames are not used by derivative works. The fonts and derivatives,\nhowever, cannot be released under any other type of license. The\nrequirement for fonts to remain under this license does not apply\nto any document created using the fonts or their derivatives.\n\nDEFINITIONS\n"Font Software" refers to the set of files released by the Copyright\nHolder(s) under this license and clearly marked as such. This may\ninclude source files, build scripts and documentation.\n\n"Reserved Font Name" refers to any names specified as such after the\ncopyright statement(s).\n\n"Original Version" refers to the collection of Font Software components as\ndistributed by the Copyright Holder(s).\n\n"Modified Version" refers to any derivative made by adding to, deleting,\nor substituting -- in part or in whole -- any of the components of the\nOriginal Version, by changing formats or by porting the Font Software to a\nnew environment.\n\n"Author" refers to any designer, engineer, programmer, technical\nwriter or other person who contributed to the Font Software.\n\nPERMISSION & CONDITIONS\nPermission is hereby granted, free of charge, to any person obtaining\na copy of the Font Software, to use, study, copy, merge, embed, modify,\nredistribute, and sell modified and unmodified copies of the Font\nSoftware, subject to the following conditions:\n\n1) Neither the Font Software nor any of its individual components,\nin Original or Modified Versions, may be sold by itself.\n\n2) Original or Modified Versions of the Font Software may be bundled,\nredistributed and/or sold with any software, provided that each copy\ncontains the above copyright notice and this license. These can be\nincluded either as stand-alone text files, human-readable headers or\nin the appropriate machine-readable metadata fields within text or\nbinary files as long as those fields can be easily viewed by the user.\n\n3) No Modified Version of the Font Software may use the Reserved Font\nName(s) unless explicit written permission is granted by the corresponding\nCopyright Holder. This restriction only applies to the primary font name as\npresented to the users.\n\n4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font\nSoftware shall not be used to promote, endorse or advertise any\nModified Version, except to acknowledge the contribution(s) of the\nCopyright Holder(s) and the Author(s) or with their explicit written\npermission.\n\n5) The Font Software, modified or unmodified, in part or in whole,\nmust be distributed entirely under this license, and must not be\ndistributed under any other license. The requirement for fonts to\nremain under this license does not apply to any document created\nusing the Font Software.\n\nTERMINATION\nThis license becomes null and void if any of the above conditions are\nnot met.\n\nDISCLAIMER\nTHE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,\nEXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF\nMERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT\nOF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE\nCOPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,\nINCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL\nDAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING\nFROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM\nOTHER DEALINGS IN THE FONT SOFTWARE.\n',
  librecaslondisplay:
    'Copyright 2012 The Libre Caslon Display Authors (https://github.com/impallari/Libre-Caslon-Display)\n\nThis Font Software is licensed under the SIL Open Font License, Version 1.1.\nThis license is copied below, and is also available with a FAQ at:\nhttp://scripts.sil.org/OFL\n\n\n-----------------------------------------------------------\nSIL OPEN FONT LICENSE Version 1.1 - 26 February 2007\n-----------------------------------------------------------\n\nPREAMBLE\nThe goals of the Open Font License (OFL) are to stimulate worldwide\ndevelopment of collaborative font projects, to support the font creation\nefforts of academic and linguistic communities, and to provide a free and\nopen framework in which fonts may be shared and improved in partnership\nwith others.\n\nThe OFL allows the licensed fonts to be used, studied, modified and\nredistributed freely as long as they are not sold by themselves. The\nfonts, including any derivative works, can be bundled, embedded, \nredistributed and/or sold with any software provided that any reserved\nnames are not used by derivative works. The fonts and derivatives,\nhowever, cannot be released under any other type of license. The\nrequirement for fonts to remain under this license does not apply\nto any document created using the fonts or their derivatives.\n\nDEFINITIONS\n"Font Software" refers to the set of files released by the Copyright\nHolder(s) under this license and clearly marked as such. This may\ninclude source files, build scripts and documentation.\n\n"Reserved Font Name" refers to any names specified as such after the\ncopyright statement(s).\n\n"Original Version" refers to the collection of Font Software components as\ndistributed by the Copyright Holder(s).\n\n"Modified Version" refers to any derivative made by adding to, deleting,\nor substituting -- in part or in whole -- any of the components of the\nOriginal Version, by changing formats or by porting the Font Software to a\nnew environment.\n\n"Author" refers to any designer, engineer, programmer, technical\nwriter or other person who contributed to the Font Software.\n\nPERMISSION & CONDITIONS\nPermission is hereby granted, free of charge, to any person obtaining\na copy of the Font Software, to use, study, copy, merge, embed, modify,\nredistribute, and sell modified and unmodified copies of the Font\nSoftware, subject to the following conditions:\n\n1) Neither the Font Software nor any of its individual components,\nin Original or Modified Versions, may be sold by itself.\n\n2) Original or Modified Versions of the Font Software may be bundled,\nredistributed and/or sold with any software, provided that each copy\ncontains the above copyright notice and this license. These can be\nincluded either as stand-alone text files, human-readable headers or\nin the appropriate machine-readable metadata fields within text or\nbinary files as long as those fields can be easily viewed by the user.\n\n3) No Modified Version of the Font Software may use the Reserved Font\nName(s) unless explicit written permission is granted by the corresponding\nCopyright Holder. This restriction only applies to the primary font name as\npresented to the users.\n\n4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font\nSoftware shall not be used to promote, endorse or advertise any\nModified Version, except to acknowledge the contribution(s) of the\nCopyright Holder(s) and the Author(s) or with their explicit written\npermission.\n\n5) The Font Software, modified or unmodified, in part or in whole,\nmust be distributed entirely under this license, and must not be\ndistributed under any other license. The requirement for fonts to\nremain under this license does not apply to any document created\nusing the Font Software.\n\nTERMINATION\nThis license becomes null and void if any of the above conditions are\nnot met.\n\nDISCLAIMER\nTHE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,\nEXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF\nMERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT\nOF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE\nCOPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,\nINCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL\nDAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING\nFROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM\nOTHER DEALINGS IN THE FONT SOFTWARE.\n',
};
// Only audited, redistributable fonts are bundled. Device fonts remain fallbacks.
export function templateFonts(values, library = []) {
  const theme = values['site:template'];
  const saved = Object.entries(values)
    .filter(
      ([key]) =>
        key.startsWith('layout:') ||
        key.startsWith('css:') ||
        key === 'site:design' ||
        key === 'site:header',
    )
    .map(([, value]) => value)
    .join(' ');
  // IDs carry the digest and file type. A frozen export can resolve the
  // original file even after its label or availability changes.
  const uploads = new Map();
  for (const [family, digest, ext] of saved.matchAll(
    /\bstudio-([a-f0-9]{64})-(woff2?|ttf|otf)\b/g,
  )) {
    uploads.set(family, {
      family,
      source: '/api/media/' + digest + '.' + ext,
      weight: '400',
      style: 'normal',
      format: {
        ttf: 'truetype',
        otf: 'opentype',
        woff: 'woff',
        woff2: 'woff2',
      }[ext],
    });
  }
  // Family IDs do not expose a workspace's file paths. Only files in
  // the exported snapshot are permitted to become CSS font sources.
  const local = [];
  for (const { id, faces } of library) {
    if (!/^gf-[a-f0-9]{64}$/.test(id) || !saved.includes(id)) continue;
    for (const { key, style, weight, range } of faces) {
      const ext = /^[a-f0-9]{64}\.(woff2?|ttf|otf)$/.exec(key)?.[1];
      if (
        !ext ||
        !/^(normal|italic)$/.test(style) ||
        !/^\d{1,4}( \d{1,4})?$/.test(weight) ||
        (range && !/^[uU+a-fA-F0-9?, -]+$/.test(range))
      )
        throw Error('Invalid font metadata.');
      local.push({
        family: id,
        source: '/api/media/' + key,
        style,
        weight,
        range,
        format: {
          ttf: 'truetype',
          otf: 'opentype',
          woff: 'woff',
          woff2: 'woff2',
        }[ext],
      });
    }
  }
  return bundledFonts
    .filter(
      (font) =>
        ['regelerate', 'notebook-purple', 'notebook-white'].includes(theme) ||
        ['regelerate', 'notebook-purple', 'notebook-white'].includes(
          values['site:appearance'],
        ) ||
        (theme === 'swiss' && font.family === 'Caveat') ||
        saved.includes(font.family),
    )
    .concat([...uploads.values()], local);
}
export function templateFontCss(values, map, library = []) {
  const fonts = templateFonts(values, library).filter(
    (font) => map[font.source],
  );
  if (!fonts.length) return '';
  const notices = [
    ...new Set(fonts.map((font) => font.license).filter(Boolean)),
  ]
    .map((key) => '/* ' + fontLicenses[key] + ' */')
    .join('\n');
  return notices + '\n' + fontFaces(fonts, map);
}
export function fontFaces(fonts, map) {
  return fonts
    .map(
      (font) =>
        `@font-face{font-family:${JSON.stringify(font.family)};font-style:${font.style};font-weight:${font.weight};font-display:swap;${font.range ? 'unicode-range:' + font.range + ';' : ''}src:url(${JSON.stringify(map[font.source])}) format("${font.format || 'truetype'}");}`,
    )
    .join('\n');
}

// Same precedence as pageRules in the renderer. This module also runs in
// source-only checkouts, with no TypeScript loader or Studio database.
function publicationRules(values) {
  const rules = JSON.parse(values['site:design'] || '{}').rules || [];
  const scopes = new Map();
  for (const r of rules) {
    if (!scopes.has(r.scope)) scopes.set(r.scope, new Map());
    scopes.get(r.scope).set(r.target, r);
  }
  return (page, id) => ({
    ...scopes.get('*')?.get(id),
    ...(page !== 'home' && scopes.get(':content')?.get(id)),
    ...scopes.get(page)?.get(id),
  });
}

// Offer only visible custom HTML data as inert, deduplicated text. Keep
// URLs in Pages so the publisher can still apply the final media mappings.
export function publicationLiterals(values) {
  const rule = publicationRules(values);
  const removed = new Set(JSON.parse(values['pages:removed'] || '[]'));
  const parts = new Set();
  for (const [key, raw] of Object.entries(values)) {
    if (!key.startsWith('layout:') || removed.has(key.slice(7))) continue;
    const { nodes } = JSON.parse(raw);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    for (const n of nodes) {
      if (n.kind !== 'html') continue;
      let ancestor = n;
      const seen = new Set();
      while (
        ancestor &&
        !ancestor.hidden &&
        !ancestor.deleted &&
        !rule(key.slice(7), ancestor.id).hidden &&
        !seen.has(ancestor.id)
      ) {
        seen.add(ancestor.id);
        ancestor = byId.get(ancestor.parentId);
      }
      if (ancestor) continue;
      for (const text of [n.html, n.css, n.javascript]) {
        if (!text || text.length < 16384) continue;
        for (const literal of text.split(
          /(?:https?:)?\/\/[^\s"'<>]+|\/(?:templates|api\/media)\/[\w./-]+|<\/(?:script|style)>/gi,
        ))
          if (literal.length >= 16384) parts.add(literal);
      }
    }
  }
  return parts;
}
