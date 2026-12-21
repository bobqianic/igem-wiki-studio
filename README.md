# iGEM Wiki Studio

Build a team website on a shared canvas. Start with a blank project or the editable Luca template. Edit together, manage media, connect an AI client over MCP and export your wiki for iGEM GitLab Pages.

## Set up HTTPS and Cloudflare Zero Trust Access

[![Watch the Cloudflare dashboard walkthrough in 4K (4 minutes, 45 seconds)](docs/https-cloudflare.png)](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4)

[**Watch the video**](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4) · [Download MP4](https://github.com/bobqianic/igem-wiki-studio/raw/refs/heads/main/docs/https-cloudflare.mp4) · [Transcript and commands](docs/https-cloudflare.md) · [English captions](https://raw.githubusercontent.com/bobqianic/igem-wiki-studio/main/docs/https-cloudflare.vtt)

Follow the 4K walkthrough from DNS setup to sign-in. The Cloudflare controls are redrawn from the dashboard with sample values. The Bash examples show what to enter during installation and what each successful server check prints.

Jump to [DNS (0:24)](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=24.4), [Zero Trust (0:56)](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=56.28), [team permissions (1:22)](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=81.76), [DNS token (2:16)](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=136.44), [installer prompts (2:49)](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=169.36), [HTTPS (3:10)](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=189.56) or [server checks and results (4:07)](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=247.36).

## Run on Linux

Use a systemd host running Ubuntu 22.04 or newer, Debian 12 or newer, or CentOS Stream 9 or 10 on x86-64 or ARM64. Production requires **HTTPS and Cloudflare Zero Trust Access**. Before running the installer, [configure two DNS records and the Access application](SELF-HOST.md#before-you-install).

```bash
git clone https://github.com/bobqianic/igem-wiki-studio.git
cd igem-wiki-studio
sudo bash install.sh
```

[See the six prompts and sample answers](docs/https-cloudflare.md#first-run-example). The DNS token stays invisible when you paste it. Press **Enter** once.

The installer builds Studio as an unprivileged user and installs a private Node.js 24 runtime, Nginx, automatically renewed TLS certificates and systemd services. Open `https://<your-editor-host>/workspace` and sign in through Access.

For a small server, use the prebuilt Linux artifact from a successful [GitHub Actions build](https://github.com/bobqianic/igem-wiki-studio/actions/workflows/build.yml). See [installation, verification and upgrades](SELF-HOST.md). Keep secrets, backups and user content outside Git.

## Local development

Use Node.js 24 and npm. The development preview uses a local test identity and listens on loopback. Keep it private.

```bash
npm ci
npm ci --prefix upload-helper
npm run build
npm run preview:studio
```

Open [the local workspace](http://127.0.0.1:4174/workspace). Run `npm test` after building. The [development guide](GITHUB-HANDOFF.md) explains browser tests and release packaging.

## Guides

- [First website, pages and publishing](WEBSITE-BUILDER.md)
- [Canvas editing, appearance and animation](VISUAL-EDITOR.md)
- [Templates](TEMPLATE-DESIGNER.md)
- [MCP connections and team annotations](AI-BRIEFS.md)
- [Backups, recovery and collaboration](RELIABILITY.md)
- [iGEM export and upload](STATIC-EXPORT.md)
- [Architecture](ARCHITECTURE.md)

The [repository license](LICENSE) covers Studio. Bundled libraries, fonts, artwork and exported content retain their respective licenses and attribution requirements. See [third-party notices](THIRD-PARTY-TEXT.txt) and the files under `publication/`.

