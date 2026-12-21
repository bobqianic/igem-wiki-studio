// Only editor preferences cross the source sandbox boundary, never site storage.
export const appearanceKey = (account: string) => 'studio:appearance:v1:' + account;
export const studioPreferenceKeys = (account: string) => [
  appearanceKey(account),
  'studio-tutorial-editor',
  'prion-open-pages',
  'react-resizable-panels:prion-studio-panels-v2:layers:canvas:inspector',
];
// Keep a single, short-lived clipboard on this Studio origin. Never expose
// the contents to the source preview preference bridge.
export const canvasClipboardKey = 'studio:canvas-clipboard:v1';
export function clearCanvasClipboard() {
  try {
    localStorage.removeItem(canvasClipboardKey);
  } catch {
    // Sign-out must also work when site storage is disabled.
  }
}

type StudioHost = Window & {
  __studioPreferences?: Pick<Storage, 'getItem' | 'setItem'>;
};
const memory = new Map<string, string>();
export const studioStorage = {
  getItem(key: string): string | null {
    if (typeof window === 'undefined') return null;
    const bridge = (window as StudioHost).__studioPreferences;
    if (bridge) return bridge.getItem(key);
    try {
      return localStorage.getItem(key) ?? memory.get(key) ?? null;
    } catch {
      return memory.get(key) ?? null;
    }
  },
  setItem(key: string, value: string) {
    memory.set(key, value);
    if (typeof window === 'undefined') return;
    const bridge = (window as StudioHost).__studioPreferences;
    if (bridge) {
      bridge.setItem(key, value);
      return;
    }
    try {
      localStorage.setItem(key, value);
    } catch {
      /* Memory survives page switches. */
    }
  },
};
