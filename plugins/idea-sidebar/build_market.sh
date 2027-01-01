#!/bin/bash
# Assemble a workspace next to the ordinary release TAR. Never publish from this script.
set -euo pipefail
[[ $# == 2 && $1 =~ ^idea-sidebar-v[0-9]+\.[0-9]+\.[0-9]+(-preview)?$ ]]
[[ $(uname -s) == Darwin && $(uname -m) == arm64 ]]
tag=$1
assets=$2
version=${tag#idea-sidebar-v}
version=${version%-preview}
[[ -f "$assets/idea-sidebar-$version.tar" ]]
work=$(mktemp -d "${TMPDIR%/}/idea-market.XXXXXX")
trap 'rm -rf -- "$work"' EXIT
if [[ -n ${OPENIDEA_ASSETS:-} ]]; then
    inputs=$OPENIDEA_ASSETS
else
    inputs=$work
    gh api repos/l0ng-ai/openidea/tarball/99fed337097be4a73edf4b25b7280c8b8c3fc14c > "$inputs/source.tgz"
    gh release download v0.1.64 -R l0ng-ai/openidea -p openidea-server-macos-aarch64.gz -D "$inputs"
    curl --proto '=https' -fLsS https://storage.googleapis.com/dart-archive/channels/stable/release/3.14.5/sdk/dartsdk-macos-arm64-release.zip -o "$inputs/dart-sdk.zip"
    gh release download v0.28.2 -R Hessesian/kmp-lsp -p kmp-lsp-darwin-aarch64.gz -D "$inputs"
    gh release download v0.3.41 -R l0ng-ai/java-analyzer -p java-analyzer-macos-aarch64.gz -D "$inputs"
    gh release download 'jdk-21.0.13.1+2' -R adoptium/temurin21-binaries \
        -p OpenJDK21U-jre_aarch64_mac_hotspot_21.0.13.1_2.tar.gz -p OpenJDK21U-jdk-sources_21.0.13.1_2.tar.gz -D "$inputs"
    gh release download 2026-12-28 -R rust-lang/rust-analyzer -p rust-analyzer-aarch64-apple-darwin.gz -D "$inputs"
    curl --proto '=https' -fLsS https://nodejs.org/dist/v24.24.0/node-v24.24.0-darwin-arm64.tar.gz -o "$inputs/node.tgz"
    curl --proto '=https' -fLsS https://go.dev/dl/go1.27.5.darwin-arm64.tar.gz -o "$inputs/go.tar.gz"
fi
unset GH_TOKEN GITHUB_TOKEN
if [[ -n ${OPENIDEA_ASSETS:-} && -f "$inputs/gopls" ]]; then
    gopls=$inputs/gopls
else
    gopls=$work/gopls
    python3 plugins/idea-sidebar/go_tools.py "$inputs/go.tar.gz" "$gopls"
fi
python3 plugins/idea-sidebar/build_runtime.py --source "$inputs/source.tgz" \
    --server "$inputs/openidea-server-macos-aarch64.gz" --node "$inputs/node.tgz" \
    --rust-analyzer "$inputs/rust-analyzer-aarch64-apple-darwin.gz" \
    --dart-sdk "$inputs/dart-sdk.zip" --kotlin-lsp "$inputs/kmp-lsp-darwin-aarch64.gz" --java-assets "$inputs" --go-sdk "$inputs/go.tar.gz" --gopls "$gopls" --out "$work/runtime-build"
python3 scripts/workspace_bundle.py "$tag" --assets "$assets" --bundle "$work/runtime-build"
