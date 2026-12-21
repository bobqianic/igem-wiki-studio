import type { Artwork } from './document/template-design';
import { editorImageURL } from './editor-image';
import { dynamicHtmlImages } from '../scripts/export-media.mjs';
import { localFrameMedia, htmlImageBridge } from './html-image';
import { mediaReferences, replaceMedia } from './frame-references';

export type FrameCache = Map<string, string | Blob>;
export type FrameFiles = Record<string, Blob>;

// The parent alone fetches project assets. Neither signed media URLs nor
// application credentials are needed by a widget. Audio and video go through
// structured clone as Blobs, avoiding base64 expansion or huge document URLs.
export async function resolveFrameMedia(
  source: string,
  base: string,
  signal: AbortSignal,
  cache: FrameCache,
  editing = false,
) {
  const jobs = new Map<string, string[]>();
  for (const [reference, href] of localFrameMedia(source, base)) {
    const path = new URL(href).pathname;
    const preview = editing ? editorImageURL(href) : href;
    const url =
      path.startsWith('/api/media/') && preview === href
        ? href + '?inline=1'
        : preview;
    const entries = jobs.get(url) ?? [];
    entries.push(reference);
    jobs.set(url, entries);
  }
  for (const key of cache.keys()) if (!jobs.has(key)) cache.delete(key);
  const failures: string[] = [];
  const files: FrameFiles = {};
  const replacements = new Map<string, string>();
  const resolve = async ([url, refs]: [string, string[]]) => {
    try {
      let value = cache.get(url);
      if (!value) {
        const response = await fetch(url, {
          credentials: 'same-origin',
          mode: 'same-origin',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
          signal,
        });
        if (!response.ok) throw Error('HTTP ' + response.status);
        const type = response.headers.get('content-type') || '';
        if (!/^(image|video|audio)\//i.test(type))
          throw Error('Unsupported media response');
        const asset = await response.blob();
        if (signal.aborted) return;
        value = type.startsWith('image/')
          ? await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result as string);
              reader.onerror = () => reject(Error('Could not read image'));
              reader.readAsDataURL(asset);
            })
          : asset;
        if (signal.aborted) return;
        cache.set(url, value);
      }
      const result =
        typeof value === 'string'
          ? value
          : 'blob:studio-' + crypto.randomUUID();
      if (typeof value !== 'string') files[result] = value;
      for (const ref of refs) replacements.set(ref, result);
    } catch (cause) {
      if (signal.aborted) return;
      // Leave no ticket in a broken image, player or the iframe's error text.
      for (const ref of refs) replacements.set(ref, 'data:,');
      const name = new URL(url, base).pathname.split('/').pop();
      failures.push(
        (name || 'media') +
          ' (' +
          (cause instanceof Error ? cause.message : 'request failed') +
          ')',
      );
    }
  };
  const entries = [...jobs];
  for (let i = 0; i < entries.length && !signal.aborted; i += 2)
    await Promise.all(entries.slice(i, i + 2).map(resolve));
  const images: Record<string, string> = {};
  for (const ref of dynamicHtmlImages(source))
    if (replacements.has(ref)) images[ref] = replacements.get(ref)!;
  return {
    source: replaceMedia(source, replacements),
    images,
    files,
    failures,
  };
}

// Keep untrusted markup and scripts in a sandbox without same-origin, popups,
// form submission, or parent navigation. SSR and live preview share this path.
export function frameDocument(
  a: Artwork,
  images: Record<string, string> = {},
  allowed = '',
) {
  const literal = (s: string) => JSON.stringify(s).replaceAll('<', '\\u003c');
  const speed = a.speed ?? 1;
  const js = (a.javascript || '')
    .replace(/<\/script/gi, '<\\/script')
    .replace(/<!--/g, '\\x3c!--');
  return (
    "<!doctype html><html><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob: " +
    allowed +
    '; media-src data: blob: ' +
    allowed +
    '; connect-src \'none\'; base-uri about:; form-action \'none\'"><base href="about:blank"><meta name="referrer" content="no-referrer"><style>html,body,#art{margin:0;height:100%;width:100%;color:#1e3442;font:16px system-ui;overflow:hidden}#art>svg{display:block;width:100%;height:100%;max-width:100%}#art{display:grid;place-items:center}*{box-sizing:border-box}@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}</style></head><body><div id="art"></div><script>' +
    (Object.keys(images).length
      ? '(' +
        htmlImageBridge.toString() +
        ')(' +
        JSON.stringify(images).replace(/</g, '\\u003c') +
        ');'
      : '') +
    'window.addEventListener("error",function(e){const box=document.createElement("div");box.style.cssText="position:fixed;inset:0;padding:10px;background:#fff1f1;color:#952828;font:13px system-ui;overflow:auto";box.textContent=e.message;document.body.replaceChildren(box)});' +
    '(()=>{window.root=document.getElementById("art");window.cleanups=[];const sheet=document.createElement("style");sheet.textContent=' +
    literal(a.css || '') +
    ';document.head.append(sheet);root.innerHTML=' +
    literal(a.markup) +
    ';' +
    'const speed=' +
    speed +
    ';const raf=window.requestAnimationFrame.bind(window);let elapsed=0,last;window.requestAnimationFrame=fn=>raf(t=>{if(last!==undefined)elapsed+=(t-last)*speed;last=t;fn(elapsed)});' +
    'raf(()=>document.getAnimations().forEach(a=>a.playbackRate=speed));})();</script><script>\n' +
    js +
    '\n</script></body></html>'
  );
}

// Static packages have public URLs rather than authenticated Studio routes.
// Add the exact published files to this frame's image/media policy only. CSS,
// JS and API requests remain blocked and no parent query parameters are used.
export function loadPublishedArt(frame: HTMLIFrameElement) {
  if (!frame.dataset.dsArt) return;
  const source = frame.dataset.dsArt;
  const refs = new Map<string, string>();
  const allowed = new Set<string>();
  for (const ref of mediaReferences(source)) {
    let url: URL;
    try {
      url = new URL(ref, document.baseURI);
    } catch {
      continue;
    }
    if (
      url.username ||
      url.password ||
      !(
        url.protocol === 'https:' ||
        (url.protocol === 'http:' && url.origin === location.origin)
      )
    )
      continue;
    if (
      url.origin === location.origin &&
      !/\/(assets\/media|templates)\//.test(url.pathname)
    )
      continue;
    if (!/^[\w./%~-]+$/.test(url.pathname)) continue;
    refs.set(ref, url.href);
    allowed.add(url.origin + url.pathname);
  }
  const markup = replaceMedia(source, refs);
  const art: Artwork = JSON.parse(markup);
  frame.srcdoc = frameDocument(art, {}, [...allowed].join(' '));
}
