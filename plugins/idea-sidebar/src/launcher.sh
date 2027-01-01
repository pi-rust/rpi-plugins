#!/bin/sh
# WorkrPi supplies a fresh, private sandbox profile and a digest-checked runtime.
# Only the provider entry has execute permission after staging. Use disposable
# executable copies, never write to the project or modify the installed bundle.
set -eu
umask 077
runtime=${0%/*}
case $runtime in /*) ;; *) exit 64 ;; esac
case ${HOME:-} in /*) ;; *) exit 64 ;; esac
bin=$HOME/workspace-bin
/bin/mkdir -m 700 "$bin"
for program in openidea-server node workrpi-dart kmp-lsp rust-analyzer gopls java-analyzer typescript-language-server pyright-langserver \
    vscode-html-language-server vscode-css-language-server vscode-json-language-server workrpi-postgresql; do
    /bin/cp -c "$runtime/tools/$program" "$bin/$program" || /bin/cp "$runtime/tools/$program" "$bin/$program"
    /bin/chmod 500 "$bin/$program"
done
# OpenIDEA reads the per-instance settings before it initializes the workspace.
# A pre-existing config would not be the fresh profile promised by the host.
/bin/mkdir -m 700 "$HOME/config"
set -C
printf '%s\n' '[languageServers.workrpi-postgresql]' 'command = "workrpi-postgresql"' \
    'args = ["--stdio"]' 'languages = ["sql"]' \
    '[languageServers.dart]' 'command = "workrpi-dart"' 'args = ["language-server", "--protocol=lsp"]' \
    '[languageServers.java-analyzer.initializationOptions]' 'downloadSources = false' \
    'gradle.enabled = false' 'maven.useCli = false' 'newFileTemplate = false' \
    '[languageServers.gopls.initializationOptions]' 'vulncheck = "Off"' 'telemetryPrompt = false' \
    '[languageServers.rust-analyzer.initializationOptions]' 'checkOnSave = false' \
    'cargo.buildScripts.enable = false' 'procMacro.enable = false' > "$HOME/config/settings.toml"
export PATH="$bin:/usr/bin:/bin"
export WORKSPACE_LANGUAGE_ROOT="$runtime/tools/node_modules"
exec "$bin/openidea-server" "$@"
