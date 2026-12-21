# Self-host iGEM Wiki Studio

The installer supports Ubuntu 22.04+, Debian 12+ and CentOS Stream 9 or 10 with systemd, on x86-64 or ARM64. Use a dedicated server or review the Nginx configuration for conflicts first. Keep administrative access open while checking the installation.

[Watch the HTTPS and Cloudflare Access setup video (4:45)](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4) or follow the [timestamped transcript with commands](docs/https-cloudflare.md).

## Before you install

1. In Cloudflare DNS, point two hostnames at the server. Use a **proxied** record for the editor (for example `studio.yourdomain.org`) and a **DNS only** record for direct transfers (for example `media.yourdomain.org`). Only set AAAA records if the origin is reachable over IPv6.
2. In Cloudflare Zero Trust, [add a self-hosted Access application](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/). Cover the entire editor hostname, including previews, static assets and APIs. Allow only the intended individual accounts through your identity provider. Avoid Bypass and Everyone policies. Record your team domain (`your-team-name.cloudflareaccess.com`) and the application's 64-character AUD tag. Studio verifies the [signed Access JWT](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) at the origin. An email header alone cannot sign someone in.
3. Check which other sites share the zone before changing SSL/TLS or redirect settings. Keep Access enabled during installation. Certbot uses DNS validation, so it can issue the certificate before anyone signs in.
4. Choose **Edit zone DNS** in [Cloudflare API tokens](https://dash.cloudflare.com/profile/api-tokens). Use the pencil on **Zone policy** to restrict **DNS Write** to the zone or zones for these hostnames. [See the illustrated controls](docs/https-cloudflare.md#choose-the-dns-policy). Use a [scoped token for Certbot](https://certbot-dns-cloudflare.readthedocs.io/en/stable/). Keep the token on the server for renewal. Never put it in Git, chat, command arguments or a public web directory.
5. Allow inbound TCP 443 at the provider and host firewall. Optionally allow 80 for redirects. Keep SSH reachable for administration and keep the Node port private. Studio needs outbound HTTPS for dependencies, certificates and Access signing keys. The installer leaves the firewall unchanged.

The installer configures the origin. It does not change Cloudflare DNS, identity policies or zone settings. No Tunnel is required. Nginx restricts editor connections to Cloudflare's networks. Studio checks the issuer, audience, signature, expiry and individual identity before serving editor requests. The Node service listens on loopback and requires the HTTPS proxy header.

**Direct media and MCP.** The DNS-only hostname exposes the server IP. It has no Studio account pages. It accepts signed file permissions, authenticated MCP requests, time-limited AI preview URLs and the public rendering assets they need. An Access login on this second hostname would break direct uploads and external MCP clients. Treat issued MCP links as credentials and revoke them when finished. Uploaded files travel directly to the server. Keep the signed URL query strings out of logs. Published sites on separately configured public hostnames have their own audience.

## Install from the repository

```bash
git clone https://github.com/bobqianic/igem-wiki-studio.git
cd igem-wiki-studio
sudo bash install.sh
```

Run the installer from a trusted checkout. It prompts for the certificate email, editor hostname, media hostname, Zero Trust team domain, application AUD and DNS token. Paste bare lowercase DNS names without ports or paths. The token prompt hides input. The installer preserves existing configuration on reruns. [See a first-run terminal example](docs/https-cloudflare.md#first-run-example).

Ubuntu and Debian use apt. CentOS Stream uses dnf, enables CRB and installs [EPEL's Certbot Cloudflare plugin](https://packages.fedoraproject.org/pkgs/certbot/python3-certbot-dns-cloudflare/). On SELinux hosts it enables the persistent `httpd_can_network_connect` boolean to allow web server processes to connect to upstreams. SELinux stays enabled. The Node 24 archive is checked against the official SHA-256 list. Source builds use the separate `prion-build` user. The runtime runs as `prion`.

## Install a prebuilt release

For machines with little memory, download the **server-build** artifact of a trusted successful build from [GitHub Actions](https://github.com/bobqianic/igem-wiki-studio/actions/workflows/build.yml). Unzip the artifact, then run the following in a new directory with the tarball. The prebuilt package skips npm and the source build.

```bash
mkdir studio-release
tar -xzf igem-wiki-studio-linux.tar.gz -C studio-release
cd studio-release
sudo bash install.sh
```

For unattended installs, first place a completed [environment file](ops/prion.env.example) at `/etc/prion.env` and a single line `dns_cloudflare_api_token = YOUR_ZONE_TOKEN` in `/etc/letsencrypt/cloudflare.ini`. Make both root-owned with mode 600. Use `sudo bash install.sh admin@yourdomain.org`. Do not use sample values. For a read-only platform check, run `bash install.sh --plan centos 9` or substitute `debian 12` or `ubuntu 24.04`.

## Verify the installation

[Compare your terminal with the example results](docs/https-cloudflare.md#expected-server-results) for Nginx, the two services and the certificate renewal test.

Once the server has a valid certificate, select [Full (strict)](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/) under **SSL/TLS → Overview → Configure**. Under **Edge Certificates**, enable [Always Use HTTPS](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/always-use-https/) and check that opening the editor over HTTP redirects to HTTPS without looping.

Under **Caching → Cache Rules**, create a rule with a custom filter matching **Hostname → equals → your editor hostname**. Select **Bypass cache** under **Cache eligibility** and deploy. The Access policy still controls who can sign in.

```bash
sudo nginx -t
sudo systemctl status prion nginx
sudo systemctl list-timers 'certbot*' 'prion-cloudflare-ips*'
sudo certbot renew --dry-run
sudo journalctl -u prion -n 40 --no-pager
```

Open `https://<editor-host>/workspace` in a private window. Confirm an unsigned visitor must sign in, an allowed team member can edit, and an excluded account cannot enter. A direct request to the origin should be denied. The media hostname should return 404 for `/workspace` and reject an MCP request without a key. Check a media upload, playback and export. If the editor gets a 403, check the proxied record and the Nginx Cloudflare network allowlist. A 401 after login usually indicates a team domain or AUD mismatch.

The installer tests both TLS hostnames from loopback. This checks the origin certificate and proxy rules. It cannot confirm your public DNS, identity-provider policy or team membership. Check those through the public hostname. The Certbot timer renews the certificate and reloads Nginx, and `prion-cloudflare-ips.timer` refreshes the Cloudflare allowlist weekly.

## Back up and upgrade

Stop `prion` for a consistent backup of `/var/lib/prion`, `/etc/prion.env` and `/etc/letsencrypt`. Keep these backups private, including signing keys, media and version history. Restart the service after the backup. Run `git pull --ff-only` in the trusted source checkout or unpack the new release into a separate directory, then rerun `sudo bash install.sh`. Existing settings and user data stay in place. The installer saves the previous application under `/opt/prion-backup.*/prion` on upgrades. Retain the backup until the new version is verified. Review old code backups periodically to manage disk usage.

For a legacy migration into an empty database, follow the documented import format and run `sudo -u prion env DATA_DIR=/var/lib/prion /opt/prion/node /opt/prion/server/import-snapshot.mjs /path/to/private-snapshot.json` with the service stopped. No private project snapshot is distributed here.

## External AI clients

Studio accepts AI editing through the [MCP connection](AI-BRIEFS.md#connect-through-mcp). The release has no built-in model provider, chat service or worker. Legacy provider settings have no effect. When upgrading, retire any separately installed, dedicated Studio worker and its credentials once you have verified they are unused. Existing chat records are left in the database and are no longer served by Studio.

## Back up AI proposals

Keep the entire Studio data directory on persistent storage. Back up the main database, `website-proposals/` including each private SQLite database and both upload directories, `media/`, and `mcp-link.key` together. Stop the service during a file-based backup or use a consistent filesystem snapshot. Restore the same files together before starting Studio. Keep these files private and outside the public web root. Deleting a proposal folder loses that draft's content and uploads.

The service adds the proposal tables automatically. Closing the server releases file handles. On reopening it reads the proposals on demand. No migration can recover temporary proposals lost by an older server. Approve or finish any pending work in the old release before upgrading. Drafts have no inactivity timeout, so check disk usage and discard unneeded proposals in Studio.

## Shared font library

All projects and templates on this server share one font library. To browse and add Google Fonts, allow the Studio server to make outbound HTTPS requests to the following hosts.

- The catalog comes from `fonts.google.com` and is cached for one day.
- Previews and downloads use `fonts.googleapis.com` and `fonts.gstatic.com`.
- Variable font files and license notices come from the Google Fonts repository on `raw.githubusercontent.com`.

No Google API key is needed. Installed families and their licenses remain available if these hosts go offline. Back up the SQLite database and media directory together.

## Direct iGEM publishing

**Publish wiki** uses the integrated upload helper on the computer running the Studio server. The loopback desktop preview enables it for local users with project publishing rights. For a self-hosted installation, set `IGEM_PUBLISHER_EMAIL` to one trusted operator's authenticated email address and restart Studio. The operator also needs publish rights in the project. Run the server in that operator's interactive desktop session with Edge, Chrome or Playwright Chromium available. Sign in on the official sites in the isolated browser windows that Studio opens. Avoid shared or unattended desktops. The default Linux service has no interactive desktop, so leave the variable unset there and use **Projects → ⋯ → Download website files**.

Deploy the whole release including the private `upload-helper/` directory alongside `server/` and `client/`. Only `client/` is public. Studio stages checked files under the private data directory and removes them when the job ends. SQLite stores the last job per project and account with destination, progress and uploaded file references. Browser sessions stay on the publishing host and close after 15 idle minutes. Restarting requires a fresh sign-in. Only the editor starts direct iGEM publishing. The existing Studio hosting and MCP export tools are separate.
