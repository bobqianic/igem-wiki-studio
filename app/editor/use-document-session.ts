'use client';
import {
  useState,
  useLayoutEffect,
  useEffect,
  useMemo,
  useReducer,
  useRef,
} from 'react';
import { useDraftBackup } from './draft-backup';
import { useDraftSlot } from './draft-sync';
import { materialize, type BuiltinInfo } from '../document/operations';
import { same, historyReducer, mergeLayouts } from '../document/history';
import {
  validateLayout,
  type CanvasLayout,
  type CanvasNode,
} from '../document/schema';

// A local draft, its saved base and undo history move together. A revision
// acknowledged by the server must not overwrite edits typed during the save.
export function useDocumentSession(
  layout: CanvasLayout,
  version: number,
  builtins: BuiltinInfo[],
  page: string,
  recoveryScope?: string,
) {
  const [base, setBase] = useState(() => ({
    layout: materialize(layout, builtins),
    version,
  }));
  const slot = useDraftSlot(recoveryScope, 'layout');
  const local = slot.initial?.page === page ? slot.initial : undefined;
  const recovered =
    local && !same(base.layout, local.layout) ? local : undefined;
  const [restored] = useState(() =>
    recovered?.original && recovered.version !== base.version
      ? mergeLayouts(recovered.original, recovered.layout, base.layout)
      : undefined,
  );
  const [history, dispatch] = useReducer(historyReducer, {
    current: restored?.layout ?? recovered?.layout ?? base.layout,
    past: recovered ? [base.layout] : [],
    future: [],
  });
  const current = history.current,
    currentRef = useRef(current);
  useLayoutEffect(() => {
    currentRef.current = current;
  }, [current]);
  const [conflict, setConflict] = useState<{
    remote: CanvasLayout;
    version: number;
    merged: CanvasLayout;
    theirs?: CanvasLayout;
    comparison?: { original: CanvasLayout; local: CanvasLayout };
    fields: string[];
  } | null>(() =>
    recovered &&
    recovered.version !== base.version &&
    (!restored || restored.conflicts.length)
      ? {
          remote: base.layout,
          version: base.version,
          merged: restored?.layout ?? recovered.layout,
          comparison: recovered.original
            ? { original: recovered.original, local: recovered.layout }
            : undefined,
          theirs: recovered.original
            ? mergeLayouts(
                recovered.original,
                recovered.layout,
                base.layout,
                true,
              ).layout
            : undefined,
          fields: restored?.conflicts ?? [
            'Recovered layout from an older revision',
          ],
        }
      : null,
  );
  const ownSave = useRef<{ layout: CanvasLayout; version: number } | null>(
    null,
  );
  const changed = useMemo(
    () => !same(current, base.layout),
    [current, base.layout],
  );
  const backupRecord = useMemo(
    () =>
      changed
        ? {
            page,
            version: base.version,
            layout: current,
            original: base.layout,
          }
        : undefined,
    [changed, page, base, current],
  );
  const backup = useDraftBackup(
    slot,
    !!recoveryScope && !conflict && (!!local || changed || !slot.initial),
    backupRecord,
    changed && !validateLayout(current),
  );
  const builtinSpec = JSON.stringify(
    builtins.map(({ id, label, defaults, linkPath }) => ({
      id,
      label,
      defaults,
      linkPath,
    })),
  );
  const builtinInfo = useMemo(
    () =>
      JSON.parse(builtinSpec) as {
        id: string;
        label: string;
        defaults?: Partial<CanvasNode>;
        linkPath?: string;
      }[],
    [builtinSpec],
  );
  useEffect(() => {
    if (version <= base.version) return;
    const remote = materialize(layout, builtinInfo);
    if (
      ownSave.current?.version === version &&
      same(ownSave.current.layout, remote)
    ) {
      setBase({ layout: remote, version });
      ownSave.current = null;
      return;
    }
    if (same(currentRef.current, base.layout)) {
      dispatch({ type: 'rebase', base: base.layout, remote });
      setBase({ layout: remote, version });
      setConflict(null);
      return;
    }
    const result = mergeLayouts(base.layout, currentRef.current, remote);
    if (result.conflicts.length) {
      setConflict({
        remote,
        version,
        merged: result.layout,
        comparison: { original: base.layout, local: currentRef.current },
        theirs: mergeLayouts(base.layout, currentRef.current, remote, true)
          .layout,
        fields: result.conflicts,
      });
      return;
    }
    dispatch({ type: 'rebase', base: base.layout, remote });
    setBase({ layout: remote, version });
    setConflict(null);
  }, [version, layout, base.version, base.layout, builtinInfo]); // A revision is the synchronization boundary.

  function trackSave(next: typeof base) {
    ownSave.current = next;
  }
  function cancelSave(next: typeof base) {
    if (ownSave.current === next) ownSave.current = null;
  }
  return {
    base,
    setBase,
    history,
    dispatch,
    current,
    currentRef,
    changed,
    backup,
    conflict,
    setConflict,
    trackSave,
    cancelSave,
  };
}
export type DocumentSession = ReturnType<typeof useDocumentSession>;
