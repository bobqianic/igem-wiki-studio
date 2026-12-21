// The Studio hostnames come from the installation, independently of any wiki.
import { parseEnv } from 'node:util';
import { readFileSync } from 'node:fs';
import { deployment } from './production-config.mjs';

const env = parseEnv(readFileSync(process.argv[2] || '/etc/prion.env', 'utf8'));
const { editor, media, port } = deployment(env);
const template = readFileSync(
  new URL('./nginx-prion.conf', import.meta.url),
  'utf8',
);
process.stdout.write(
  process.argv[3] === '--hosts'
    ? editor + ' ' + media + '\n'
    : template
        .replaceAll('__EDITOR_HOST__', editor)
        .replaceAll('__MEDIA_HOST__', media)
        .replaceAll('127.0.0.1:3000', '127.0.0.1:' + port),
);
