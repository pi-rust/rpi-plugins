# Requirement Polisher

`requirement-polisher` adds a Requirement Polisher entry to the WorkrPi session composer actions. The panel accepts a raw request on the left and shows model-generated items on the right, grouped as core, enhanced and recommended requirements.

## Workflow

1. Click the Requirement Polisher icon beside the session composer.
2. Enter or paste the raw request and click Analyze.
3. Review and select the requirement items to keep.
4. Optionally enable Goal mode.
5. Insert the result into the session draft and send it manually after review.

The panel displays up to four items in each group and requires at least three items per group. All returned items are selected by default and can be removed individually.

## Host requirements

The panel requires a WorkrPi build supporting `composer.actions`, `desktop.listProjectModels`, `desktop.observeSession`, `desktop.agent.run` and `desktop.insertDraft`. The model selector defaults to the current session model, so the analysis request inherits the session's provider and model. A specific `provider / id` can also be selected from the project model catalog. Goal mode adds a persistent goal, acceptance and staged-execution instruction to the draft. The user still reviews and sends the draft.

The current panel protocol has no generic API for reading the active composer text, so the raw request is entered in the panel. The plugin never sends a message or starts Goal mode automatically.
