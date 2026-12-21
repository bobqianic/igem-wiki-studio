import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createAppServer } from './app.mjs';
import { deployment } from '../ops/production-config.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const { port } = deployment(process.env);
const server = await createAppServer({
  dataDir: path.resolve(process.env.DATA_DIR || path.join(here, '../data')),
  clientDir: path.join(here, '../client'),
  environment: process.env,
});
server.listen(port, '127.0.0.1', () =>
  console.log(
    'Studio listening on loopback port ' +
      port +
      ' behind HTTPS and Cloudflare Access.',
  ),
);
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => server.close(() => process.exit(0)));
