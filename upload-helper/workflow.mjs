// The desktop helper and Studio share the same mapping, font and upload rules.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { jsonFile, putJSON, uploadFolder } from './files.mjs';
export async function syncPublication(job) {
  const source = path.join(job.dir, 'source'),
    config = await jsonFile(path.join(source, 'publication/config.json'));
  const map = await jsonFile(path.join(source, 'publication/media-map.json'));
  for (const row of job.rows || []) if (row.url) map[row.source] = row.url;
  await putJSON(path.join(source, 'publication/media-map.json'), map);
  let css = [
    ...new Set(
      (job.rows || [])
        .filter((row) => row.fontLicense && row.url)
        .map((row) => row.fontLicense),
    ),
  ]
    .map((license) => '/* ' + license.replaceAll('*/', '* /') + ' */')
    .join('\n');
  for (const row of job.rows || [])
    if (row.fontFamily && row.url)
      css += `@font-face{font-family:${JSON.stringify(row.fontFamily)};font-style:${row.fontStyle === 'italic' ? 'italic' : 'normal'};font-weight:${row.fontWeight};font-display:swap;src:url(${JSON.stringify(row.url)});}\n`;
  if (job.systemFonts)
    css +=
      '/* Team chose local system fonts. */\n:root{--font-sans:Arial,sans-serif;--font-serif:Georgia,serif}body{font-family:Arial,sans-serif}\n';
  if (css) await writeFile(path.join(source, 'publication/fonts.css'), css);
  config.fontCss = css ? 'publication/fonts.css' : '';
  config.attributionUrl = job.attributionUrl || config.attributionUrl;
  await putJSON(path.join(source, 'publication/config.json'), config);
}

export async function uploadAssets({
  job,
  sites,
  log,
  saveUpload,
  sync,
  guard = () => {},
}) {
  const assets = job.rows.filter(
    (row) => row.bundle === 'assets' && !row.url && row.localFile,
  );
  const folders = new Map();
  for (const row of assets) {
    const folder = uploadFolder(row);
    if (!folders.has(folder)) folders.set(folder, []);
    folders.get(folder).push(row);
  }
  for (const [folder, rows] of folders) {
    guard();
    await sites.assetFolder(job.teamId, folder);
    for (let index = 0; index < rows.length; index += 5) {
      const batch = rows.slice(index, index + 5);
      log(
        `Uploading ${folder || 'existing root folder'} · batch ${Math.floor(index / 5) + 1}: ${batch.length} files.`,
      );
      guard();
      try {
        await sites.assetBatch(batch, job.dir, job.teamId, saveUpload);
      } finally {
        await sync();
      }
    }
  }
}
