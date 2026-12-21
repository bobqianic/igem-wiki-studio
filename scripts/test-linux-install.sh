#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
for script in install.sh ops/*.sh scripts/test-production-proxy.sh; do bash -n "$script"; done
. ops/linux.sh
for version in 'ubuntu 22.04' 'ubuntu 24.04' 'debian 12' 'debian 13' 'centos 9' 'centos 10'; do
  read -r os major <<< "$version"
  bash install.sh --plan "$os" "$major"
  family=$(studio_family "$os" "$major")
  if [[ $os = centos ]]; then [[ $family = dnf ]]; else [[ $family = apt ]]; fi
done
if bash install.sh --plan centos 7 || bash install.sh --plan unsupported 1; then exit 1; fi
# Intercept the package managers. No root privileges or network required.
apt-get() { echo "apt-get $*"; }
dnf() { echo "dnf $*"; }
for family in apt dnf; do
  plan=$(studio_packages "$family")
  [[ $plan == *nginx* && $plan == *python3-certbot-dns-cloudflare* ]]
  if [[ $family = dnf ]]; then [[ $plan == *epel-release* && $plan == *crb* ]]; fi
done
echo 'PASS supported Linux installer paths and unsupported platform rejection.'
