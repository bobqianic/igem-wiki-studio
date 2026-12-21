'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CanvasNode } from './canvas-schema';
import { htmlDocument, loadHtmlFrame } from './html-document';
import { resolveFrameMedia, type FrameCache } from './frame-media';
import { followHtmlLink } from './html-navigation';
import { closeHtmlPdf } from './html-pdf';
import { watchHtmlFrame } from './html-visibility';

export function CustomHtmlBlock({
  node,
  editing = false,
  interacting = false,
}: {
  node: CanvasNode;
  editing?: boolean;
  interacting?: boolean;
}) {
  const { html, css, javascript } = node;
  const source = useMemo(
    () => htmlDocument({ html, css, javascript }),
    [html, css, javascript],
  );
  const [document, setDocument] = useState(source);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);
  const imageCache = useRef<FrameCache>(new Map());
  useEffect(() => {
    if (source === document) return;
    const timer = setTimeout(() => {
      setError('');
      setDocument(source);
    }, 600);
    return () => clearTimeout(timer);
  }, [source, document]);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let stopDocument: (() => void) | undefined;
    const base = window.document.baseURI;
    async function preview() {
      const {
        source: resolved,
        images,
        files,
        failures,
      } = await resolveFrameMedia(
        document,
        base,
        controller.signal,
        imageCache.current,
        editing,
      );
      if (!active || !frame.current) return;
      stopDocument = loadHtmlFrame(
        frame.current,
        resolved,
        base,
        images,
        editing && !interacting,
        files,
      );
      setError(
        failures.length
          ? `Could not load media: ${failures.join(', ')}. Check the file or sign in again.`
          : '',
      );
    }
    const stop = frame.current
      ? watchHtmlFrame(frame.current, () => {
          void preview();
        })
      : undefined;
    return () => {
      stop?.();
      stopDocument?.();
      active = false;
      controller.abort();
    };
  }, [document, editing, interacting, retry]);
  useEffect(() => {
    const element = frame.current;
    const receive = (event: MessageEvent) => {
      if (frame.current) followHtmlLink(event, frame.current, setError);
      if (
        event.source === frame.current?.contentWindow &&
        event.data?.type === 'custom-html-error' &&
        typeof event.data.message === 'string'
      )
        setError(event.data.message.slice(0, 500));
    };
    window.addEventListener('message', receive);
    return () => {
      window.removeEventListener('message', receive);
      if (element) closeHtmlPdf(element);
    };
  }, []);
  return (
    <div
      className="custom-html-block"
      data-html-editing={(editing && !interacting) || undefined}
    >
      <iframe
        ref={frame}
        tabIndex={editing && !interacting ? -1 : undefined}
        className="custom-html-frame"
        title={node.alt || node.name || 'Custom HTML animation'}
        sandbox="allow-scripts allow-same-origin allow-presentation"
        allow="autoplay *; fullscreen *; picture-in-picture *"
        allowFullScreen
        referrerPolicy="no-referrer"
        data-html-document={document}
      />
      {error && <output className="custom-html-error">{error}</output>}
      {error.startsWith('Could not load media:') && (
        <button type="button" onClick={() => setRetry((value) => value + 1)}>
          {/\.(mp4|webm|wav|mp3|ogg)\b/i.test(error)
            ? 'Retry media'
            : 'Retry images'}
        </button>
      )}
    </div>
  );
}
