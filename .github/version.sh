#!/usr/bin/env bash
# The version of this build. A tag v0.2.0 is the release 0.2.0. Everything else is a
# preview on the way to the next one, such as 0.2.1-preview.312 for the 312th commit.
# Needs the whole history: actions/checkout with fetch-depth 0.
set -euo pipefail
build=$(git rev-list --count --first-parent HEAD)
if [[ ${GITHUB_REF:-} =~ ^refs/tags/v([0-9]+\.[0-9]+\.[0-9]+)$ ]]; then
  version=${BASH_REMATCH[1]} channel=stable
else
  last=$(git describe --tags --abbrev=0 --match 'v[0-9]*' 2>/dev/null || true)
  if [[ $last =~ ^v([0-9]+)\.([0-9]+)\.([0-9]+)$ ]]; then
    next=${BASH_REMATCH[1]}.${BASH_REMATCH[2]}.$((BASH_REMATCH[3] + 1))
  else
    next=$(sed -n 's/^ *"version": "\(.*\)",$/\1/p' src-tauri/tauri.conf.json)
  fi
  version=$next-preview.$build channel=preview
fi
printf '%s\n' "version=$version" "build=$build" "channel=$channel" |
  tee -a "${GITHUB_OUTPUT:-/dev/null}"
