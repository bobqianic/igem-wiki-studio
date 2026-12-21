'use client';
import { useEffect, useState } from 'react';

type SavedEditor = {
  selected?: string[];
  viewport?: number;
  zoom?: number;
  preview?: boolean;
};
type SourceWindow = Window & {
  __studioSourceResume?: { editor?: SavedEditor };
  __studioCaptureState?: () => SavedEditor & { dirty: boolean };
};

// The preview frame can hand off the editing surface across a source rebuild.
// Read once during render, then consume only the matching snapshot on mount.
export function useSourceResume() {
  const [saved] = useState(() =>
    typeof window === 'undefined'
      ? undefined
      : (window as SourceWindow).__studioSourceResume?.editor,
  );
  useEffect(() => {
    const record = (window as SourceWindow).__studioSourceResume;
    if (record && record.editor === saved) delete record.editor;
  }, [saved]);
  return saved;
}

export function useSourceCapture(
  dirty: boolean,
  selected: string[],
  viewport: number,
  zoom: number,
  preview: boolean,
) {
  useEffect(() => {
    const host = window as SourceWindow;
    const capture = () => ({ dirty, selected, viewport, zoom, preview });
    host.__studioCaptureState = capture;
    return () => {
      if (host.__studioCaptureState === capture)
        delete host.__studioCaptureState;
    };
  }, [dirty, selected, viewport, zoom, preview]);
}
