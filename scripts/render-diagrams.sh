#!/usr/bin/env bash
# Render every tasks/*/diagrams/*.mmd to an .svg next to it.
#
# mermaid-cli drives a headless Chromium through puppeteer. nixpkgs ships no
# Chromium for macOS, so point PUPPETEER_EXECUTABLE_PATH at any installed
# Chromium-based browser if auto-detection fails.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

if [[ -z "${PUPPETEER_EXECUTABLE_PATH:-}" ]]; then
  for candidate in \
    "$(command -v chromium 2>/dev/null || true)" \
    "$(command -v google-chrome 2>/dev/null || true)" \
    /Applications/*.app/Contents/MacOS/{"Google Chrome",Chromium,"Microsoft Edge","Brave Browser",Arc,Vivaldi}; do
    if [[ -n "$candidate" && -x "$candidate" ]]; then
      export PUPPETEER_EXECUTABLE_PATH="$candidate"
      break
    fi
  done
fi

for src in tasks/*/diagrams/*.mmd; do
  echo "rendering $src"
  nix run nixpkgs#mermaid-cli -- --quiet -i "$src" -o "${src%.mmd}.svg" -b transparent
done
