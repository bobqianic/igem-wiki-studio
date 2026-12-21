import { useEffect, useLayoutEffect, useState } from 'react';
import type { CanvasContextValue } from '../page-canvas';
import { validDraft as valid, type Records } from './draft-schema';
export type BackupStatus = 'saved' | 'unavailable' | 'conflict' | undefined;
export type DraftSlot<K extends keyof Records> = {
  initial?: Records[K];
  key: string;
  store: (next: Records[K] | undefined) => BackupStatus;
};

// Local and server recovery use the same account, project and template.
// Keep the recovery records out of site content, exports and MCP connections.
export function draftScope(ctx: CanvasContextValue) {
  if (
    typeof window === 'undefined' ||
    !ctx.userId ||
    !ctx.projectId ||
    !ctx.data['site:template']?.value ||
    (window as { __studioSourceBuild?: boolean }).__studioSourceBuild
  )
    return;
  return JSON.stringify([
    ctx.userId,
    ctx.projectId,
    ctx.data['site:template'].value,
  ]);
}

// Fallback for standalone tools rendered outside the synced workspace.
export function openDraft<K extends keyof Records>(
  scope: string | undefined,
  kind: K,
): DraftSlot<K> {
  const key = 'studio:draft:v1:' + kind + ':' + scope;
  let last: string | null = null;
  let initial: Records[K] | undefined;
  if (scope) {
    try {
      last = localStorage.getItem(key);
      if (last) {
        const record = JSON.parse(last);
        if (valid(kind, record)) initial = record;
      }
    } catch {
      // An unreadable entry must never prevent opening the saved project.
    }
  }
  let owned = !!initial;
  return {
    key,
    initial,
    store(next) {
      if (!next && !owned) return;
      if (!scope) return 'unavailable';
      try {
        if (
          next &&
          (kind === 'fields' || kind === 'request') &&
          !valid(kind, next)
        )
          return 'unavailable';
        const raw = next ? JSON.stringify(next) : null;
        const current = localStorage.getItem(key);
        // A stale tab must not erase or replace a newer recovery snapshot.
        if (current !== last && current !== raw)
          return next ? 'conflict' : undefined;
        if (raw !== current) {
          if (raw === null) localStorage.removeItem(key);
          else localStorage.setItem(key, raw);
        }
        last = raw;
        owned = !!next;
        return next ? 'saved' : undefined;
      } catch {
        return 'unavailable';
      }
    },
  };
}

// Commit synchronously alongside the React update. Closing a tab during a
// debounce or before an async server response still leaves a recovery copy.
export function useDraftBackup<K extends keyof Records>(
  slot: DraftSlot<K>,
  ready: boolean,
  next: Records[K] | undefined,
  invalid = false,
) {
  const [status, setStatus] = useState<BackupStatus>();
  useLayoutEffect(() => {
    if (!ready) return;
    const result = invalid ? 'unavailable' : slot.store(next);
    // The write is synchronous. Publish its status after this commit so the
    // entire editor doesn't need a second layout pass for every keystroke.
    let active = true;
    queueMicrotask(() => {
      if (active) setStatus(result);
    });
    return () => {
      active = false;
    };
  }, [slot, ready, next, invalid]);
  useEffect(() => {
    if (status !== 'saved') return;
    const changed = (event: StorageEvent) => {
      if (event.key === slot.key || event.key === null) setStatus('conflict');
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [slot, status]);
  return status;
}
