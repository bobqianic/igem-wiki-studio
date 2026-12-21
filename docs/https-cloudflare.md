# Set up HTTPS and Cloudflare Zero Trust Access

[Watch the video](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4) · [Download MP4](https://github.com/bobqianic/igem-wiki-studio/raw/refs/heads/main/docs/https-cloudflare.mp4) · [English captions](https://raw.githubusercontent.com/bobqianic/igem-wiki-studio/main/docs/https-cloudflare.vtt)

This guide follows the video’s synthetic narration. The Cloudflare controls are vector illustrations based on the dashboard. The terminal replays the installer’s prompts with test data and shows examples of successful checks. Replace the sample domain (`wikilab.test`), IP address, email addresses and Access values with your own.

## [0:00](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=0) Secure your Studio

Let’s set up iGEM Wiki Studio on your server. HTTPS protects your connection. Cloudflare Access handles sign-in.

## [0:10](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=10.4) Before you start

You’ll need a domain on Cloudflare and a Linux server with a public IP address. Check for Git, sudo and systemd. Open TCP port 443. Keep the Node port private.

The example uses an IPv4 server running Ubuntu 22.04+, Debian 12+ or CentOS Stream 9 or 10. See [server requirements](../SELF-HOST.md#before-you-install).

## [0:24](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=24.4) Create two DNS records

Open DNS records for your domain in Cloudflare. Click Add record. Choose type A. Name it studio. Enter your server’s public IP address. Leave the proxy on and save. For media, use the same record type and address. Turn off the proxy for DNS only, then save. This makes your server’s IP public. Studio checks signed transfers and authenticated MCP requests here.

| [DNS record](https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/) | Example IPv4 address | Proxy status |
| --- | --- | --- |
| `studio.wikilab.test` | `192.0.2.10` | Proxied |
| `media.wikilab.test` | `192.0.2.10` | DNS only |

The DNS-only record makes the server’s public IP visible. Studio checks permissions on direct transfers and MCP requests.

## [0:56](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=56.28) Protect the editor

From your account, open Zero Trust, then Access controls and Applications. Create a new application. Choose Self-hosted and private, then Continue. Under Destinations, look for Public hostnames. If the row is missing, add one. Enter studio, choose your domain and leave the path blank. Keep media outside this application.

[Cloudflare’s self-hosted application guide](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/) covers the public hostname and sign-in settings.

## [1:22](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=81.76) Allow your team

Under Access policies, choose Create new policy. Under Include, choose Emails from the list. Add each teammate’s sign-in address. “Emails ending in” allows the whole domain. For just your team, stick with Emails. Name your policy and set the action to Allow. Save it and check that it’s attached to the app. Check your sign-in providers under Authentication. In Details, name the app and click Create.

For an invitation-only team, choose **Emails** under **Include**. Each [Include rule](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/) offers another way to qualify. Review the other attached policies too.

## [1:54](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=113.56) Copy two Access values

Open your saved app and go to Additional settings. Select AUD tag and copy the full audience tag. Next, open Settings in Zero Trust. Copy your entire team domain, including the cloudflareaccess.com ending. You’ll enter the domain first, then the 64-character tag.

| Installer prompt | Where to look |
| --- | --- |
| Zero Trust team domain | Zero Trust → Settings, for example `team-name.cloudflareaccess.com` |
| Access application AUD tag | Applications → your Studio application → Additional settings → [Application Audience (AUD) Tag](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/#get-your-aud-tag) |

## [2:16](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=136.44) Create a DNS token

Certbot needs a DNS token to issue and renew your certificate. In user settings, open API credentials, then tokens. Choose Create token. Allow DNS edits for your zone only. Review and create it. Save it in a password manager. You’ll only see it once.

### Choose the DNS policy

**1. Open the form.** Go to [User settings → API credentials → API tokens](https://dash.cloudflare.com/profile/api-tokens) and select **Create token**. Give it a name such as `Studio certificate renewal`. Under **Policies**, choose **Edit zone DNS**.

![Cloudflare’s token form with Edit zone DNS directly below Start from scratch](cloudflare-dns-policy.svg)

**2. Find the zone control.** On the **Zone policy** card, check for **DNS Write**. Click the pencil next to the red trash icon.

![The pencil on the right of the Zone policy card opens the resource rule](cloudflare-dns-pencil.svg)

**3. Limit the scope.** Choose **Include → Specific zone**. In **Select…**, pick the parent domain containing the two DNS records. In this example, both `studio.wikilab.test` and `media.wikilab.test` belong to `wikilab.test`. Use the real zone in your account.

![The Edit Zone policy row with Include, Specific zone and the example parent domain wikilab.test](cloudflare-dns-zone.svg)

**4. Review and copy.** Select **Continue to summary**. Check that only the intended zone has DNS write access, then choose **Create token**. [Cloudflare shows the secret once](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/). Save it securely and paste it into the installer’s hidden prompt. [Certbot uses the token for renewals](https://certbot-dns-cloudflare.readthedocs.io/en/stable/), so replace it on the server before it expires. Keep it out of Git, chat and shell history.

## [2:38](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=158.2) Run the installer

On your server, run these commands from the README. Clone the repository, open its folder and run the installer with sudo.

```bash
git clone https://github.com/bobqianic/igem-wiki-studio.git
cd igem-wiki-studio
sudo bash install.sh
```

## [2:49](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=169.36) Fill in the prompts

Enter your contact email, then the studio and media hostnames. Use your own domain and leave off the workspace path. Paste the team domain, followed by the full audience tag. Paste the DNS token and press Enter. It stays hidden as you type.

### First-run example

The following session ran the prompt section of `install.sh` in isolation with test values. It stopped before installing packages. Use your own email, domain and Cloudflare values. Enter one answer per prompt and press **Enter** after each. Omit `https://`, ports and paths from the hostnames.

```console
$ sudo bash install.sh
Certificate contact email: admin@wikilab.test
Studio hostname (proxied): studio.wikilab.test
Media hostname (DNS only): media.wikilab.test
Zero Trust team domain (name.cloudflareaccess.com): team-name.cloudflareaccess.com
Access application AUD tag: 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
Cloudflare DNS API token (hidden):
Installing dependencies via apt...
```

The blank space after **(hidden)** is intentional. Paste your DNS token once and press **Enter**, even though no dots or letters appear. Ubuntu and Debian use `apt`. CentOS uses `dnf`. If you run the installer again, it can skip prompts for settings that already exist.

On a successful installation, after the package, build and certificate logs, expect these final lines with your own Studio hostname.

```text
Studio is ready at https://studio.wikilab.test/workspace
Verify the Access login in a private window. Allow inbound TCP 443 in your firewall.
```

If you see `Service check failed` instead, check `sudo journalctl -u prion -n 50` and `sudo nginx -t` on the server. Follow the [verification steps](../SELF-HOST.md#verify-the-installation) before inviting your team.

## [3:10](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=189.56) Set up HTTPS

The installer checks that you own the domain. It sets up Nginx and schedules certificate renewal. Before you change these settings, check which other sites share your zone. In SSL/TLS, open Overview, then Configure. Choose Full Strict to verify your server’s certificate, then save. Under Edge Certificates, turn on Always Use HTTPS. Open the editor over HTTP. It should switch to HTTPS.

Review the scope of [Full (strict)](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/) and [Always Use HTTPS](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/always-use-https/) before applying either setting to a shared zone.

## [3:43](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=222.56) Keep editor data fresh

Under Caching, open Cache Rules. Create a rule and name it. Choose a custom filter expression. Set the field to Hostname and choose equals. Enter just the editor hostname. Choose Bypass cache, check the hostname and deploy the rule. This keeps the editor up to date. Leave Cloudflare Access on.

For the [cache rule](https://developers.cloudflare.com/cache/how-to/cache-rules/create-dashboard/), select **Hostname → equals → studio.wikilab.test**, substituting your editor hostname. Select **Bypass cache** under **Cache eligibility**.

## [4:07](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=247.36) Check the server

Back in the terminal, test your Nginx configuration. Look for two active services, prion and Nginx. Finally, run the renewal test and check that it succeeds.

### Expected server results

Run each command on your server and compare the output below. These examples use the default Nginx configuration path and the certificate name `prion` from the [Studio installer](../ops/setup-https.sh). Paths and wording can vary by system.

**1. Test the Nginx configuration**

```bash
sudo nginx -t
```

```text
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
```

Look for both lines. The [Nginx configuration test](https://nginx.org/en/docs/switches.html) checks syntax and tries to open the files referenced in your configuration.

**2. Check both services**

```bash
sudo systemctl is-active prion nginx
```

```text
active
active
```

The first line is Studio (`prion`). The second is Nginx. Check **both** lines because [systemctl is-active](https://man7.org/linux/man-pages/man1/systemctl.1.html) can return success when only one of the services is running. If either line differs, run `sudo systemctl status prion nginx` to investigate.

**3. Simulate a certificate renewal**

```bash
sudo certbot renew --dry-run
```

After the progress messages, look for a result like this.

```text
Congratulations, all simulated renewals succeeded:
  /etc/letsencrypt/live/prion/fullchain.pem (success)
```

Check for `(success)` beside the **prion** certificate. If Certbot reports that it skipped all renewals, verify that `sudo certbot certificates` lists `prion` and both hostnames. See [Certbot’s renewal guide](https://eff-certbot.readthedocs.io/en/stable/using.html#renewing-certificates) for details.

## [4:22](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@ed5f9c4df38d064959f1910c613b86bd71ba0394/docs/https-cloudflare.mp4#t=262.28) Test the sign-in

Open a private window. Visit your secure studio address and add slash workspace. Sign in with a team account. You should see the workspace. In a fresh private session, check that an unlisted account is blocked. Back in Studio, upload a test file. You’ll find more checks in the self-hosting guide.

For the example, the editor opens at `https://studio.wikilab.test/workspace`. If sign-in fails or uploads stall, follow the [verification and troubleshooting steps](../SELF-HOST.md#verify-the-installation).
