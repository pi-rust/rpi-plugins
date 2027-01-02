# Requirement Polisher

Version 0.1.3 requires WorkrPi `>=0.1.94, <0.2.0`. Open Requirement Polisher from the composer toolbar, its context menu or selected draft text. The panel accepts a raw request on the left and shows model-generated items on the right, grouped as core, enhanced and recommended requirements.

## Installation and workflow

1. Find Requirement Polisher in Settings → Integrations → Resource Catalog → Discover → Plugins and review its permissions before installing. You can also import the stable TAR from Installed → Plugins. Open a local project session and select 需求润色 in the composer toolbar. [GitHub stable release](https://github.com/pi-rust/rpi-plugins/releases/tag/requirement-polisher-v0.1.3)
2. Alternatively, right-click the composer and choose 需求润色 for manual input, or select draft text and choose 润色所选需求. With `desktop.takeUiAction` granted, only this selection (up to 16 KiB) is prefilled. The selection action is unavailable during IME composition. Enter text manually if access is denied, the selection expires or you have started editing. Reset clears only the panel.
3. Select a provider and model and review the request. Only clicking Analyze sends it to that model.
4. Review and select the requirement items to keep.
5. Optionally enable Goal mode.
6. Insert the result into the session draft and send it manually after review.

The panel displays 10–12 items in total with 3–4 per group. All returned items are selected by default and can be removed individually.

## Host requirements

The original toolbar workflow uses `desktop.listProjectModels`, `desktop.observeSession`, `desktop.agent.run` and `desktop.insertDraft`. Analysis requires an explicit model. The panel follows the active session when its provider and model are available. Otherwise, select them manually. Switching sessions clears panel input and results. Each analysis prompt and draft insertion is limited to 4096 UTF-8 bytes.

The plugin appends the original request and selected items to the existing draft. Check for duplicate text before sending. After prefilling a selection, click Analyze to submit the model request. The Goal option adds instructions to the draft. Send the draft or start Goal mode from the conversation.

## Stable release verification

Installation, grants and panel selection were checked in an isolated WorkrPi 0.1.95 project on macOS arm64. The three screenshots were captured from the packaged panel in the host's native AppKit WKWebView using a public book-club example. Native panel replay covered selection prefill, a declined model call, loading, all three result groups, item selection, the Goal draft and session switching. The replay used fixture replies for model and draft operations.
