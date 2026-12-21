import { useSyncExternalStore } from 'react';
import { apiProjectId, practiceId } from './project-api';
import {
  fontFile,
  googleId,
  libraryDefaults,
  resolveFont,
  type LibraryFont,
} from './studio-fonts';

type Settings = Pick<LibraryFont, 'id' | 'hidden' | 'pinned'> & {
  label: string | null;
  category?: string;
  faces?: { key: string; style: string; weight: string; range?: string }[];
};
let catalogue = libraryDefaults;
const listeners = new Set<() => void>();
let channel: BroadcastChannel | undefined;
let sequence = 0;
let last = '';
export function apply(rows: Settings[], urls?: Record<string,string>) {
  const json = JSON.stringify([rows,urls]);
  if (json === last) return;
  last = json;
  const settings = new Map(rows.map((r) => [r.id, r]));
  const items = libraryDefaults.map((f) => ({
    ...f,
    hidden: settings.get(f.id)?.hidden,
    pinned: settings.get(f.id)?.pinned,
  }));
  const faces: string[] = [];
  for (const row of rows) {
    const file = fontFile(row.id);
    const google = googleId.test(row.id) && row.faces?.length;
    if ((!file && !google) || !row.label) continue;
    const family = resolveFont(row.id)!;
    items.push({
      ...row,
      label: row.label,
      category: google
        ? row.category || 'Google Fonts'
        : file!.split('.')[1].toUpperCase(),
      origin: google ? 'Google Fonts' : 'Uploaded',
      family,
      hidden: row.hidden,
      pinned: row.pinned,
    });
    for (const face of row.faces || [
      { key: file!, style: 'normal', weight: '400', range: undefined },
    ]) {
      if (
        !/^[a-f0-9]{64}\.(ttf|otf|woff2?)$/.test(face.key) ||
        !/^(normal|italic)$/.test(face.style) ||
        !/^\d{1,4}( \d{1,4})?$/.test(face.weight) ||
        (face.range && !/^[uU+a-fA-F0-9?, -]+$/.test(face.range))
      )
        continue;
      if(urls && !/^\/mcp\/media\/[a-f0-9]{64}\.(ttf|otf|woff2?)\?ticket=[a-f0-9-]+$/.test(urls[face.key] || '')) continue;
      faces.push(
        '@font-face{font-family:"' +
          row.id +
          '";src:url("' +
          (urls ? urls[face.key] : '/api/media/'+face.key) +
          '");font-display:swap;font-weight:' +
          face.weight +
          ';font-style:' +
          face.style +
          ';' +
          (face.range ? 'unicode-range:' + face.range + ';' : '') +
          '}',
      );
    }
  }
  let style = document.getElementById('workspace-fonts');
  if (!style) {
    style = document.createElement('style');
    style.id = 'workspace-fonts';
    document.head.appendChild(style);
  }
  if (style.textContent !== faces.join('\n'))
    style.textContent = faces.join('\n');
  catalogue = items.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
  listeners.forEach((notify) => notify());
}
export async function loadFonts() {
  const request = ++sequence;
  const response = await fetch('/api/fonts', { cache: 'no-store' });
  if (!response.ok) throw Error('Unable to load the workspace fonts.');
  const rows = await response.json();
  if (request === sequence && Array.isArray(rows)) apply(rows);
}
export function startFonts() {
  const refresh = () => {
    void loadFonts().catch(() => {});
  };
  refresh();
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel('studio-font-library');
    channel.onmessage = refresh;
  }
  window.addEventListener('studio-refresh-fonts', () => {
    refresh();
    channel?.postMessage('refresh');
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) refresh();
  });
}
export async function updateFonts(
  action: Record<string, unknown>,
  file?: File,
) {
  if (apiProjectId() === practiceId) throw Error('Manage shared fonts from your workspace outside practice.');
  const response = await fetch(
    '/api/fonts' +
      (file ? '?name=' + encodeURIComponent(String(action.label)) : ''),
    {
      method: 'POST',
      headers: {
        'Content-Type': file ? 'application/octet-stream' : 'application/json',
      },
      body: file || JSON.stringify(action),
    },
  );
  const rows = await response.json();
  if (!response.ok || !Array.isArray(rows))
    throw Error(
      (rows as { error?: string })?.error || 'Could not save the font.',
    );
  sequence++;
  apply(rows);
  channel?.postMessage('refresh');
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function useFonts() {
  return useSyncExternalStore(
    subscribe,
    () => catalogue,
    () => libraryDefaults,
  );
}
export function useFontOptions() {
  const fonts = useFonts();
  return fonts
    .filter((f) => !f.hidden)
    .map((f) => ({ value: f.id, label: f.label, fontFamily: f.family }));
}

// A hidden font can still be the current value of an older design.
// Keep its label on the trigger without offering it for new selections.
export function useFontLabel() {
  const fonts = useFonts();
  return (id?: string) =>
    fonts.find((f) => f.id === id)?.label ||
    (id && fontFile(id) ? 'Uploaded font' : undefined);
}
