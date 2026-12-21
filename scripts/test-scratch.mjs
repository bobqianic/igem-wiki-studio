import { lstatSync, realpathSync, rmSync } from 'node:fs';
import { mkdir, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Only directories created by this process are eligible. Keep failures for
// debugging and support explicit retention for screenshots and export checks.
const root = fileURLToPath(new URL('../work/', import.meta.url));
const disposable = new Map();
export async function temporaryWorkspace(label) {
  if (!/^[a-z0-9-]+$/.test(label)) throw Error('Invalid test label');
  await mkdir(root, { recursive: true });
  const base = realpathSync(root);
  const dir = await mkdtemp(path.join(base, label + '-'));
  if (process.env.STUDIO_KEEP_TEST_FILES !== '1') {
    disposable.set(dir, lstatSync(dir, { bigint: true }));
  }
  return dir;
}

process.once('exit', (code) => {
  if (code !== 0) return;
  for (const [dir, created] of disposable) {
    try {
      const current = lstatSync(dir, { bigint: true });
      if (
        !current.isDirectory() ||
        current.isSymbolicLink() ||
        current.ino !== created.ino ||
        current.dev !== created.dev ||
        path.dirname(realpathSync(dir)) !== realpathSync(root)
      )
        continue;
      rmSync(dir, { recursive: true, force: true, maxRetries: 2 });
    } catch (e) {
      if (e.code !== 'ENOENT')
        console.warn('Test artifacts retained:', dir, e.code);
    }
  }
});
