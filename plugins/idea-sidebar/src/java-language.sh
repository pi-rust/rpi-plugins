#!/bin/sh
# Only the IDE's stdio language server, with a private executable and no JVM on PATH.
set -eu
umask 077
[ "$#" -eq 0 ] || exit 64
case ${HOME:-} in /*) ;; *) exit 64 ;; esac
case ${WORKSPACE_LANGUAGE_ROOT:-} in /*/node_modules) ;; *) exit 64 ;; esac
[ "$0" = "$HOME/workspace-bin/java-analyzer" ] || exit 64
export JAVA_HOME="${WORKSPACE_LANGUAGE_ROOT%/*}/java"
private=$(/usr/bin/mktemp -d "$HOME/workspace-bin/java.XXXXXX")
/bin/cp -c "$JAVA_HOME/java-analyzer" "$private/java-analyzer" || /bin/cp "$JAVA_HOME/java-analyzer" "$private/java-analyzer"
/bin/chmod 500 "$private/java-analyzer"
exec "$private/java-analyzer" lsp
