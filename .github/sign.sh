#!/usr/bin/env bash
# Signs the files in a folder with which installed apps update themselves.
# package.yml packed them with a key that was thrown away. The real one is only here.
set -euo pipefail
if [[ -z ${TAURI_SIGNING_PRIVATE_KEY:-} ]]; then
  echo "::error::There is no key to sign updates. Run .github/signing-key.sh once, see docs/releases.md."
  exit 1
fi
mapfile -d '' -t signatures < <(find "$1" -name '*.sig' -print0)
[[ ${#signatures[@]} -gt 0 ]] || { echo "::error::There is nothing to sign."; exit 1; }
for signature in "${signatures[@]}"; do
  file=${signature%.sig}
  rm "$signature"
  npx --yes --ignore-scripts @tauri-apps/cli@2.13.0 signer sign --app-version "$VERSION" "$file" >/dev/null
  node .github/verify.mjs "$file"
  echo "Signed ${file##*/}"
done
