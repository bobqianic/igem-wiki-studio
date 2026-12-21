# Set up HTTPS and Cloudflare Zero Trust Access

[Watch the video](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@dd97b0259bf1e8eeb6d3ebec20e84cec403357bd/docs/https-cloudflare.mp4) · [Download MP4](https://github.com/bobqianic/igem-wiki-studio/raw/refs/heads/main/docs/https-cloudflare.mp4) · [English captions](https://raw.githubusercontent.com/bobqianic/igem-wiki-studio/main/docs/https-cloudflare.vtt)

This transcript follows the synthetic narration and includes the commands and settings shown on screen. The 4K walkthrough uses close-ups of the Cloudflare dashboard with labels and controls redrawn for clarity. Orange outlines show where to click. Some controls appear in their starting state. The DNS token section uses a checklist to keep credentials private. Replace the example domain, IP address and email addresses with your own.

## [0:00](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@dd97b0259bf1e8eeb6d3ebec20e84cec403357bd/docs/https-cloudflare.mp4#t=0) Secure your Studio

Let’s set up iGEM Wiki Studio on your own server. HTTPS protects the connection. Cloudflare Access decides who gets in.

## [0:10](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@dd97b0259bf1e8eeb6d3ebec20e84cec403357bd/docs/https-cloudflare.mp4#t=10.4) Before you start

Start with a domain managed by Cloudflare, and a Linux server with a public IP address. You’ll need Git, sudo and systemd. Allow incoming TCP port 443. Keep the Node port private.

The example uses an IPv4 server running Ubuntu 22.04+, Debian 12+ or CentOS Stream 9 or 10. See [server requirements](../SELF-HOST.md#before-you-install).

## [0:24](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@dd97b0259bf1e8eeb6d3ebec20e84cec403357bd/docs/https-cloudflare.mp4#t=24.4) Create two DNS records

Select your domain in Cloudflare. Under DNS, open Records, then choose Add record. Choose type A. Name the record studio. Enter your server’s public IPv4 address, keep the proxy on, and save. Add another A record named media, using the same IP address. Switch the proxy off for DNS only, then save. The media hostname exposes your server’s IP. Studio checks signed transfers and authenticated MCP requests here.

| [DNS record](https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/) | Example IPv4 address | Proxy status |
| --- | --- | --- |
| `studio.example.org` | `192.0.2.10` | Proxied |
| `media.example.org` | `192.0.2.10` | DNS only |

The DNS-only record makes the server’s public IP visible. Studio checks permissions on direct transfers and MCP requests.

## [0:56](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@dd97b0259bf1e8eeb6d3ebec20e84cec403357bd/docs/https-cloudflare.mp4#t=56.28) Protect the editor

From the account dashboard, expand Zero Trust, then Access controls. Open Applications. Select Create new application. Choose Self-hosted and private, then Continue. Under Destinations, use the public hostname row. If it’s missing, select Add public hostname. Enter studio, select your domain, and leave Path blank. Keep the media hostname outside this application.

[Cloudflare’s self-hosted application guide](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/) covers the public hostname and sign-in settings.

## [1:22](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@dd97b0259bf1e8eeb6d3ebec20e84cec403357bd/docs/https-cloudflare.mp4#t=81.76) Allow your team

Scroll to Access policies. Select Create new policy. Under Include, open the selector and choose Emails. Enter each teammate’s exact sign-in address. Emails ending in allows a whole domain. For team-only access, use just the individual addresses. Name the policy, keep the action set to Allow, and save the policy. Confirm it’s attached to the application. Under Authentication, check the identity providers. Then scroll to Details, name the app, and select Create.

For an invitation-only team, choose **Emails** under **Include**. Each [Include rule](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/) offers another way to qualify. Review the other attached policies too.

## [1:54](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@dd97b0259bf1e8eeb6d3ebec20e84cec403357bd/docs/https-cloudflare.mp4#t=113.56) Copy two Access values

Open the saved application. In Additional settings, select AUD tag. Copy the entire Application Audience tag. In Zero Trust, open Settings. Find Team domain and copy the full name, including the cloudflareaccess.com ending. The installer asks for the team domain first, then the 64-character audience tag.

| Installer prompt | Where to look |
| --- | --- |
| Zero Trust team domain | Zero Trust → Settings, for example `team-name.cloudflareaccess.com` |
| Access application AUD tag | Applications → your Studio application → Additional settings → [Application Audience (AUD) Tag](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/#get-your-aud-tag) |

## [2:16](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@dd97b0259bf1e8eeb6d3ebec20e84cec403357bd/docs/https-cloudflare.mp4#t=136.44) Create a DNS token

Certbot needs a DNS token to issue and renew your certificate. In user settings, open API credentials, then API tokens. Choose Create token. Give it Zone, DNS, Edit permission for just your zone. Review and create the token. Save the secret in a password manager. Cloudflare shows it only once.

[Create the API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) with **Zone → DNS → Edit**. Restrict it to the specific zone containing both records. [Certbot needs the token](https://certbot-dns-cloudflare.readthedocs.io/en/stable/) for renewals. Keep it out of Git, chat and shell history.

## [2:38](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@dd97b0259bf1e8eeb6d3ebec20e84cec403357bd/docs/https-cloudflare.mp4#t=158.2) Run the installer

In a terminal on your server, run the three commands from the README. Clone the repository, enter its directory, and run the installer with sudo.

```bash
git clone https://github.com/bobqianic/igem-wiki-studio.git
cd igem-wiki-studio
sudo bash install.sh
```

## [2:49](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@dd97b0259bf1e8eeb6d3ebec20e84cec403357bd/docs/https-cloudflare.mp4#t=169.36) Fill in the prompts

Enter a certificate contact email, followed by the studio and media hostnames. Use your own domain in both names. Leave off the workspace path. Next, paste the team domain, then the full, 64-character audience tag. Paste the DNS token at the hidden prompt and press Enter. It stays invisible.

Use bare hostnames such as `studio.example.org` and `media.example.org`. Paste the full 64-character AUD tag from your application.

## [3:10](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@dd97b0259bf1e8eeb6d3ebec20e84cec403357bd/docs/https-cloudflare.mp4#t=189.56) Set up HTTPS

The installer verifies domain ownership using DNS, configures Nginx, and schedules certificate renewal. When the certificate is ready, check the other sites in your zone. These settings can affect them too. Under SSL and TLS, open Overview, then Configure. Choose Full strict to validate the server certificate, and save. Under Edge Certificates, enable Always Use HTTPS. Check that opening the editor over HTTP redirects you to HTTPS.

Review the scope of [Full (strict)](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/) and [Always Use HTTPS](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/always-use-https/) before applying either setting to a shared zone.

## [3:43](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@dd97b0259bf1e8eeb6d3ebec20e84cec403357bd/docs/https-cloudflare.mp4#t=222.56) Keep editor data fresh

Under Caching, open Cache Rules. Select Create rule and give it a name. Use a custom filter expression. Change the field to Hostname and the operator to equals. Enter only the editor hostname. Under Cache eligibility, choose Bypass cache. Review the hostname, then deploy the rule. Bypassing the cache keeps the editor up to date. Leave Cloudflare Access enabled.

For the [cache rule](https://developers.cloudflare.com/cache/how-to/cache-rules/create-dashboard/), select **Hostname → equals → studio.example.org**, substituting your editor hostname. Select **Bypass cache** under **Cache eligibility**.

## [4:07](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@dd97b0259bf1e8eeb6d3ebec20e84cec403357bd/docs/https-cloudflare.mp4#t=247.36) Check the server

Back in the terminal, test the Nginx configuration. Both the Studio service, named prion, and Nginx should be active. Run Certbot’s renewal dry run. Check that the simulation succeeds.

```bash
sudo nginx -t
sudo systemctl is-active prion nginx
sudo certbot renew --dry-run
```

## [4:22](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@dd97b0259bf1e8eeb6d3ebec20e84cec403357bd/docs/https-cloudflare.mp4#t=262.28) Test the sign-in

In a private window, open your studio hostname over HTTPS, followed by slash workspace. Sign in with an allowed account. You should reach the Studio workspace. In a separate private session, confirm an unlisted account is denied. Back in the workspace, upload a test file. For more checks, see the self-hosting guide.

For the example, the editor opens at `https://studio.example.org/workspace`. If sign-in fails or uploads stall, follow the [verification and troubleshooting steps](../SELF-HOST.md#verify-the-installation).
