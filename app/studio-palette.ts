import { normalizeHex } from './hex-color';

export type Appearance = {
  mode: 'light' | 'dark' | 'system';
  accent: string;
};

export const defaults: Appearance = { mode: 'light', accent: '#075DE1' };

export function readAppearance(value: string | null): Appearance {
  try {
    const settings = JSON.parse(value ?? 'null');
    const mode = settings?.mode;
    return {
      mode: mode === 'dark' || mode === 'system' ? mode : 'light',
      accent:
        typeof settings?.accent === 'string'
          ? (normalizeHex(settings.accent) ?? defaults.accent)
          : defaults.accent,
    };
  } catch {
    return defaults;
  }
}

const channels = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function mix(from: string, to: string, amount: number) {
  const end = channels(to);
  return (
    '#' +
    channels(from)
      .map((channel, i) =>
        Math.round(channel + (end[i] - channel) * amount)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((n) => {
    const x = n / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string) {
  const x = luminance(a) + 0.05,
    y = luminance(b) + 0.05;
  return Math.max(x, y) / Math.min(x, y);
}

// Keep the chosen hue for filled buttons. Links, rings and translucent
// highlights need different shades on the two backgrounds.
function legible(
  color: string,
  against: string,
  toward: string,
  ratio: number,
) {
  for (let i = 0; i < 100; i += 2) {
    const shade = mix(color, toward, i / 100);
    if (contrast(shade, against) >= ratio) return shade;
  }
  return toward;
}

export function palette(accent: string, dark: boolean): Record<string, string> {
  if (!dark && accent === defaults.accent) return {};
  const surface = dark ? '#192231' : '#ffffff';
  const ink = dark ? '#ffffff' : '#000000';
  const soft = mix(surface, accent, dark ? 0.16 : 0.1);
  const text = legible(accent, soft, ink, 4.6);
  const fill = legible(accent, surface, ink, 1.6);
  const onFill = contrast(fill, '#ffffff') >= 4.5 ? '#ffffff' : '#000000';
  const focus = legible(accent, surface, ink, 3.2);
  // The selection outline sits on artwork that can itself be light or dark.
  const selection = legible(
    legible(accent, '#ffffff', '#000000', 3.2),
    '#101826',
    '#ffffff',
    3.2,
  );
  return {
    '--studio-accent': text,
    '--studio-accent-hover': mix(text, ink, 0.2),
    '--studio-accent-soft': soft,
    '--studio-accent-tint': mix(surface, accent, dark ? 0.09 : 0.05),
    '--studio-accent-border': mix(surface, text, dark ? 0.42 : 0.32),
    '--studio-fill': fill,
    '--studio-fill-hover': mix(
      fill,
      onFill === '#ffffff' ? '#000000' : '#ffffff',
      0.15,
    ),
    '--studio-on-fill': onFill,
    '--studio-focus': focus,
    '--studio-selection': selection,
    '--studio-ring': '0 0 0 3px ' + focus + '30',
  };
}
