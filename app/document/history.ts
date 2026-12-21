import { validateLayout, type CanvasLayout } from './schema';
import { mergeSnapshot, sameSnapshot } from './property-merge';

export const same = sameSnapshot;
export function mergeLayouts(
  base: CanvasLayout,
  local: CanvasLayout,
  remote: CanvasLayout,
  preferRemote = false,
  review?:import('./merge-review').MergeReview,
) {
  const paths: string[] = [];
  const layout = mergeSnapshot(base, remote, local, paths, '', preferRemote,undefined,review);
  const conflicts = paths.map((p) =>
    p.startsWith('/customCss/styles/source')
      ? 'Custom CSS'
      : p === '/order'
        ? 'Layer order'
        : p
            .replace(/^\/nodes\//, '')
            .replace(/^\//, '')
            .split('/')
            .join(' · '),
  );
  if (!validateLayout(layout))
    return {
      layout: preferRemote ? remote : local,
      conflicts: [...conflicts, 'Nested layer hierarchy'],
    };
  return { layout, conflicts };
}
export type History = {
  current: CanvasLayout;
  past: CanvasLayout[];
  future: CanvasLayout[];
  group?: string;
};
export type HistoryAction =
  | { type: 'edit'; value: CanvasLayout; group?: string }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'end' }
  | { type: 'reset'; value: CanvasLayout; previous?: CanvasLayout }
  | { type: 'rebase'; base: CanvasLayout; remote: CanvasLayout };
export function historyReducer(state: History, action: HistoryAction): History {
  if (action.type === 'end') return { ...state, group: undefined };
  if (action.type === 'reset')
    return {
      current: action.value,
      past: action.previous ? [action.previous] : [],
      future: [],
    };
  if (action.type === 'rebase') {
    // A teammate's live change is folded into every undo/redo step, so Undo
    // reverts only your own edits and never removes their work.
    // Rebuilding an untouched layout changes JSON property order. That can
    // mark it dirty, start an autosave and unmount the active canvas gesture.
    const fold = (layout: CanvasLayout) =>
      same(layout, action.base)
        ? action.remote
        : mergeLayouts(action.base, layout, action.remote).layout;
    return {
      current: fold(state.current),
      past: state.past.map(fold),
      future: state.future.map(fold),
      group: state.group,
    };
  }
  if (action.type === 'undo') {
    if (!state.past.length) return state;
    return {
      current: state.past.at(-1)!,
      past: state.past.slice(0, -1),
      future: [state.current, ...state.future],
    };
  }
  if (action.type === 'redo') {
    if (!state.future.length) return state;
    return {
      current: state.future[0],
      past: [...state.past, state.current].slice(-50),
      future: state.future.slice(1),
    };
  }
  if (same(state.current, action.value)) return state;
  return {
    current: action.value,
    past:
      action.group && action.group === state.group
        ? state.past
        : [...state.past, state.current].slice(-50),
    future: [],
    group: action.group,
  };
}
