'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cssError } from '../custom-css';
import { validateLayout } from '../document/schema';
import type { CanvasContextValue } from '../page-canvas';
import type { DocumentSession } from './use-document-session';

type SaveOptions = {
  session: DocumentSession;
  ctx: CanvasContextValue;
  page: string;
  uploading: boolean;
  pauseAutoSave: boolean;
  setNotice: (text: string) => void;
  setError: (text: string) => void;
};

export function useLayoutPersistence({
  session,
  ctx,
  page,
  uploading,
  pauseAutoSave,
  setNotice,
  setError,
}: SaveOptions) {
  const { current, base, setBase, trackSave, cancelSave, conflict, changed } =
    session;
  const saving = useRef(false);
  const [syncState, setSyncState] = useState<
    'idle' | 'saving' | 'invalid' | 'retry'
  >('idle');

  async function persist(quiet: boolean, forNavigation: boolean) {
    if (
      saving.current ||
      ctx.busy ||
      uploading ||
      conflict ||
      (!forNavigation && ctx.locked)
    )
      return false;
    if (!changed) return true;
    const styleError = cssError(current.customCss || '');
    if (styleError || !validateLayout(current)) {
      if (quiet) setSyncState('invalid');
      else {
        setError(
          styleError ||
            'Check the media URL and property values. Embeds must use an iGEM, YouTube, or Vimeo embed URL.',
        );
      }
      return false;
    }
    const pending = { layout: current, version: base.version + 1 };
    saving.current = true;
    trackSave(pending);
    if (quiet) setSyncState('saving');
    let saved = false;
    try {
      saved = await ctx.save(
        'layout:' + page,
        JSON.stringify(current),
        base.version,
        quiet ? { quiet: true } : undefined,
      );
      if (saved) {
        setBase((previous) =>
          previous.version > pending.version ? previous : pending,
        );
        setSyncState('idle');
        if (!quiet) setNotice('Layout saved.');
      }
      return saved;
    } finally {
      saving.current = false;
      if (!saved) {
        cancelSave(pending);
        if (quiet) setSyncState('retry');
        else
          setError(
            'Layout was not saved. Check the message above; your draft is retained.',
          );
      }
    }
  }
  const autoSave = useRef(persist);
  useLayoutEffect(() => {
    autoSave.current = persist;
  });
  useEffect(() => {
    if (
      !changed ||
      conflict ||
      ctx.locked ||
      ctx.busy ||
      uploading ||
      pauseAutoSave
    )
      return;
    const timer = setTimeout(
      () => void autoSave.current(true, false),
      syncState === 'retry' ? 3000 : 600,
    );
    return () => clearTimeout(timer);
  }, [
    changed,
    current,
    base.version,
    conflict,
    ctx.locked,
    ctx.busy,
    uploading,
    pauseAutoSave,
    syncState,
  ]);
  return {
    save: (forNavigation = false) => persist(false, forNavigation),
    syncState,
  };
}
