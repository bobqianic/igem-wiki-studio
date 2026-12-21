#!/usr/bin/env bash
set -euo pipefail
if [[ $EUID != 0 || $# -lt 1 || $# -gt 2 || ( $# == 2 && $2 != --staged ) ]]; then
  echo 'Usage: sudo bash ops/setup-https.sh certificate-email' >&2
  exit 1
fi
ops=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
. "$ops/linux.sh"
family=$(studio_platform)
if [[ $# == 1 ]]; then studio_packages "$family"; fi
node=$ops/../node
if [[ ! -x $node ]]; then node=/opt/prion/node; fi
hosts=$("$node" "$ops/render-nginx.mjs" /etc/prion.env --hosts)
read -r editor_host media_host <<< "$hosts"
credentials=/etc/letsencrypt/cloudflare.ini
[[ -s $credentials ]] || { echo "Missing $credentials. See SELF-HOST.md." >&2; exit 1; }
chmod 600 "$credentials"

# DNS validation works while the entire editor hostname is behind Access.
certbot certonly --non-interactive --agree-tos --keep-until-expiring \
  --email "$1" --dns-cloudflare --dns-cloudflare-credentials "$credentials" \
  --dns-cloudflare-propagation-seconds 60 --cert-name prion -d "$editor_host" -d "$media_host"
install -d /etc/letsencrypt/renewal-hooks/deploy
printf '%s\n' '#!/bin/sh' 'nginx -t && systemctl reload nginx' > /etc/letsencrypt/renewal-hooks/deploy/prion-nginx.sh
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/prion-nginx.sh
if [[ $family == dnf ]] && selinuxenabled; then
  # The nginx worker proxies to the local Node listener. Keep SELinux enabled.
  setsebool -P httpd_can_network_connect on
  restorecon -RF /etc/letsencrypt
fi
bash "$ops/update-cloudflare-ips.sh"
conf=/etc/nginx/conf.d/prion.conf
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
if [[ -f $conf ]]; then cp "$conf" "$work/previous"; fi
"$node" "$ops/render-nginx.mjs" > "$work/prion.conf"
install -m 644 "$work/prion.conf" "$conf"
if command -v restorecon >/dev/null; then restorecon -RF /etc/nginx; fi
if ! nginx -t; then
  if [[ -f $work/previous ]]; then install -m 644 "$work/previous" "$conf"; else rm -f -- "$conf"; fi
  exit 1
fi
systemctl enable --now nginx
systemctl reload nginx
for unit in prion-cloudflare-ips.service prion-cloudflare-ips.timer; do
  install -m 644 "$ops/$unit" "/etc/systemd/system/$unit"
done
systemctl daemon-reload
if systemctl cat certbot.timer >/dev/null 2>&1; then
  systemctl enable --now certbot.timer
else
  systemctl enable --now certbot-renew.timer
fi
if [[ $# == 1 ]]; then
  systemctl enable --now prion-cloudflare-ips.timer
  systemctl restart prion
fi
echo 'HTTPS and certificate renewal configured.'

