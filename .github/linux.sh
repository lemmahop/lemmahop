#!/usr/bin/env bash
# What a build on Ubuntu needs. On GitHub the path to Any goes to the later steps.
set -euo pipefail
sudo apt-get update
sudo apt-get install --yes --no-install-recommends \
  build-essential curl file libayatana-appindicator3-dev libdbus-1-dev libfuse2 \
  libgtk-3-dev librsvg2-dev libssl-dev libwebkit2gtk-4.1-dev patchelf pkg-config \
  rpm xdg-utils

# The same version and checksums as in flake.nix. macOS gets Any in core/build.rs.
case "$(uname -m)" in
  x86_64) arch=x86_64 sum=a12b0ba63c580e3c0f692e7c87e7fff469c7d27db4dd8489fa790304a3d04eaa ;;
  aarch64) arch=arm64 sum=46da225292d5789e34deae1db0047280992b0f468200972036f30b435e2f8b61 ;;
esac
dir="${RUNNER_TEMP:-$HOME}/any"
mkdir -p "$dir"
curl --fail --location --silent --show-error --proto '=https' --retry 3 \
  --output "$dir/any.tar.gz" \
  "https://github.com/anyproto/any/releases/download/v0.9.0/any-v0.9.0-linux-$arch.tar.gz"
echo "$sum  $dir/any.tar.gz" | sha256sum --check
tar -xzf "$dir/any.tar.gz" -C "$dir"
echo "LEMMAHOP_ANY_BIN=$dir/any" >> "${GITHUB_ENV:-/dev/stdout}"
