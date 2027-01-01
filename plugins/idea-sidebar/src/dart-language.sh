#!/bin/sh
# Only the SDK's analysis server. Do not intercept the user's dart or flutter commands.
set -eu
umask 077
[ "$#" -eq 2 ] && [ "$1" = language-server ] && [ "$2" = --protocol=lsp ] || exit 64
case ${HOME:-} in /*) ;; *) exit 64 ;; esac
case ${WORKSPACE_LANGUAGE_ROOT:-} in /*/node_modules) ;; *) exit 64 ;; esac
[ "$0" = "$HOME/workspace-bin/workrpi-dart" ] || exit 64
sdk=${WORKSPACE_LANGUAGE_ROOT%/*}/dart
private=$(/usr/bin/mktemp -d "$HOME/workspace-bin/dart.XXXXXX")
/bin/cp -c "$sdk/bin/dartaotruntime" "$private/dartaotruntime" || /bin/cp "$sdk/bin/dartaotruntime" "$private/dartaotruntime"
/bin/chmod 500 "$private/dartaotruntime"
export DART_SUPPRESS_ANALYTICS=true PUB_CACHE="$private/pub-cache"
exec "$private/dartaotruntime" "$sdk/bin/snapshots/analysis_server_aot.dart.snapshot" \
    --protocol=lsp --dart-sdk="$sdk" --cache="$private/cache"
