import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {publicationLiterals} from './export-media.mjs';
// The release server has no package manager. Use a conservative check only
// for the estimate. The compiler passes its full CSS parser.
const scanUrls = (css) => [...css.matchAll(/(?:url\(\s*|@import\s+)['"]?([^'"\s)]+)/gi)].map(m=>m[1]);

// React's attribute escaping, decoded once (not a general HTML parser).
const unescapeAttribute = (value) => value.replace(/&(amp|quot|#x27|#39|lt|gt);/g,
  (_, entity) => ({ amp: '&', quot: '"', '#x27': "'", '#39': "'", lt: '<', gt: '>' })[entity]);

export function sharedPublicationAssets(output, base, values={}, map={}, cssResources=scanUrls) {
  const hosted = [];
  for(const text of publicationLiterals(values)){
    const hash = createHash('sha256').update(JSON.stringify(text)).digest('hex');
    const url = map['/templates/runtime/block-'+hash+'.js'];
    if (!url) continue; // local previews and older source exports
    const u = new URL(url);
    if (u.origin !== 'https://static.igem.wiki' || u.username || u.password || url.includes('YOUR-TEAM'))
      throw Error('Map each HTML data file to its verified iGEM upload.');
    hosted.push({text, url, hash});
  }
  hosted.sort((a,b)=>b.text.length-a.text.length);
  const pending = new Map(), styles = new Map();
  const store = (text, extension) => {
    const digest = createHash('sha256').update(text).digest('hex');
    if (extension === '.css' && !styles.has(digest)) styles.set(digest, 'style-' + (styles.size + 1) + '.css');
    const name = extension === '.css' ? styles.get(digest) : digest + extension;
    pending.set(name, text);
    return `${base}assets/shared/${name}`;
  };
  return {
    rewrite(document) {
      // Preserve stylesheet order. Keep relative URLs and attributed <style>
      // elements inline: relocating them could change URL resolution or scripts.
      document = document.replace(/<style>([\s\S]*?)<\/style>/g, (whole, css) => {
        try {
          // A quoted data SVG can contain its own url(#filter). Ignore its
          // contents when deciding whether CSS has page-relative dependencies.
          const dependencies = css.replace(/url\(\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')\s*\)/gi,
            (match, quoted) => /^['"]data:/i.test(quoted) ? 'url(data:,)' : match);
          if (cssResources(dependencies).some((url) => !/^(?:https?:|data:|\/)/i.test(url))) return whole;
        } catch { return whole; }
        return `<link rel="stylesheet" href="${store(css, '.css')}">`;
      });
      // Fetch as inert JSON and reconstruct the existing opaque data frame. Never
      // navigate the sandbox to a same-origin HTML file or execute it in the parent.
      return document.replace(/data-html-document="([^"]*)"/g, (_, encoded) => {
        const source = unescapeAttribute(encoded);
        let sections=[source];
        for (const {text,url,hash} of hosted) {
          if(!source.includes(text))continue;
          sections=sections.flatMap(part=>typeof part==='string'
            ? part.split(text).flatMap((value,i)=>i?[{url,hash},value]:[value])
            : [part]);
        }
        if (sections.length>1)
          return 'data-html-source="'+store(JSON.stringify(sections),'.json')+'"';
        const parts = [];
        let offset = 0;
        for (const block of source.matchAll(/<(style|script)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
          if (block[2].length < 1024) continue;
          const start = block.index + block[0].indexOf('>') + 1;
          parts.push(source.slice(offset, start));
          parts.push({ url: store(JSON.stringify(block[2]), '.json') });
          offset = start + block[2].length;
        }
        parts.push(source.slice(offset));
        return `data-html-source="${store(JSON.stringify(parts), '.json')}"`;
      });
    },
    bytes() {
      return [...pending.values()].reduce((n,text)=>n+Buffer.byteLength(text),0);
    },
    async write() {
      const folder = path.join(output, 'public/assets/shared');
      await mkdir(folder, { recursive: true });
      for (const [name, text] of pending) await writeFile(path.join(folder, name), text);
    },
  };
}
