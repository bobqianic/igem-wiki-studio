import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Load PDF.js only when a preview is requested. Release the full document
// and its worker once the first page has been rasterized.
export async function loadCover(url: string, signal: AbortSignal) {
  signal.throwIfAborted();
  GlobalWorkerOptions.workerSrc = workerUrl;
  const base = '/assets/pdfjs/';
  const loading = getDocument({
    url,
    cMapUrl: base + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: base + 'standard_fonts/',
    wasmUrl: base + 'wasm/',
    iccUrl: base + 'iccs/',
    useSystemFonts: true,
    disableAutoFetch: true,
    disableStream: true,
  });
  const cancel = () => {
    void loading.destroy().catch(() => {});
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const doc = await loading.promise;
    const page = await doc.getPage(1);
    signal.throwIfAborted();
    const { width, height } = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: Math.min(480 / width, 360 / height),
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const render = page.render({ canvas, viewport });
    await render.promise;
    signal.throwIfAborted();
    return canvas.toDataURL('image/webp', 0.9);
  } finally {
    signal.removeEventListener('abort', cancel);
    if (!signal.aborted) await loading.destroy();
  }
}
