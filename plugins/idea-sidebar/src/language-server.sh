#!/bin/sh
# Only the package entrypoints packaged by build_runtime.py may be used.
set -eu
case ${0##*/} in
    typescript-language-server) entry=typescript-language-server/lib/cli.mjs ;;
    pyright-langserver) entry=pyright/langserver.index.js ;;
    workrpi-postgresql) set -- postgres "$@"; entry=../web-language.cjs ;;
    vscode-html-language-server|vscode-css-language-server|vscode-json-language-server)
        tool=${0##*/}
        language=${tool#vscode-}
        set -- "${language%-language-server}" "$@"
        entry=../web-language.cjs ;;
    *) exit 64 ;;
esac
unset NODE_OPTIONS NODE_PATH
# The path is fixed by the private runtime and is never taken from a project.
export NODE_OPTIONS="--require \"${WORKSPACE_LANGUAGE_ROOT%/*}/language-lifetime.cjs\""
exec "${0%/*}/node" "$WORKSPACE_LANGUAGE_ROOT/$entry" "$@"
