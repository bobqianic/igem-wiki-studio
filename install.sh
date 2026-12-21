#!/usr/bin/env bash
# Run from a trusted checkout or the unpacked selfhost-dist directory.
set -euo pipefail
set +x
root=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
. "$root/ops/linux.sh"

case "${1:-}" in
  -h|--help)
    echo 'sudo bash install.sh [certificate-email]'
    echo 'Requires systemd, two DNS records and a Cloudflare Zero Trust Access application.'
    echo 'Use --plan ubuntu 24.04, --plan debian 12 or --plan centos 9 to check platform support.'
    exit 0 ;;
  --plan)
    family=$(studio_family "${2:-}" "${3:-}") || { echo 'Unsupported distribution or version.' >&2; exit 1; }
    echo "$family: Node 24, Nginx, Certbot DNS-01, HTTPS, Cloudflare Access and systemd"
    exit 0 ;;
esac
[[ $EUID == 0 && $# -le 1 ]] || { echo 'Usage: sudo bash install.sh [certificate-email]' >&2; exit 1; }
[[ -d /run/systemd/system ]] || { echo 'Requires a Linux host running systemd.' >&2; exit 1; }
family=$(studio_platform)
case "$(uname -m)" in
  x86_64) arch=x64 ;;
  aarch64|arm64) arch=arm64 ;;
  *) echo 'Use x86-64 or ARM64.' >&2; exit 1 ;;
esac

# Collect secrets only in root-private files. Never source a settings file
# as shell code, pass the DNS token in argv, or send it to the build user.
umask 077
temp=$(mktemp -d /var/tmp/igem-install.XXXXXXXX)
trap 'rm -rf -- "$temp"' EXIT
envfile=/etc/prion.env
credentials=/etc/letsencrypt/cloudflare.ini
email=${1:-}
if [[ -z $email ]]; then read -rp 'Certificate contact email: ' email; fi
[[ $email =~ ^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$ ]] || { echo 'Invalid email.' >&2; exit 1; }
config=$envfile
if [[ ! -f $envfile ]]; then
  read -rp 'Studio hostname (proxied): ' editor
  read -rp 'Media hostname (DNS only): ' media
  read -rp 'Zero Trust team domain (name.cloudflareaccess.com): ' team
  read -rp 'Access application AUD tag: ' aud
  editor=${editor#https://}; media=${media#https://}; team=${team#https://}
  config=$temp/prion.env
  {
    printf 'CF_ACCESS_ORIGIN=https://%s\nMEDIA_ORIGIN=https://%s\n' "${editor%/}" "${media%/}"
    printf 'CF_ACCESS_TEAM_DOMAIN=https://%s\nCF_ACCESS_AUD=%s\n' "${team%/}" "$aud"
    grep -vE '^(CF_ACCESS_|MEDIA_ORIGIN=)' "$root/ops/prion.env.example"
  } > "$config"
fi
if [[ ! -s $credentials ]]; then
  read -rsp 'Cloudflare DNS API token (hidden): ' token
  echo
  [[ $token =~ ^[A-Za-z0-9_-]+$ ]] || { echo 'Invalid DNS token.' >&2; exit 1; }
  printf 'dns_cloudflare_api_token = %s\n' "$token" > "$temp/cloudflare.ini"
  unset token
fi
umask 022

echo "Installing dependencies via $family..."
studio_packages "$family"
base=https://nodejs.org/dist/latest-v24.x
fetch() { curl --proto '=https' --tlsv1.2 -fsSL --retry 3 "$base/$1" -o "$temp/$1"; }
fetch SHASUMS256.txt
archive=$(awk -v a="$arch" '$2 ~ "^node-v24\\.[0-9]+\\.[0-9]+-linux-" a "\\.tar\\.xz$" {print $2}' "$temp/SHASUMS256.txt")
[[ $archive =~ ^node-v24\.[0-9]+\.[0-9]+-linux-(x64|arm64)\.tar\.xz$ ]] || exit 1
fetch "$archive"
(cd "$temp" && awk -v file="$archive" '$2 == file' SHASUMS256.txt | sha256sum --check --strict)
tar --no-same-owner -xJf "$temp/$archive" -C "$temp"
node_dir=$temp/${archive%.tar.xz}/bin
hosts=$("$node_dir/node" "$root/ops/render-nginx.mjs" "$config" --hosts)
read -r editor_host media_host <<< "$hosts"

release=$root
if [[ -f "$root/scripts/build-selfhost.mjs" ]]; then
  echo 'Building the locked source as an unprivileged user...'
  getent passwd prion-build >/dev/null || useradd --system --no-create-home --shell /usr/sbin/nologin prion-build
  # No existing project data, browser profiles or local settings enter the build.
  build=$temp/build
  chmod 711 "$temp"
  install -d -o prion-build -m 700 "$build"
  tar -C "$root" --exclude=node_modules --exclude=upload-helper/jobs --exclude=upload-helper/.browser \
    -cf - app components hooks lib ops public publication scripts server template-sources upload-helper \
    .gitignore install.sh package.json package-lock.json tsconfig.json vite.config.ts THIRD-PARTY-TEXT.txt | runuser -u prion-build -- tar -xf - -C "$build"
  runuser -u prion-build -- env -i HOME="$build" PATH="$node_dir:/usr/bin:/bin" \
    bash -ec 'cd "$HOME"; npm ci --no-audit --no-fund; npm ci --prefix upload-helper --no-audit --no-fund; npm run build'
  release=$build/selfhost-dist
fi
for file in client/index.html server/start.mjs upload-helper/competition.mjs ops/production-config.mjs; do
  [[ -s "$release/$file" ]] || { echo "Incomplete release: $file" >&2; exit 1; }
done

# Stage and validate first. Never copy the repository or credentials to the
# runtime. Keep the prior application available for a manual rollback.
install -d -m 755 /opt
next=$(mktemp -d /opt/prion-stage.XXXXXXXX)
cp -a --no-preserve=ownership "$release"/{client,server,upload-helper,ops} "$next/"
install -m 755 "$node_dir/node" "$next/node"
install -m 755 "$root/install.sh" "$next/install.sh"
chmod -R u+rwX,go+rX,go-w "$next"
getent passwd prion >/dev/null || useradd --system --user-group --home-dir /var/lib/prion --no-create-home --shell /usr/sbin/nologin prion
install -d -m 700 -o prion -g prion /var/lib/prion
runuser -u prion -- "$next/node" "$next/server/image-native.mjs"
if [[ $config != "$envfile" ]]; then install -m 600 "$config" "$envfile"; fi
if [[ -f "$temp/cloudflare.ini" ]]; then
  install -d -m 755 /etc/letsencrypt
  install -m 600 "$temp/cloudflare.ini" "$credentials"
fi
chown root:root "$envfile" "$credentials"
chmod 600 "$envfile" "$credentials"
bash "$next/ops/setup-https.sh" "$email" --staged
if systemctl is-active --quiet prion; then systemctl stop prion; fi
if [[ -e /opt/prion || -L /opt/prion ]]; then
  previous=$(mktemp -d /opt/prion-backup.XXXXXXXX)
  mv /opt/prion "$previous/"
  echo "Previous code saved in $previous/prion"
fi
mv "$next" /opt/prion
if command -v restorecon >/dev/null; then restorecon -RF /opt/prion /var/lib/prion; fi
install -m 644 /opt/prion/ops/prion.service /etc/systemd/system/prion.service
systemctl daemon-reload
systemctl enable --now prion prion-cloudflare-ips.timer
# Verify the actual TLS vhost locally without depending on public DNS propagation.
status=$(curl --noproxy '*' --resolve "$editor_host:443:127.0.0.1" -sS -o /dev/null \
  --max-time 10 -w '%{http_code}' "https://$editor_host/workspace")
[[ $status == 403 ]] || { echo "Expected Cloudflare-only origin (403), got $status." >&2; exit 1; }
for _ in {1..20}; do
  if systemctl is-active --quiet prion && curl --noproxy '*' --resolve "$media_host:443:127.0.0.1" \
     -s --max-time 2 -o /dev/null -w '%{http_code}' "https://$media_host/mcp" | grep -Eq '^(401|403|405)$'; then
    echo "Studio is ready at https://$editor_host/workspace"
    echo 'Verify the Access login in a private window. Allow inbound TCP 443 in your firewall.'
    exit 0
  fi
  sleep 1
done
echo 'Service check failed. Inspect journalctl -u prion and nginx -t.' >&2
exit 1
