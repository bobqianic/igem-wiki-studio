import { useEffect, useState } from 'react';
import {
  designLimit,
  emptyDesign,
  validateDesign,
} from '../../document/template-design';
import { canvasClipboardKey, clearCanvasClipboard } from '../../studio-storage';
import type { Clip } from './canvas-clipboard';

const lifetime = 60 * 60 * 1000;

type Entry = {
  userId?: string;
  expires: number;
  clip: Clip;
};

export type CanvasClipboard = {
  current?: Clip;
  write: (clip: Clip) => boolean;
};

// Check the complete component, including styles, links and nested artwork,
// before exposing a snapshot from browser storage to the canvas.
function validateClip(clip: Clip) {
  if (
    typeof clip.canvasId !== 'string' ||
    typeof clip.page !== 'string' ||
    typeof clip.label !== 'string' ||
    (clip.anchor !== undefined && typeof clip.anchor !== 'string') ||
    !Number.isFinite(clip.x) ||
    !Number.isFinite(clip.y) ||
    !Array.isArray(clip.blocks) ||
    !clip.blocks.length ||
    clip.blocks.some((block) => !block.canvas)
  )
    throw Error('Copy a visible object first.');
  validateDesign({
    ...emptyDesign(),
    components: [
      { id: 'clipboard', name: clip.label + ' copy', blocks: clip.blocks },
    ],
  });
}

function restore(userId?: string): Entry | undefined {
  if (!userId) return;
  try {
    const raw = localStorage.getItem(canvasClipboardKey);
    if (!raw || raw.length > designLimit + 4096) return;
    const entry: Entry = JSON.parse(raw);
    if (!Number.isFinite(entry.expires) || entry.expires <= Date.now()) {
      if (localStorage.getItem(canvasClipboardKey) === raw)
        clearCanvasClipboard();
      return;
    }
    if (entry.userId !== userId || entry.expires > Date.now() + lifetime)
      return;
    validateClip(entry.clip);
    entry.clip.count = 0;
    return entry;
  } catch {
    // Storage can be unavailable or contain a snapshot with an older schema.
    return;
  }
}

export function useCanvasClipboard(userId?: string): CanvasClipboard {
  const [entry, setEntry] = useState<Entry>();
  useEffect(() => {
    const sync = () => setEntry(restore(userId));
    const storage = (event: StorageEvent) => {
      if (event.key === canvasClipboardKey || event.key === null) sync();
    };
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) sync();
    };
    window.addEventListener('storage', storage);
    window.addEventListener('pageshow', resume);
    sync();
    return () => {
      window.removeEventListener('storage', storage);
      window.removeEventListener('pageshow', resume);
    };
  }, [userId]);

  useEffect(() => {
    if (!entry) return;
    const timer = window.setTimeout(
      () => {
        // A newer copy may already have been made in another tab.
        setEntry(restore(userId));
      },
      Math.max(0, entry.expires - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [entry, userId]);

  return {
    get current() {
      return entry && entry.userId === userId && entry.expires > Date.now()
        ? entry.clip
        : undefined;
    },
    write(clip) {
      validateClip(clip);
      const next = { userId, expires: Date.now() + lifetime, clip };
      setEntry(next);
      if (!userId) return false;
      try {
        localStorage.setItem(canvasClipboardKey, JSON.stringify(next));
        return true;
      } catch {
        clearCanvasClipboard();
        return false;
      }
    },
  };
}
