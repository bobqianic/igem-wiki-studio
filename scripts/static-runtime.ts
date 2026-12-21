import { startWebsiteAccessibility } from '../app/site-accessibility';
startWebsiteAccessibility('published:' + (document.body.dataset.siteBase || '/'));
import { watchFrames } from '../app/renderer/fit-frames';
for (const root of document.querySelectorAll<HTMLElement>('.page-css-root')) watchFrames(root);
import { startSectionLinks } from '../app/section-links';
startSectionLinks();
import { startWebsiteSearch } from '../app/site-search';
const searchURL = document.body.dataset.siteSearch;
if (searchURL) startWebsiteSearch(async () => (await import(/* @vite-ignore */ searchURL)).default, document.body.dataset.siteBase || '/');
import { serveHtmlSearch } from '../app/html-search';
const searchHost = window as Window & {__htmlSearchBridge?: unknown; websiteSearch?: {search: Parameters<typeof serveHtmlSearch>[0]}};
if (!searchHost.__htmlSearchBridge && searchHost.websiteSearch) serveHtmlSearch(searchHost.websiteSearch.search);
import '../app/globals.css';
import { watchImageDisplay,watchImageCrops } from '../app/image-display';
watchImageCrops(document);
document
  .querySelectorAll<HTMLImageElement>('img[data-image-small]')
  .forEach(watchImageDisplay);
if (document.querySelector('model-viewer')) void import('@google/model-viewer');

import { startTemplateMotion } from '../app/template-motion';
for (const root of document.querySelectorAll<HTMLElement>(
  '[data-template-theme]',
))
  startTemplateMotion(root);

import { startReferenceNavigation } from '../app/reference-navigation';
startReferenceNavigation();

if (document.querySelector('[data-pdf-parts]'))
  void import('../app/pdf-parts-viewer').then(({ startPdfParts }) => startPdfParts());

import { loadPublishedArt } from '../app/frame-media';
document.querySelectorAll<HTMLIFrameElement>('iframe[data-ds-art]').forEach(loadPublishedArt);

import { loadHtmlFrame } from '../app/html-document';
import { followHtmlLink } from '../app/html-navigation';
import { watchHtmlFrame } from '../app/html-visibility';
const htmlRoutes = JSON.parse(document.body.dataset.customHtmlRoutes || '{}');
const htmlImages = JSON.parse(
  atob(document.body.dataset.customHtmlMedia || 'e30='),
);
const htmlSources = new Map<string, Promise<unknown>>();
function loadHtmlSource(url: string, hash?:string): Promise<unknown> {
  const key = (hash || '') + '|' + url;
  if (!htmlSources.has(key))
    htmlSources.set(
      key,
      (async () => {
        const target = new URL(url, document.baseURI);
        if (hash ? (!/^[a-f0-9]{64}$/.test(hash) || target.origin !== 'https://static.igem.wiki') : target.origin !== location.origin)
          throw Error('Invalid custom HTML source origin');
        const response = await fetch(target,hash ? {credentials:'omit',redirect:'error'} : {});
        if (!response.ok) throw Error('Could not load custom HTML component');
        if (!hash) return response.json();
        const bytes = await response.arrayBuffer();
        const digest = await crypto.subtle.digest('SHA-256',bytes);
        if (Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('') !== hash)
          throw Error('Custom HTML data integrity check failed');
        return JSON.parse(new TextDecoder().decode(bytes));
      })(),
    );
  return htmlSources.get(key)!;
}
for (const frame of document.querySelectorAll<HTMLIFrameElement>(
  '.custom-html-frame[data-html-document], .custom-html-frame[data-html-source]',
)) {
  watchHtmlFrame(frame, () => {
    if (frame.dataset.htmlSource) {
      void loadHtmlSource(frame.dataset.htmlSource)
        .then(async (source) => {
          if (!Array.isArray(source) || source.length > 1000)
            throw Error('Invalid component');
          const parts = await Promise.all(
            source.map(async (part: unknown) => {
              if (typeof part === 'string') return part;
              if (
                !part ||
                typeof part !== 'object' ||
                !('url' in part) ||
                typeof part.url !== 'string'
              )
                throw Error('Invalid component part');
              const text = await loadHtmlSource(part.url,'hash' in part && typeof part.hash === 'string' ? part.hash : undefined);
              if (typeof text !== 'string')
                throw Error('Invalid component text');
              return text;
            }),
          );
          // Project extensions inspect saved HTML, such as Appendix document
          // links. Restore inline-frame metadata before the widget can message them.
          frame.dataset.htmlDocument = parts.join('');
          loadHtmlFrame(frame, frame.dataset.htmlDocument, document.baseURI, htmlImages);
        })
        .catch(() => {
          const error = document.createElement('output');
          error.className = 'custom-html-error';
          error.textContent =
            'Could not load this component. Reload the page to retry.';
          frame.parentElement?.appendChild(error);
        });
    } else
      loadHtmlFrame(
        frame,
        frame.dataset.htmlDocument || '',
        document.baseURI,
        htmlImages,
      );
  });
  window.addEventListener('message', (event) =>
    followHtmlLink(event, frame, undefined, htmlRoutes),
  );
}
