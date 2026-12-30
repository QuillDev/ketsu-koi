#!/bin/bash
set -euo pipefail
games=()
for game in "$@"; do games+=("$(realpath "$game")"); done
cd "$(dirname "$0")"
blood=${BLOOD:-$HOME/.blood/toolchains/v0.0.27/blood}
if [[ ! -f nako-native/ui/ui/package.blood || ! -f nako-native/renderer/browser/canvas.js ]]; then
    echo 'Run git submodule update --init --recursive first.' >&2
    exit 1
fi
out=$(mktemp -d build-web.XXXXXXXX)
trap 'rm -rf "$out"' EXIT
# Blood skips the link when its last output is still in place.
BLOOD=$blood nako-native/scripts/build-wasm.sh ketsu build/web
nako-native/scripts/copy-web-host.sh "$out"
install -m 755 build/web/app.wasm "$out/"
install -m 644 index.html page.css browser-*.js art/* "$out/"

# Each game file given gets its own playable page, with a separate editor draft at edit/.
for game in "${games[@]}"; do
    file=$(basename "$game")
    name=${file%.ketsukoi}
    if [[ $file != *.ketsukoi || ! $name =~ ^[A-Za-z0-9][A-Za-z0-9_-]*$ ]]; then
        echo "expected NAME.ketsukoi, with letters, digits, - or _: $game" >&2
        exit 1
    fi
    mkdir -p "$out/$name/edit"
    install -m 644 "$game" "$out/$file"
    sed -e "s/<html /<html data-storage=\"$name-game\" data-game=\"$file\" /" -e 's|<head>|<head><base href="../" />|' "$out/index.html" > "$out/$name/index.html"
    sed -e "s/$name-game/$name-workshop/" -e 's/<html /<html data-mode="edit" /' -e 's|base href="../"|base href="../../"|' "$out/$name/index.html" > "$out/$name/edit/index.html"
done
chmod 755 "$out"
rm -rf dist
mv "$out" dist
