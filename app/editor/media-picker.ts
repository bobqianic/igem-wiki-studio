import type { MouseEvent } from 'react';
import { mediaTypes } from '../media-format';
import type { BlockKind } from '../canvas-schema';

type Filter = { description: string; accept: Record<string, string[]> };
function filter(description: string, prefix: string): Filter {
  const accept: Record<string, string[]> = {};
  for (const [ext, type] of Object.entries(mediaTypes))
    if (type.startsWith(prefix)) (accept[type] ??= []).push('.' + ext);
  return { description, accept };
}
const filters = {
  image: filter('Images', 'image/'),
  video: filter('Videos', 'video/'),
  audio: filter('Audio files', 'audio/'),
  pdf: filter('PDF documents', 'application/pdf'),
  model: filter('3D models', 'model/'),
};
function preferred(kind: BlockKind) {
  return kind === 'embed'
    ? filters.video
    : kind in filters
      ? filters[kind as keyof typeof filters]
      : filters.image;
}
export function mediaAccept(kind: BlockKind) {
  return Object.values(preferred(kind).accept).flat().join(',');
}
let preferInput = false;
type PickerWindow = Window & {
  showOpenFilePicker?: (options: {
    types: Filter[];
  }) => Promise<Array<{ getFile: () => Promise<File> }>>;
};
// The native file input only supports a single combined filter. When available,
// offer separate named groups, putting the current element's type first.
export async function chooseMedia(
  event: MouseEvent<HTMLInputElement>,
  kind: BlockKind,
  upload: (file: File) => Promise<void>,
) {
  const picker = window as PickerWindow;
  if (preferInput || !picker.showOpenFilePicker || window.top !== window)
    return;
  const input = event.currentTarget;
  event.preventDefault();
  const primary = preferred(kind);
  const types =
    kind === 'template'
      ? [primary]
      : [primary, ...Object.values(filters).filter((item) => item !== primary)];
  try {
    const [handle] = await picker.showOpenFilePicker({ types });
    if (handle && input.isConnected) await upload(await handle.getFile());
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    // Sandboxed or managed browsers may only permit the standard input.
    preferInput = true;
    if (input.isConnected && navigator.userActivation?.isActive)
      input.showPicker?.();
  }
}
