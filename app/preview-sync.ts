import type { Blocks } from './content';

export type PreviewSnapshot = {
  win: Window;
  ready: number;
  projectId?: string;
  page: string;
  data: Blocks;
};

// Advance the baseline only when the frame actually receives a message.
// Reloads, project switches and explicit requests to resync need a full copy.
export function sendEditorPreview(
  previous: PreviewSnapshot | undefined,
  next: PreviewSnapshot,
) {
  const { win, ready, projectId, page, data } = next;
  if (
    previous &&
    previous.win === win &&
    previous.ready === ready &&
    previous.projectId === projectId
  ) {
    const patch = previewChanges(previous.data, data);
    if (
      previous.page === page &&
      !patch.removed.length &&
      !Object.keys(patch.changes).length
    )
      return previous;
    win.postMessage(
      { type: 'prion-preview-patch', ...patch, page, projectId },
      location.origin,
    );
  } else {
    win.postMessage(
      { type: 'prion-preview-data', data, page, projectId },
      location.origin,
    );
  }
  return next;
}

/** Compare row values, not object identity: drafts and live sync can recreate rows. */
export function previewChanges(previous: Blocks, next: Blocks) {
  const changes: Blocks = {};
  const removed: string[] = [];
  for (const [id, row] of Object.entries(next)) {
    const old = previous[id];
    if (
      old !== row &&
      (!old ||
        old.value !== row.value ||
        old.version !== row.version ||
        old.author !== row.author)
    )
      changes[id] = row;
  }
  for (const id of Object.keys(previous))
    if (!Object.hasOwn(next, id)) removed.push(id);
  return { changes, removed };
}

export function applyPreviewChanges(
  previous: Blocks,
  changes: Blocks,
  removed: string[],
) {
  if (!Object.keys(changes).length && !removed.length) return previous;
  const next = { ...previous, ...changes };
  for (const id of removed) delete next[id];
  return next;
}
