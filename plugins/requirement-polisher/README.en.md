# Requirement Polisher

`requirement-polisher` adds a Requirement Polisher entry to the WorkrPi session composer actions. The panel accepts a raw request on the left and shows model-generated items on the right, grouped as core, enhanced and recommended requirements.

## Workflow

1. In Settings → Integrations → Resource Catalog → Installed → Plugins, use Import plugin TAR. Review and install the archive. Open a local project session and hover over the workflow icon in the composer toolbar to find 需求润色.
2. Open the panel, select a provider and model, enter the raw request and click Analyze.
3. Review and select the requirement items to keep.
4. Optionally enable Goal mode.
5. Insert the result into the session draft and send it manually after review.

The panel displays 10–12 items in total with 3–4 per group. All returned items are selected by default and can be removed individually.

## Host requirements

The panel requires a WorkrPi build supporting `composer.actions`, `desktop.listProjectModels`, `desktop.observeSession`, `desktop.agent.run` and `desktop.insertDraft`. Analysis requires an explicit model. The panel follows the active session when its provider and model are available. WorkrPi 0.1.78 omits both from session observations, so choose a provider and model manually. Your request goes to the selected model. Each analysis prompt and draft insertion is limited to 4096 UTF-8 bytes.

This version does not request access to read the composer. It appends the original request and selected items to the existing draft. Check for duplicate text before sending. The Goal option adds instructions to the draft. The plugin cannot send the message or start Goal mode automatically.
