# Set up HTTPS and Cloudflare Zero Trust Access

[Watch the video](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@750293c1023ec1429d1045a35757354bb22e39d3/docs/https-cloudflare.mp4) · [Download MP4](https://github.com/bobqianic/igem-wiki-studio/raw/refs/heads/main/docs/https-cloudflare.mp4) · [English captions](https://raw.githubusercontent.com/bobqianic/igem-wiki-studio/main/docs/https-cloudflare.vtt)

This transcript follows the synthetic narration and includes the commands and settings shown on screen. The 4K walkthrough recreates the Cloudflare dashboard with vector graphics. Scenes marked “Cloudflare simulation” show example values and settings. Orange outlines show where to click. The DNS token section uses a checklist to keep credentials private. Replace the example domain, IP address and email addresses with your own.

## [0:00](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@750293c1023ec1429d1045a35757354bb22e39d3/docs/https-cloudflare.mp4#t=0) Secure your Studio

Let’s set up iGEM Wiki Studio on your server. HTTPS protects your connection. Cloudflare Access handles sign-in.

## [0:10](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@750293c1023ec1429d1045a35757354bb22e39d3/docs/https-cloudflare.mp4#t=10.4) Before you start

You’ll need a domain on Cloudflare and a Linux server with a public IP address. Check for Git, sudo and systemd. Open TCP port 443. Keep the Node port private.

The example uses an IPv4 server running Ubuntu 22.04+, Debian 12+ or CentOS Stream 9 or 10. See [server requirements](../SELF-HOST.md#before-you-install).

## [0:24](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@750293c1023ec1429d1045a35757354bb22e39d3/docs/https-cloudflare.mp4#t=24.4) Create two DNS records

Open DNS records for your domain in Cloudflare. Click Add record. Choose type A. Name it studio. Enter your server’s public IP address. Leave the proxy on and save. For media, use the same record type and address. Turn off the proxy for DNS only, then save. This makes your server’s IP public. Studio checks signed transfers and authenticated MCP requests here.

| [DNS record](https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/) | Example IPv4 address | Proxy status |
| --- | --- | --- |
| `studio.example.org` | `192.0.2.10` | Proxied |
| `media.example.org` | `192.0.2.10` | DNS only |

The DNS-only record makes the server’s public IP visible. Studio checks permissions on direct transfers and MCP requests.

## [0:56](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@750293c1023ec1429d1045a35757354bb22e39d3/docs/https-cloudflare.mp4#t=56.28) Protect the editor

From your account, open Zero Trust, then Access controls and Applications. Create a new application. Choose Self-hosted and private, then Continue. Under Destinations, look for Public hostnames. If the row is missing, add one. Enter studio, choose your domain and leave the path blank. Keep media outside this application.

[Cloudflare’s self-hosted application guide](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/) covers the public hostname and sign-in settings.

## [1:22](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@750293c1023ec1429d1045a35757354bb22e39d3/docs/https-cloudflare.mp4#t=81.76) Allow your team

Under Access policies, choose Create new policy. Under Include, choose Emails from the list. Add each teammate’s sign-in address. “Emails ending in” allows the whole domain. For just your team, stick with Emails. Name your policy and set the action to Allow. Save it and check that it’s attached to the app. Check your sign-in providers under Authentication. In Details, name the app and click Create.

For an invitation-only team, choose **Emails** under **Include**. Each [Include rule](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/) offers another way to qualify. Review the other attached policies too.

## [1:54](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@750293c1023ec1429d1045a35757354bb22e39d3/docs/https-cloudflare.mp4#t=113.56) Copy two Access values

Open your saved app and go to Additional settings. Select AUD tag and copy the full audience tag. Next, open Settings in Zero Trust. Copy your entire team domain, including the cloudflareaccess.com ending. You’ll enter the domain first, then the 64-character tag.

| Installer prompt | Where to look |
| --- | --- |
| Zero Trust team domain | Zero Trust → Settings, for example `team-name.cloudflareaccess.com` |
| Access application AUD tag | Applications → your Studio application → Additional settings → [Application Audience (AUD) Tag](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/#get-your-aud-tag) |

## [2:16](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@750293c1023ec1429d1045a35757354bb22e39d3/docs/https-cloudflare.mp4#t=136.44) Create a DNS token

Certbot needs a DNS token to issue and renew your certificate. In user settings, open API credentials, then tokens. Choose Create token. Allow DNS edits for your zone only. Review and create it. Save it in a password manager. You’ll only see it once.

[Create the API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) with **Zone → DNS → Edit**. Restrict it to the specific zone containing both records. [Certbot needs the token](https://certbot-dns-cloudflare.readthedocs.io/en/stable/) for renewals. Keep it out of Git, chat and shell history.

## [2:38](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@750293c1023ec1429d1045a35757354bb22e39d3/docs/https-cloudflare.mp4#t=158.2) Run the installer

On your server, run these commands from the README. Clone the repository, open its folder and run the installer with sudo.

```bash
git clone https://github.com/bobqianic/igem-wiki-studio.git
cd igem-wiki-studio
sudo bash install.sh
```

## [2:49](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@750293c1023ec1429d1045a35757354bb22e39d3/docs/https-cloudflare.mp4#t=169.36) Fill in the prompts

Enter your contact email, then the studio and media hostnames. Use your own domain and leave off the workspace path. Paste the team domain, followed by the full audience tag. Paste the DNS token and press Enter. It stays hidden as you type.

Use bare hostnames such as `studio.example.org` and `media.example.org`. Paste the full 64-character AUD tag from your application.

## [3:10](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@750293c1023ec1429d1045a35757354bb22e39d3/docs/https-cloudflare.mp4#t=189.56) Set up HTTPS

The installer checks that you own the domain. It sets up Nginx and schedules certificate renewal. Before you change these settings, check which other sites share your zone. In SSL/TLS, open Overview, then Configure. Choose Full Strict to verify your server’s certificate, then save. Under Edge Certificates, turn on Always Use HTTPS. Open the editor over HTTP. It should switch to HTTPS.

Review the scope of [Full (strict)](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/) and [Always Use HTTPS](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/always-use-https/) before applying either setting to a shared zone.

## [3:43](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@750293c1023ec1429d1045a35757354bb22e39d3/docs/https-cloudflare.mp4#t=222.56) Keep editor data fresh

Under Caching, open Cache Rules. Create a rule and name it. Choose a custom filter expression. Set the field to Hostname and choose equals. Enter just the editor hostname. Choose Bypass cache, check the hostname and deploy the rule. This keeps the editor up to date. Leave Cloudflare Access on.

For the [cache rule](https://developers.cloudflare.com/cache/how-to/cache-rules/create-dashboard/), select **Hostname → equals → studio.example.org**, substituting your editor hostname. Select **Bypass cache** under **Cache eligibility**.

## [4:07](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@750293c1023ec1429d1045a35757354bb22e39d3/docs/https-cloudflare.mp4#t=247.36) Check the server

Back in the terminal, test your Nginx configuration. Look for two active services, prion and Nginx. Finally, run the renewal test and check that it succeeds.

```bash
sudo nginx -t
sudo systemctl is-active prion nginx
sudo certbot renew --dry-run
```

## [4:22](https://cdn.jsdelivr.net/gh/bobqianic/igem-wiki-studio@750293c1023ec1429d1045a35757354bb22e39d3/docs/https-cloudflare.mp4#t=262.28) Test the sign-in

Open a private window. Visit your secure studio address and add slash workspace. Sign in with a team account. You should see the workspace. In a fresh private session, check that an unlisted account is blocked. Back in Studio, upload a test file. You’ll find more checks in the self-hosting guide.

For the example, the editor opens at `https://studio.example.org/workspace`. If sign-in fails or uploads stall, follow the [verification and troubleshooting steps](../SELF-HOST.md#verify-the-installation).
