# Set up HTTPS and Cloudflare Zero Trust Access

[Watch the video](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@c9360f480c4afd95cd333469e8371a353780ee5a/docs/https-cloudflare.mp4) · [Download MP4](https://github.com/bobqianic/igem-wiki-studio/raw/refs/heads/main/docs/https-cloudflare.mp4) · [English captions](https://raw.githubusercontent.com/bobqianic/igem-wiki-studio/main/docs/https-cloudflare.vtt)

This transcript follows the synthetic narration and includes the commands and settings shown on screen. The Cloudflare screens are illustrations. Replace the example IP address, domain and account details with your own.

## [0:00](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@c9360f480c4afd95cd333469e8371a353780ee5a/docs/https-cloudflare.mp4#t=0) Secure your Studio

Let’s set up iGEM Wiki Studio on your own server. HTTPS protects the connection. Cloudflare Access decides who gets in.

## [0:10](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@c9360f480c4afd95cd333469e8371a353780ee5a/docs/https-cloudflare.mp4#t=10.4) Before you start

Start with a domain managed by Cloudflare, and a Linux server with a public IP address. You’ll need Git, sudo and systemd. Allow incoming TCP port 443. Keep the Node port private.

The example uses an IPv4 server running Ubuntu 22.04+, Debian 12+ or CentOS Stream 9 or 10. See [server requirements](../SELF-HOST.md#before-you-install).

## [0:24](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@c9360f480c4afd95cd333469e8371a353780ee5a/docs/https-cloudflare.mp4#t=24.4) Create two DNS records

In Cloudflare, select your domain. Open DNS, then Records. Choose type A. Name the record studio. Enter your server’s public IPv4 address, keep the proxy on, and save. Add a second record of the same type, named media, with the same address. Choose DNS only and save. This host handles signed transfers and authenticated MCP requests.

| [DNS record](https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/) | Example IPv4 address | Proxy status |
| --- | --- | --- |
| `studio.example.org` | `192.0.2.10` | Proxied |
| `media.example.org` | `192.0.2.10` | DNS only |

The DNS-only record makes the server’s public IP visible. Studio checks permissions on direct transfers and MCP requests.

## [0:50](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@c9360f480c4afd95cd333469e8371a353780ee5a/docs/https-cloudflare.mp4#t=49.76) Protect the editor

In Zero Trust, open Access controls, then Applications. Create a new application. Choose Self-hosted and private, then Add public hostname. Select your domain and the studio subdomain. Leave the path empty to protect the whole editor. Keep the media hostname outside this application.

[Cloudflare’s self-hosted application guide](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/) covers the public hostname and sign-in settings.

## [1:10](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@c9360f480c4afd95cd333469e8371a353780ee5a/docs/https-cloudflare.mp4#t=69.52) Allow your team

Under Access policies, create an Allow policy. Choose Include, then Emails, and add each teammate’s exact sign-in address. Skip Everyone and Bypass rules. Attach the policy, choose your identity provider, and save the application.

## [1:26](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@c9360f480c4afd95cd333469e8371a353780ee5a/docs/https-cloudflare.mp4#t=85.56) Copy two Access values

In the saved app’s Additional settings, copy the Application Audience tag, labeled AUD. In Zero Trust settings, copy your team domain, including the cloudflareaccess.com ending. Keep both values handy for the installer.

| Installer prompt | Where to look |
| --- | --- |
| Zero Trust team domain | Zero Trust → Settings, for example `team-name.cloudflareaccess.com` |
| Access application AUD tag | Applications → your Studio application → Additional settings → [Application Audience (AUD) Tag](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/#get-your-aud-tag) |

## [1:41](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@c9360f480c4afd95cd333469e8371a353780ee5a/docs/https-cloudflare.mp4#t=101.4) Create a DNS token

Certbot needs a DNS token to issue and renew your certificate. In user settings, open API credentials, then API tokens. Choose Create token. Give it Zone, DNS, Edit permission for just your zone. Review and create the token. Save the secret in a password manager. Cloudflare shows it only once.

[Create the API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) with **Zone → DNS → Edit**. Restrict it to the specific zone containing both records. [Certbot needs the token](https://certbot-dns-cloudflare.readthedocs.io/en/stable/) for renewals. Keep it out of Git, chat and shell history.

## [2:03](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@c9360f480c4afd95cd333469e8371a353780ee5a/docs/https-cloudflare.mp4#t=123.16) Run the installer

In a terminal on your server, run the three commands from the README. Clone the repository, enter its directory, and run the installer with sudo.

```bash
git clone https://github.com/bobqianic/igem-wiki-studio.git
cd igem-wiki-studio
sudo bash install.sh
```

## [2:14](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@c9360f480c4afd95cd333469e8371a353780ee5a/docs/https-cloudflare.mp4#t=134.32) Fill in the prompts

Enter a certificate contact email, followed by the studio and media hostnames. Use your own domain in both names. Leave off the workspace path. Next, paste the team domain, then the full, 64-character audience tag. Paste the DNS token at the hidden prompt and press Enter. It stays invisible.

Use bare hostnames such as `studio.example.org` and `media.example.org`. The video shortens the AUD tag for display.

## [2:35](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@c9360f480c4afd95cd333469e8371a353780ee5a/docs/https-cloudflare.mp4#t=154.52) Set up HTTPS

The installer verifies domain ownership using DNS, configures Nginx, and schedules certificate renewal. Once the certificate is ready, open SSL and TLS in Cloudflare. Under Overview, choose Configure, select Full strict, and save. Under Edge Certificates, turn on Always Use HTTPS. Check other sites in the zone before changing shared settings.

Review the scope of [Full (strict)](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/) and [Always Use HTTPS](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/always-use-https/) before applying either setting to a shared zone.

## [3:00](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@c9360f480c4afd95cd333469e8371a353780ee5a/docs/https-cloudflare.mp4#t=179.92) Keep editor data fresh

Under Caching, open Cache Rules. Create a rule that matches only the studio hostname. Set cache eligibility to Bypass cache, then deploy. This stops caching. Keep the Access policy in place.

For the [cache rule](https://developers.cloudflare.com/cache/how-to/cache-rules/create-dashboard/), select **Hostname → equals → studio.example.org**, substituting your editor hostname. Select **Bypass cache** under **Cache eligibility**.

## [3:14](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@c9360f480c4afd95cd333469e8371a353780ee5a/docs/https-cloudflare.mp4#t=193.76) Check the server

Back in the terminal, test the Nginx configuration. Both the Studio service, named prion, and Nginx should be active. Run Certbot’s renewal dry run. Check that the simulation succeeds.

```bash
sudo nginx -t
sudo systemctl is-active prion nginx
sudo certbot renew --dry-run
```

## [3:29](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@c9360f480c4afd95cd333469e8371a353780ee5a/docs/https-cloudflare.mp4#t=208.68) Test the sign-in

In a private window, open your studio hostname over HTTPS, followed by slash workspace. Sign in with an allowed account. You should reach the Studio workspace. In a fresh private session, confirm an unlisted account is denied. Then test a media upload. The written guide has the commands and troubleshooting steps.

For the example, the editor opens at `https://studio.example.org/workspace`. If sign-in fails or uploads stall, follow the [verification and troubleshooting steps](../SELF-HOST.md#verify-the-installation).
