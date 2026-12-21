import path from 'node:path';
import { copyFile, mkdir, realpath, stat, writeFile } from 'node:fs/promises';
import { root } from './build-options.mjs';
import { buildPortable } from './build-portable.mjs';
import { portableSite, validatePortableBase } from './portable-site.mjs';

export async function exportPortable({ snapshot, output, base, mediaDir }) {
  validatePortableBase(base);
  const compiler = await buildPortable(
    path.join(root, 'work', 'portable-compiler'),
  );
  const files = await portableSite({
    values: snapshot.values,
    installedFonts:()=>snapshot.library||[],
    base,
    compiler,
    async localFile(source) {
      const uploaded = source.startsWith('/api/media/');
      if (uploaded && Object.hasOwn(snapshot.media || {}, source)) {
        const data = Buffer.from(snapshot.media[source], 'base64');
        return { data, size: data.length };
      }
      if (uploaded && !mediaDir) return;
      const dir = await realpath(
        uploaded ? mediaDir : path.join(root, 'public'),
      );
      const file = await realpath(
        path.join(dir, source.slice(uploaded ? 11 : 1)),
      );
      const subpath = path.relative(dir, file);
      if (subpath.startsWith('..') || path.isAbsolute(subpath))
        throw Error('Invalid media path.');
      const info = await stat(file);
      if (!info.isFile()) throw Error('Missing website media.');
      return { file, size: info.size };
    },
  });
  for (const entry of files) {
    const dest = path.join(output, 'public', entry.name);
    await mkdir(path.dirname(dest), { recursive: true });
    if (entry.file) await copyFile(entry.file, dest);
    else await writeFile(dest, entry.data);
  }
  console.log(
    'Portable website ready at ' +
      path.join(output, 'public') +
      ' for ' +
      base +
      '. Serve this folder over HTTP. External embeds and remote URLs still require their original hosts. Use the separate iGEM workflow for competition publishing.',
  );
}
