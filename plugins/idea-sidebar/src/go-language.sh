#!/bin/sh
# Launched by OpenIDEA on demand. Keep the Go toolchain out of other tools' PATH.
set -eu
umask 077
# Only the registered stdio entrypoint. No alternate daemon, listener or subcommand.
[ "$#" -eq 0 ] || exit 64
case ${HOME:-} in /*) ;; *) exit 64 ;; esac
case ${WORKSPACE_LANGUAGE_ROOT:-} in /*/node_modules) ;; *) exit 64 ;; esac
[ "$0" = "$HOME/workspace-bin/gopls" ] || exit 64
sdk=${WORKSPACE_LANGUAGE_ROOT%/*}/go
private=$(/usr/bin/mktemp -d "$HOME/workspace-bin/go.XXXXXX")
export GOROOT="$private/sdk"
/bin/mkdir -p "$GOROOT/bin" "$GOROOT/pkg/tool/darwin_arm64" "$GOROOT/pkg/include"
for file in "$sdk"/bin/* "$sdk"/pkg/tool/darwin_arm64/*; do
    dest=$GOROOT/${file#"$sdk"/}
    /bin/cp -c "$file" "$dest" || /bin/cp "$file" "$dest"
    /bin/chmod 500 "$dest"
done
# Libraries and headers stay in the digest-checked, read-only tree.
for dir in src lib; do /bin/ln -s "$sdk/$dir" "$GOROOT/$dir"; done
/bin/cp "$sdk"/pkg/include/* "$GOROOT/pkg/include/"
/bin/cp "$sdk/VERSION" "$sdk/go.env" "$GOROOT/"
export HOME="$private/home" PATH="$GOROOT/bin:/usr/bin:/bin"
export GOTOOLCHAIN=local GOENV=off GOPROXY=off CGO_ENABLED=0 GOMAXPROCS=4
export GOCACHE="$private/cache" GOPATH="$private/path" GOMODCACHE="$private/modules" GOPLSCACHE="$private/gopls-cache"
telemetry="$HOME/Library/Application Support/go/telemetry"
/bin/mkdir -p "$telemetry"
printf 'off\n' > "$telemetry/mode"
exec "$GOROOT/bin/gopls" "$@"
