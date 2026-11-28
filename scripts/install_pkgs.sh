#!/bin/bash
# Installs dependencies at the start of a Claude Code cloud session.
# Does nothing on a local machine, and nothing until package.json exists (before milestone M0).

if [ "$CLAUDE_CODE_REMOTE" != "true" ]; then
  exit 0
fi

cd "$CLAUDE_PROJECT_DIR" || exit 0

if [ ! -f package.json ]; then
  exit 0
fi

hashes=node_modules/.install_pkgs.sha256

if ! sha256sum --check --status "$hashes" 2>/dev/null; then
  # Remove the old hashes first, so a failed install runs again next time.
  rm -f "$hashes"
  if npm install; then
    files="scripts/install_pkgs.sh package.json"
    [ -f package-lock.json ] && files="$files package-lock.json"
    # Workspace manifests change what npm installs, so hash them too.
    for f in apps/*/package.json packages/*/package.json; do
      [ -f "$f" ] && files="$files $f"
    done
    # shellcheck disable=SC2086
    sha256sum $files > "$hashes" || rm -f "$hashes"
  fi
fi

exit 0
