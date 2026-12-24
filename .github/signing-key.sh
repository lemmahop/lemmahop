#!/usr/bin/env bash
# Run this on your own computer. It gives GitHub the key that signs the updates, where
# only a release can use it, and writes the public half into the app.
#   .github/signing-key.sh [--replace] [owner/name]   A fork names its own repository.
# If the app knows a key already, the script asks for it. --replace makes a new one.
set -euo pipefail
cd "$(dirname "$0")/.."
# The program that signs comes from the development shell or from npm. NixOS cannot
# start the one from npm. Find out now, before anybody has typed a key.
tauri=(cargo-tauri)
command -v cargo-tauri >/dev/null || tauri=(pnpm dlx @tauri-apps/cli@2.13.0)
if ! "${tauri[@]}" --version </dev/null >/dev/null 2>&1; then
  if [[ ! ${IN_NIX_SHELL:-} ]] && command -v nix >/dev/null; then
    exec nix develop --command .github/signing-key.sh "$@"
  fi
  echo "The program that signs does not start: ${tauri[*]}"
  exit 1
fi
config=src-tauri/tauri.bundle.json repo=lemmahop/lemmahop replace=
for arg; do
  case $arg in
    --replace) replace=yes ;;
    */*) repo=$arg ;;
    *) echo "What is $arg?" && exit 1 ;;
  esac
done
known=$(node -p "require('./$config').plugins?.updater?.pubkey || ''")
[[ $replace ]] && known=
if [[ $(gh api "repos/$repo" --jq .permissions.admin) != true ]]; then
  echo "This account cannot change the secrets of $repo."
  exit 1
fi
if [[ $known ]]; then
  echo "The app knows a key already, and installed apps accept no other. Take its secret"
  echo "half out of your password manager. For a new key start $0 --replace."
fi
[[ $known ]] && which="this" || which="a new"
read -rp "Give $which key to github.com/$repo? [y/N] " yes
[[ $yes == [yY]* ]] || { echo "Nothing was changed."; exit 1; }
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT

if [[ $known ]]; then
  read -rsp "Paste the secret half: " key && echo
  read -rsp "Its password: " password && echo
  echo test >"$dir/test"
  TAURI_SIGNING_PRIVATE_KEY=$key TAURI_SIGNING_PRIVATE_KEY_PASSWORD=$password \
    "${tauri[@]}" signer sign "$dir/test" >/dev/null
  node .github/verify.mjs "$dir/test"
else
  read -rsp "Choose a password for the key: " password && echo
  [[ $password ]] || { echo "A password is needed."; exit 1; }
  "${tauri[@]}" signer generate --ci --write-keys "$dir/key" --password "$password" >/dev/null
  key=$(cat "$dir/key")
fi

# The environment only opens for main and version tags. A workflow in a pull request or
# on another branch does not get the key, whatever is written in it.
gh api --silent --method PUT "repos/$repo/environments/release" --input - \
  <<<'{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}'
rules=repos/$repo/environments/release/deployment-branch-policies
there=$(gh api "$rules" --jq '.branch_policies[] | .type + " " + .name')
for rule in "branch main" "tag v*"; do
  grep -qxF "$rule" <<<"$there" ||
    gh api --silent --method POST "$rules" -f type="${rule% *}" -f name="${rule#* }"
done
gh secret set TAURI_SIGNING_PRIVATE_KEY --env release --repo "$repo" <<<"$key"
gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --env release --repo "$repo" <<<"$password"
# Earlier versions of this script gave them to every workflow of the repository.
for name in TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD; do
  gh secret delete "$name" --repo "$repo" 2>/dev/null || true
done
echo
if [[ $known ]]; then
  echo "$repo can sign now."
  exit
fi
KEY=$(cat "$dir/key.pub") node -e '
  const fs = require("fs"), file = process.argv[1], config = JSON.parse(fs.readFileSync(file));
  config.plugins = { ...config.plugins, updater: { pubkey: process.env.KEY.trim() } };
  fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n");' "$config"
echo "Keep this in your password manager, together with the password. GitHub never shows"
echo "it again, and without it no installed app can be updated:"
echo
echo "$key"
echo
echo "$repo can sign now. Commit $config."
