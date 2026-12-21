import { useEffect, useState, type RefObject } from 'react';

// Media URLs identify immutable uploads. Keep a bounded tab-local cache of
// small previews only. Two visible cards at a time may open a PDF or decoder.
type Kind = 'pdf' | 'video';
type Job = {
  kind: Kind;
  url: string;
  subscribers: Set<(image: string) => void>;
  controller?: AbortController;
};
const jobs = new Map<string, Job>();
const cache = new Map<string, string>();
let running = 0;

function videoPoster(url: string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    function release() {
      video.onloadedmetadata =
        video.onloadeddata =
        video.onseeked =
        video.onerror =
          null;
      signal.removeEventListener('abort', fail);
      video.removeAttribute('src');
      video.load();
    }
    function fail() {
      release();
      reject(new Error('Video thumbnail unavailable'));
    }
    function draw() {
      if (video.seeking || video.readyState < 2) return;
      const { videoWidth: width, videoHeight: height } = video;
      if (!width || !height) return fail();
      try {
        const scale = Math.min(1, 480 / width, 360 / height);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return fail();
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/webp', 0.84));
        release();
      } catch {
        fail();
      }
    }
    signal.addEventListener('abort', fail, { once: true });
    video.onerror = fail;
    video.onloadedmetadata = () => {
      // Seek just past fades from black without starting playback.
      if (Number.isFinite(video.duration) && video.duration > 0.05)
        video.currentTime = Math.min(1, video.duration * 0.15);
      else video.preload = 'auto';
    };
    video.onloadeddata = video.onseeked = draw;
    video.src = url;
  });
}

async function run(job: Job) {
  const controller = (job.controller = new AbortController());
  running++;
  const timeout = window.setTimeout(() => controller.abort(), 20000);
  let image = '';
  try {
    image =
      job.kind === 'pdf'
        ? await (
            await import('./media-pdf-cover')
          ).loadCover(job.url, controller.signal)
        : await videoPoster(job.url, controller.signal);
  } catch {
    // Encrypted PDFs, unavailable files and unsupported codecs keep their icons.
  } finally {
    clearTimeout(timeout);
    running--;
    if (jobs.get(job.url) === job) {
      jobs.delete(job.url);
      if (image) {
        cache.set(job.url, image);
        if (cache.size > 80) cache.delete(cache.keys().next().value!);
      }
      job.subscribers.forEach((notify) => notify(image));
    }
    pump();
  }
}
function pump() {
  for (const job of jobs.values()) {
    if (running >= 2) return;
    if (!job.controller) void run(job);
  }
}
function request(kind: Kind, url: string, notify: (image: string) => void) {
  const cached = cache.get(url);
  if (cached) {
    notify(cached);
    return;
  }
  const job: Job = jobs.get(url) ?? { kind, url, subscribers: new Set() };
  jobs.set(url, job);
  job.subscribers.add(notify);
  pump();
  return () => {
    job.subscribers.delete(notify);
    if (!job.subscribers.size && jobs.get(url) === job) {
      jobs.delete(url);
      job.controller?.abort();
    }
  };
}

// A selected file can request a cover even when its card is outside the grid.
export function useMediaThumbnail(
  kind: Kind,
  url: string,
  card?: RefObject<HTMLElement | null>,
) {
  const [image, setImage] = useState(() => cache.get(url));
  useEffect(() => {
    if (image !== undefined) return;
    if (!card?.current || typeof IntersectionObserver === 'undefined')
      return request(kind, url, setImage);
    const element = card.current;
    let cancel: (() => void) | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) cancel ??= request(kind, url, setImage);
      else {
        cancel?.();
        cancel = undefined;
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancel?.();
    };
  }, [kind, url, card, image]);
  return image;
}
