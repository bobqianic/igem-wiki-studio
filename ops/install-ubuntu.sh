#!/usr/bin/env bash
# Compatibility entry point for earlier release instructions.
set -euo pipefail
exec bash "$(dirname "${BASH_SOURCE[0]}")/../install.sh" "$@"

