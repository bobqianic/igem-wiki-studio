#!/usr/bin/env bash
# Disposable Linux CI fixture. No real Cloudflare account, DNS entries or keys.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'if [[ -f $tmp/nginx.pid ]]; then nginx -p "$tmp" -c nginx.conf -s quit; fi; rm -rf -- "$tmp"' EXIT
cat > "$tmp/test.env" <<EOF
CF_ACCESS_TEAM_DOMAIN=https://team.cloudflareaccess.com
CF_ACCESS_AUD=$(printf 'a%.0s' {1..64})
CF_ACCESS_ORIGIN=https://studio.team.test
MEDIA_ORIGIN=https://media.team.test
PORT=23457
EOF
openssl req -new -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=studio.team.test' \
  -addext 'subjectAltName=DNS:studio.team.test,DNS:media.team.test' \
  -keyout "$tmp/privkey.pem" -out "$tmp/fullchain.pem" 2>/dev/null
echo 'allow 192.0.2.0/24;' > "$tmp/allow.conf"
mkdir "$tmp/logs"
{
  echo 'pid nginx.pid; error_log logs/error.log; events {} http {'
  echo 'access_log off; client_body_temp_path body; proxy_temp_path proxy; fastcgi_temp_path fastcgi; uwsgi_temp_path uwsgi; scgi_temp_path scgi;'
  node ops/render-nginx.mjs "$tmp/test.env" |
    sed -e "s|/etc/letsencrypt/live/prion/|$tmp/|g" -e "s|/var/log/nginx/|$tmp/|g" \
        -e "s|/etc/nginx/snippets/prion-cloudflare-allow.conf|$tmp/allow.conf|" \
        -e 's/listen 443 /listen 127.0.0.1:24443 /' -e 's/listen 80;/listen 127.0.0.1:24080;/' -e '/listen \[::\]/d'
  echo '}'
} > "$tmp/nginx.conf"
nginx -p "$tmp" -c nginx.conf -t
nginx -p "$tmp" -c nginx.conf
check() {
  local protocol=$1 host=$2 port=$3 expected=$4
  status=$(curl --silent --show-error --noproxy '*' --resolve "$host:$port:127.0.0.1" \
    --cacert "$tmp/fullchain.pem" -o /dev/null -w '%{http_code}' "$protocol://$host:$port/workspace")
  [[ $status == "$expected" ]] || { echo "Unexpected status $status for $host"; exit 1; }
}
check http studio.team.test 24080 308
check https studio.team.test 24443 403
check https media.team.test 24443 404
echo 'PASS HTTPS virtual hosts, redirect, origin restriction and media isolation.'
