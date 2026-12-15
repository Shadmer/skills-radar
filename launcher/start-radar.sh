#!/bin/sh
set -eu
dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
if ! command -v node >/dev/null 2>&1; then
  echo 'Skills Radar needs Node.js 20.12 or newer in PATH.' >&2
  exit 1
fi
exec node "$dir/../dist/server/server/index.js" --open "$@"
