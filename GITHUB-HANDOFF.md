# Development and release guide

[iGEM Wiki Studio](https://github.com/bobqianic/igem-wiki-studio) contains the editor, template assets, MCP service, upload helper and portable website compiler. See [Self-hosting](SELF-HOST.md) to deploy a server.

## Build and test

Use Node.js 24 with npm. Run these commands in a clean checkout.

```sh
npm ci
npm ci --prefix upload-helper
npm run build
npm test
node upload-helper/node_modules/playwright/cli.js install chromium
node scripts/test-luca-library.mjs
node scripts/test-studio-appearance.mjs
node scripts/test-mcp-parity.mjs
```

Browser tests use Edge on Windows. On a Linux build host install Chromium's system dependencies with the Playwright CLI's `install --with-deps chromium` option. The tests use disposable loopback servers. Keep the local preview on loopback.

Run `bash scripts/test-linux-install.sh` to check installer syntax, distribution support and package selection without installing software. On a Linux development host with Nginx and OpenSSL installed, run `bash scripts/test-production-proxy.sh` as a regular user. This fixture uses temporary certificates and loopback ports. It does not validate a real Cloudflare policy.

## Release boundaries

- `selfhost-dist/` is the server distribution. It includes the installer, UI, backend, upload helper and native image libraries. The build workflow packages it as a Linux tarball for authorized administrators.
- Live projects, media, credentials, backups and version history remain in private storage. Keep all of them outside Git. Never commit an MCP link, Cloudflare token or environment file with real values.
- GitHub Actions builds and tests the editor. It does not deploy a public server or publish your team wiki.
- Use [the website export guide](STATIC-EXPORT.md) to send the finished website to the team's iGEM GitLab repository.

