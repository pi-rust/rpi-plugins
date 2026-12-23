# rpidive Control Panel

`rpidive` is a project-scoped generic WorkrPi control panel. It adds a sidebar entry and an inspector WebView for the Providers, node status, temporary sessions, and observation results exposed by the current node.

## Current scope

- Providers come from `node.rpidive.providers.list`. The plugin does not contain provider names.
- Status comes from `node.rpidive.status`.
- Sessions use `node.rpidive.session.create` and `node.rpidive.session.stop`.
- The panel uses `node.rpidive.observe` for results and `node.rpidive.events.subscribe` for event subscription requests.
- The operation preview uses `node.rpidive.act` and always sends `dryRun: true`.
- Every component action declares `localOnly: true`.

The panel does not hard-code a product or provider. When the node does not expose a capability, the host error is shown in the status area so the connection and authorization can be checked.

## Provider adapters

Provider adapter configuration lives in the plugin project under `providers/`. The current DeskDive MCP tool mapping is in `providers/deskdive.json`. The node implements a generic MCP Provider and does not hard-code DeskDive, Freefall, or another product.

To enable a local DeskDive provider, configure these variables before starting WorkrPi. The command and tool mapping should follow `providers/deskdive.json`:

```text
RPI_RPIDIVE_PROVIDER_ID=deskdive
RPI_RPIDIVE_PROVIDER_NAME=DeskDive
RPI_RPIDIVE_PROVIDER_COMMAND=deskdive
RPI_RPIDIVE_CREATE_TOOL=session_resume
RPI_RPIDIVE_STATUS_TOOL=session_status
RPI_RPIDIVE_OBSERVE_TOOL=desktop_observe
RPI_RPIDIVE_ACT_TOOL=desktop_act
RPI_RPIDIVE_STOP_TOOL=session_stop
```

Other backends only need the same MCP tool mapping. The GUI panel and WorkrPi host do not need provider-specific changes.

## Safe defaults

The panel defaults to dry-run observation and operation previews. Targets and arguments are defined by the selected node Provider. Review the returned content and project scope before continuing.
