export type StudioFont = { label: string; value: string; category: string };
/** Device fonts with explicit fallbacks: exports need no third-party font host. */
export const studioFonts: StudioFont[] = [
  {
    label: 'System UI',
    value: 'system-ui, sans-serif',
    category: 'Sans serif',
  },
  ...[
    'Arial',
    'Arial Black',
    'Aptos',
    'Calibri',
    'Candara',
    'Century Gothic',
    'Corbel',
    'Helvetica',
    'Segoe UI',
    'Tahoma',
    'Trebuchet MS',
    'Verdana',
  ].map((name) => ({
    label: name,
    value: `"${name}", Arial, sans-serif`,
    category: 'Sans serif',
  })),
  ...[
    'Baskerville',
    'Book Antiqua',
    'Cambria',
    'Constantia',
    'Garamond',
    'Georgia',
    'Palatino',
    'Times New Roman',
  ].map((name) => ({
    label: name,
    value: `"${name}", Georgia, serif`,
    category: 'Serif',
  })),
  ...['Consolas', 'Courier New', 'Lucida Console', 'Menlo', 'Monaco'].map(
    (name) => ({
      label: name,
      value: `"${name}", monospace`,
      category: 'Monospace',
    }),
  ),
  {
    label: 'Impact',
    value: 'Impact, "Arial Black", sans-serif',
    category: 'Display',
  },
  {
    label: 'Comic Sans MS',
    value: '"Comic Sans MS", cursive',
    category: 'Handwriting',
  },
  { label: 'Monospace', value: 'monospace', category: 'Monospace' },
];
export function selectedFont(family: string) {
  const first = family.split(',')[0].trim().replace(/["']/g, '').toLowerCase();
  return studioFonts.find(
    (font) =>
      font.value.split(',')[0].replace(/["']/g, '').toLowerCase() === first,
  );
}
export function filterFonts(query: string) {
  const words = query.toLowerCase().trim().split(/\s+/);
  return studioFonts.filter((font) =>
    words.every((word) =>
      `${font.label} ${font.category}`.toLowerCase().includes(word),
    ),
  );
}

export type LibraryFont = {
  id: string;
  label: string;
  family: string;
  category: string;
  origin: 'Bundled' | 'Device' | 'Uploaded' | 'Google Fonts';
  pinned?: boolean;
  hidden?: boolean;
};

// Stable keys preserve existing designs. An uploaded face is addressed by
// its content rather than the editable name in the workspace catalogue.
export const googleId = /^gf-[a-f0-9]{64}$/;
export const uploadedId = /^studio-([a-f0-9]{64})-(woff2?|ttf|otf)$/;
export function fontFile(id: string) {
  const match = uploadedId.exec(id);
  if (match) return match[1] + '.' + match[2];
}
const defaults: LibraryFont[] = [
  {
    id: 'system',
    label: 'System',
    family: 'system-ui, sans-serif',
    category: 'Sans serif',
    origin: 'Device',
  },
  {
    id: 'serif',
    label: 'Georgia',
    family: 'Georgia, serif',
    category: 'Serif',
    origin: 'Device',
  },
  {
    id: 'sans',
    label: 'Arial',
    family: 'Arial, sans-serif',
    category: 'Sans serif',
    origin: 'Device',
  },
  {
    id: 'mono',
    label: 'Monospace',
    family: 'monospace',
    category: 'Monospace',
    origin: 'Device',
  },
  {
    id: 'book',
    label: 'Palatino',
    family: '"Palatino Linotype", Palatino, serif',
    category: 'Serif',
    origin: 'Device',
  },
];
export const libraryDefaults: LibraryFont[] = [
  ...defaults,
  {
    id: 'DM Sans',
    label: 'DM Sans',
    family: '"DM Sans", sans-serif',
    category: 'Sans serif',
    origin: 'Bundled',
  },
  {
    id: 'Caveat',
    label: 'Caveat',
    family: '"Caveat", cursive',
    category: 'Handwriting',
    origin: 'Bundled',
  },
  {
    id: 'Libre Caslon Display',
    label: 'Libre Caslon Display',
    family: '"Libre Caslon Display", serif',
    category: 'Serif',
    origin: 'Bundled',
  },
  ...studioFonts
    .filter(
      (f) =>
        !defaults.some((d) => d.label === f.label) && f.label !== 'System UI',
    )
    .map((f) => ({
      id: f.label,
      label: f.label,
      family: f.value,
      category: f.category,
      origin: 'Device' as const,
    })),
];
export const designFonts: Record<string, string> = Object.fromEntries(
  libraryDefaults.map((f) => [f.id, f.family]),
);
export function resolveFont(id?: string) {
  if (!id) return;
  if (Object.hasOwn(designFonts, id)) return designFonts[id];
  if (uploadedId.test(id) || googleId.test(id))
    return '"' + id + '", sans-serif';
}
export function fontKey(family: string) {
  const first = (s: string) =>
    s.split(',')[0].trim().replace(/["']/g, '').toLowerCase();
  const name = first(family);
  return uploadedId.test(name) || googleId.test(name)
    ? name
    : libraryDefaults.find((f) => first(f.family) === name)?.id;
}
