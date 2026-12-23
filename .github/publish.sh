#!/usr/bin/env bash
# Puts the folder "release" on GitHub. A release is public once all files are there.
# The preview is one entry that always holds the newest build.
set -euo pipefail
title="Lemmahop $VERSION"
if [[ $TAG != preview ]]; then
  gh release create "$TAG" --verify-tag --latest --title "$title" --notes-file notes.md release/*
  exit
fi
if ! gh release view preview >/dev/null 2>&1; then
  gh release create preview --prerelease --target "$GITHUB_SHA" --title "$title" --notes-file notes.md
fi
mv release/latest.json .
gh release upload preview release/* --clobber
# Only now the apps get to know about it.
gh release upload preview latest.json --clobber
gh api --silent --method PATCH "repos/$GITHUB_REPOSITORY/git/refs/tags/preview" \
  --field sha="$GITHUB_SHA" --field force=true
gh release edit preview --prerelease --title "$title" --notes-file notes.md
gh release view preview --json assets --jq '.assets[].name' | while read -r name; do
  [[ $name == latest.json || -e release/$name ]] || gh release delete-asset preview "$name" --yes
done
