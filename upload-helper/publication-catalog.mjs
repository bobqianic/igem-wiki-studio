// This module ships inside the standalone helper. Only entries in this catalog
// may be upgraded. Project-specific renderer files stay with the source export.
export const compilerFiles = Object.freeze([
  'build-igem.mjs',
  'competition.mjs',
  'source-parts.mjs',
  'publication-runtime.mjs',
  'publication-cache.mjs',
  'publication-pages.mjs',
  'artifact-size.mjs',
  'share-publication-assets.mjs',
  'static-runtime.ts',
  'export-static.mjs',
  'export-media.mjs',
  'export-recordings.mjs',
  'google-fonts.mjs',
  'pdf-parts.mjs',
  'image-export.mjs',
]);
const clientFiles = [
  'section-links.ts',
  'export-cache-worker.js',
  'export-cache-client.js',
  'site-search.ts',
  'site-search.css',
  'site-search-index.ts',
];
export const sourceScripts = Object.freeze(
  [
    ...compilerFiles,
    'igem-resources.mjs',
    'build-options.mjs',
    'static-renderer.tsx',
    'preview-static.mjs',
  ].map((name) => 'scripts/' + name),
);

export const upgrades = Object.freeze([
  ...compilerFiles.map((name) => ({
    file: 'compiler/' + name,
    target: 'scripts/' + name,
  })),
  ...clientFiles.map((name) => ({
    file: 'search/' + name,
    target: 'app/' + name,
  })),
]);
