# Requirement Polisher

Version 0.1.2 requires WorkrPi `>=0.1.94, <0.2.0`. Open Requirement Polisher from the composer toolbar, its context menu or selected draft text. The panel accepts a raw request on the left and shows model-generated items on the right, grouped as core, enhanced and recommended requirements.

## Workflow

1. In Settings → Integrations → Resource Catalog → Installed → Plugins, use Import plugin TAR. Review and install the archive. Open a local project session and hover over the workflow icon in the composer toolbar to find 需求润色.
2. Alternatively, right-click the composer and choose 需求润色 for manual input, or select draft text and choose 润色所选需求. With `desktop.takeUiAction` granted, only this selection (up to 16 KiB) is prefilled. The selection action is unavailable during IME composition. Enter text manually if access is denied, the selection expires or you have started editing. Reset clears only the panel.
3. Select a provider and model and review the request. Only clicking Analyze sends it to that model.
4. Review and select the requirement items to keep.
5. Optionally enable Goal mode.
6. Insert the result into the session draft and send it manually after review.

The panel displays 10–12 items in total with 3–4 per group. All returned items are selected by default and can be removed individually.

## Host requirements

The original toolbar workflow uses `desktop.listProjectModels`, `desktop.observeSession`, `desktop.agent.run` and `desktop.insertDraft`. Analysis requires an explicit model. The panel follows the active session when its provider and model are available. Otherwise, select them manually. Switching sessions clears panel input and results. Each analysis prompt and draft insertion is limited to 4096 UTF-8 bytes.

The plugin does not read the whole draft, automatically analyze text or replace the selection. It appends the original request and selected items to the existing draft. Check for duplicate text before sending. The Goal option adds instructions to the draft. The plugin cannot send the message or start Goal mode automatically.
