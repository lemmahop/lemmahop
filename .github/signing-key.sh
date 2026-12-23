#!/usr/bin/env bash
# Run this once on your own computer. It makes the key that signs the updates, gives
# the secret half to GitHub and writes the public half into the app.
set -euo pipefail
cd "$(dirname "$0")/.."
config=src-tauri/tauri.bundle.json
if [[ $(node -p "require('./$config').plugins?.updater?.pubkey || ''") && ${1:-} != --replace ]]; then
  echo "There is a key already. Installed apps only take updates signed with it."
  echo "To make a new one anyway: $0 --replace"
  exit 1
fi
gh auth status >/dev/null
repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
read -rsp "Choose a password for the key: " password && echo
[[ $password ]] || { echo "A password is needed."; exit 1; }
pnpm dlx @tauri-apps/cli@2.13.0 signer generate --ci --write-keys "$dir/key" --password "$password" >/dev/null
gh secret set TAURI_SIGNING_PRIVATE_KEY --repo "$repo" <"$dir/key"
gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --repo "$repo" <<<"$password"
KEY=$(cat "$dir/key.pub") node -e '
  const fs = require("fs"), file = process.argv[1], config = JSON.parse(fs.readFileSync(file));
  config.plugins = { ...config.plugins, updater: { pubkey: process.env.KEY.trim() } };
  fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n");' "$config"
echo
echo "Keep this in your password manager, together with the password. GitHub never shows"
echo "it again, and without it no installed app can be updated:"
echo
cat "$dir/key"
echo
echo
echo "$repo can sign now. Commit $config."
