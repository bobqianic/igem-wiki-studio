import { useEffect, useRef } from 'react';
import type { Artwork } from '../document/template-design';
import {
  frameDocument,
  resolveFrameMedia,
  type FrameCache,
} from '../frame-media';
import { mediaReferences } from '../frame-references';
import { loadSandboxDocument } from '../html-document';
import { watchHtmlFrame } from '../html-visibility';
export { frameDocument } from '../frame-media';

export function ArtFrame({ art, title }: { art: Artwork; title?: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const cache = useRef<FrameCache>(new Map());
  // Keep the authored references for export. In a live editor the parent
  // resolves them first so no bearer tickets reach untrusted custom scripts.
  const raw = JSON.stringify(art);
  const media =
    mediaReferences(raw).length > 0 ||
    raw.includes('/api/media/') ||
    raw.includes('/mcp/media/') ||
    (typeof window === 'undefined' && /<(?:audio|video)\b/i.test(art.markup));
  useEffect(() => {
    const el = frame.current;
    if (!media || !el) {
      cache.current.clear();
      return;
    }
    const controller = new AbortController();
    let close: (() => void) | undefined;
    const stop = watchHtmlFrame(el, () => {
      void resolveFrameMedia(
        raw,
        document.baseURI,
        controller.signal,
        cache.current,
      ).then(({ source, images, files, failures }) => {
        if (controller.signal.aborted) return;
        const html = frameDocument(JSON.parse(source), images);
        if (failures.length) el.dataset.mediaError = failures.join(', ');
        else delete el.dataset.mediaError;
        close = loadSandboxDocument(el, html, files);
      });
    });
    return () => {
      controller.abort();
      stop();
      close?.();
    };
  }, [raw, media]);
  const vb = art.markup.match(
    /viewBox\s*=\s*["']\s*[-\d.]+[ ,]+[-\d.]+[ ,]+([\d.]+)[ ,]+([\d.]+)/i,
  );
  const ratio =
    vb && Number(vb[1]) > 0 && Number(vb[2]) > 0
      ? Number(vb[1]) / Number(vb[2])
      : undefined;
  return (
    <iframe
      className="ds-art-frame"
      title={title || 'Interactive graphic'}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      ref={frame}
      data-ds-art={media && typeof window === 'undefined' ? raw : undefined}
      srcDoc={media ? undefined : frameDocument(art)}
      style={{
        display: 'block',
        border: 0,
        width: '100%',
        maxWidth: '100%',
        height: art.height ?? (ratio ? 'auto' : 220),
        aspectRatio: ratio,
      }}
    />
  );
}
