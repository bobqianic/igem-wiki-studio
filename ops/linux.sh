# Shared by install.sh and standalone HTTPS renewal setup.
studio_family() {
  local major=${2%%.*}
  [[ $major =~ ^[0-9]+$ ]] || return 1
  case "$1" in
    ubuntu) ((major >= 22)) && echo apt ;;
    debian) ((major >= 12)) && echo apt ;;
    centos) ((major == 9 || major == 10)) && echo dnf ;;
    *) return 1 ;;
  esac
}

studio_packages() {
  case "$1" in
    apt)
      apt-get update
      DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
        ca-certificates curl xz-utils tar python3 util-linux nginx certbot python3-certbot-dns-cloudflare
      ;;
    dnf)
      dnf -y install dnf-plugins-core epel-release
      dnf config-manager --set-enabled crb
      if ! command -v curl >/dev/null; then dnf -y install curl; fi
      dnf -y install ca-certificates xz tar python3 util-linux \
        nginx certbot python3-certbot-dns-cloudflare policycoreutils
      ;;
    *) return 1 ;;
  esac
}

studio_platform() {
  [[ -r /etc/os-release ]] || { echo 'Missing /etc/os-release.' >&2; return 1; }
  . /etc/os-release
  studio_family "$ID" "$VERSION_ID" || {
    echo "Unsupported OS: $ID $VERSION_ID. See SELF-HOST.md." >&2
    return 1
  }
}
