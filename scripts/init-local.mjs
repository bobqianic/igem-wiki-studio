// Initialize only the development emulator. Hosted bindings and production
// SQLite have their own migrations and are never opened by this command.
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
if (!existsSync(new URL('../.openai/hosting.json', import.meta.url))) {
  const schema = readFileSync(
    new URL('../drizzle/0000_high_masque.sql', import.meta.url),
    'utf8',
  )
    .replaceAll('--> statement-breakpoint', '')
    .replaceAll('CREATE TABLE ', 'CREATE TABLE IF NOT EXISTS ');
  const run = spawnSync(
    process.execPath,
    [
      'node_modules/wrangler/bin/wrangler.js',
      'd1',
      'execute',
      'DB',
      '--local',
      '--config',
      'wrangler.local.json',
      '--command',
      schema,
    ],
    {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...process.env,
        WRANGLER_SEND_METRICS: 'false',
        WRANGLER_LOG_PATH: '.wrangler/logs',
      },
    },
  );
  if (run.error) throw run.error;
  process.exitCode = run.status ?? 1;
}
