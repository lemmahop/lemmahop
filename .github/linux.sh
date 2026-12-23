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
  x86_64) arch=x86_64 sum=8c7b37957741ea084ed1d56a640607d9c19752403ef3abdea71cf4dc19daad80 ;;
  aarch64) arch=arm64 sum=1a3aa81a4acb59ffa6a87cf87660326b08fee5ecda01bf159a536c2f3b143caa ;;
esac
dir="${RUNNER_TEMP:-$HOME}/any"
mkdir -p "$dir"
curl --fail --location --silent --show-error --proto '=https' --retry 3 \
  --output "$dir/any.tar.gz" \
  "https://github.com/anyproto/any/releases/download/v0.7.3/any-v0.7.3-linux-$arch.tar.gz"
echo "$sum  $dir/any.tar.gz" | sha256sum --check
tar -xzf "$dir/any.tar.gz" -C "$dir"
echo "LEMMAHOP_ANY_BIN=$dir/any" >> "${GITHUB_ENV:-/dev/stdout}"
