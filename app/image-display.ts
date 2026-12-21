import { imageView } from './document/image-frame';
import { editorImageURL } from './editor-image';
const retries = new WeakSet<Event>();
const handled = new WeakSet<Event>();
const errorHandlers = new WeakMap<EventTarget, (event: Event) => void>();
export const imageDisplayRetry = (event: Event) => {
  if (event.target) errorHandlers.get(event.target)?.(event);
  return retries.has(event);
};

/** Display copies only; src and the original-download link retain the source. */
export function imageDisplayAttributes(src: string, editing = false) {
  // PNG/WebP may contain animation. Keep their original playback outside Studio.
  if (!editing && !/\.jpe?g$/i.test(src)) return {};
  const large = editorImageURL(src);
  return large === src
    ? {}
    : {
        srcSet: large + ' 1x',
        'data-image-small': editorImageURL(src, 640),
        'data-image-large': large,
        'data-image-capped': editing ? 'true' : undefined,
      };
}

// One observer and one scheduled read/write pass per document. In particular,
// switching a thumbnail source should not force layout before the next read.
type Measure = () => string | undefined;
const pools = new WeakMap<Document, ReturnType<typeof imagePool>>();
function imagePool(doc: Document) {
  const win = doc.defaultView!;
  const images = new Map<HTMLImageElement, Measure>();
  const dirty = new Set<HTMLImageElement>();
  let frame = 0;
  const flush = () => {
    frame = 0;
    const changes = new Map<HTMLImageElement, string>();
    for (const img of dirty) {
      const target = images.get(img)?.();
      if (target) changes.set(img, target);
    }
    dirty.clear();
    for (const [img, srcset] of changes) img.setAttribute('srcset', srcset);
  };
  const schedule = (img: HTMLImageElement) => {
    dirty.add(img);
    if (!frame) frame = win.requestAnimationFrame(flush);
  };
  const resize = new ResizeObserver((entries) => {
    for (const entry of entries) schedule(entry.target as HTMLImageElement);
  });
  const all = () => images.forEach((_, img) => schedule(img));
  win.addEventListener('resize', all);
  return {
    add(img: HTMLImageElement, measure: Measure) {
      images.set(img, measure);
      resize.observe(img);
      const load = () => schedule(img);
      img.addEventListener('load', load);
      schedule(img);
      return () => {
        img.removeEventListener('load', load);
        resize.unobserve(img);
        dirty.delete(img);
        images.delete(img);
        if (!images.size) {
          win.cancelAnimationFrame(frame);
          win.removeEventListener('resize', all);
          resize.disconnect();
          pools.delete(doc);
        }
      };
    },
  };
}

// Shared by React and the static website. Switch cached native-resampled
// files after load/resize without decoding the originals on a canvas.
export function watchImageDisplay(img: HTMLImageElement) {
  if (!img.dataset.imageSmall || !img.dataset.imageLarge) return;
  let original = false;
  let failedSmall = false;
  let aspect = 0;
  const update = () => {
    if (original || !img.naturalWidth || !img.clientWidth || !img.clientHeight)
      return;
    const css = getComputedStyle(img);
    const fit = css.objectFit;
    const [, , cropWidth = 1, cropHeight = 1] = css
      .getPropertyValue('--picture-crop')
      .trim()
      .split(/\s+/)
      .map(Number);
    aspect ||= img.naturalWidth / img.naturalHeight;
    // Cover needs enough pixels for the cropped dimension, not just the frame's width.
    const edges = [
      (img.clientWidth / cropWidth) * Math.max(1, 1 / aspect),
      (img.clientHeight / cropHeight) * Math.max(1, aspect),
    ];
    const required =
      (fit === 'contain' || fit === 'scale-down'
        ? Math.min(...edges)
        : Math.max(...edges)) * Math.max(1, window.devicePixelRatio || 1);
    let target =
      required <= 640 && !failedSmall
        ? img.dataset.imageSmall
        : img.dataset.imageLarge;
    if (required > 1600 && img.dataset.imageCapped !== 'true') {
      target = img.getAttribute('src') || undefined;
    }
    if (target && img.getAttribute('srcset') !== target + ' 1x')
      return target + ' 1x';
  };
  const fail = (event: Event) => {
    if (handled.has(event)) return;
    handled.add(event);
    if (img.getAttribute('srcset') === img.dataset.imageSmall + ' 1x') {
      failedSmall = true;
      retries.add(event);
      img.setAttribute('srcset', img.dataset.imageLarge + ' 1x');
    } else if (img.dataset.imageCapped !== 'true' && !original) {
      original = true;
      retries.add(event);
      img.removeAttribute('srcset');
    }
  };
  errorHandlers.set(img, fail);
  img.addEventListener('error', fail);
  const doc = img.ownerDocument;
  let pool = pools.get(doc);
  if (!pool) pools.set(doc, (pool = imagePool(doc)));
  const stop = pool.add(img, update);
  return () => {
    stop();
    img.removeEventListener('error', fail);
    errorHandlers.delete(img);
  };
}

/** Older engines without object-view-box still use the original image and
 * layout. Paint the selected pixels into the frame without a canvas copy. */
export function watchImageCrops(root: HTMLElement | Document) {
  if (CSS.supports('object-view-box', 'inset(10%)')) return;
  const cleanups: (() => void)[] = [];
  for (const img of root.querySelectorAll<HTMLImageElement>('img')) {
    const crop = getComputedStyle(img)
      .getPropertyValue('--picture-crop')
      .trim();
    if (!crop) continue;
    const [x, y, w, h] = crop.split(/\s+/).map(Number);
    if (!(w > 0 && h > 0)) continue;
    const draw = () => {
      const {
        clientWidth: width,
        clientHeight: height,
        naturalWidth: iw,
        naturalHeight: ih,
      } = img;
      if (!width || !height || !iw || !ih) return;
      const scale = Math.min(width / (iw * w), height / (ih * h));
      const W = scale * iw,
        H = scale * ih;
      const tx = (width - W * w) / 2 - x * W,
        ty = (height - H * h) / 2 - y * H;
      img.style.setProperty(
        '--picture-inset',
        imageView({ x, y, width: w, height: h }),
      );
      img.style.setProperty(
        '--picture-transform',
        'matrix(' + [W / width, 0, 0, H / height, tx, ty].join(',') + ')',
      );
      img.setAttribute('data-crop-fallback', '');
    };
    const resize = new ResizeObserver(draw);
    resize.observe(img);
    img.addEventListener('load', draw);
    draw();
    cleanups.push(() => {
      resize.disconnect();
      img.removeEventListener('load', draw);
      img.removeAttribute('data-crop-fallback');
      img.style.removeProperty('--picture-inset');
      img.style.removeProperty('--picture-transform');
    });
  }
  return () => cleanups.forEach((stop) => stop());
}
