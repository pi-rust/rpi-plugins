# rpi-agent-flow

[中文](README.md) · English

Split a goal into tasks, run independent agents in parallel and pass their results to dependent tasks. Review a plan before running it, compare deliveries and retry unfinished work.

![Two independent reviews followed by a summary](screenshots/timeline.png)

## Install

Use [stable 0.2.13](https://github.com/pi-rust/rpi-plugins/releases/tag/rpi-agent-flow-v0.2.13) with public WorkrPi 0.1.59 and a local rpi runtime supporting `IndependentRun` (tested with 1.2.0). Verify the TAR against its SHA-256 sidecar. Import it in Settings → Integrations → Resource catalog → Plugins, or close the local node and run the following command from the download directory.

```sh
rpi-work install ./rpi-agent-flow-0.2.13.tar \
  --grant-panel desktop.insertDraft \
  --grant-panel desktop.readSessionTrace \
  --grant-panel desktop.observeSession
```

These permissions allow the panel to insert drafts, read the current session trace and observe activity. The TAR installs a global native extension. Start a new local conversation with `rpi-agent-flow-extension-0-1-0` enabled. Avoid loading another extension that registers `agent_flow` in the same session. Removing the desktop plugin with `rpi-work remove rpi-agent-flow` leaves its global extension available for separate removal.

## Run a review

Open **rpi-agent-flow** in the composer. Load the example or enter a goal, assign roles and select earlier tasks as dependencies. Check the draft before sending it. `plan` previews the work. `run` starts the agents and consumes model usage. The panel currently uses Chinese labels.

![Set tasks and dependencies](screenshots/plan.png)

Use up to eight tasks and six concurrent agents. The default read mode exposes only `read`. Workspace mode inherits the parent tools and approval policy. All workers share the project directory, so assign disjoint files and serialize dependent edits. Each run is limited to 12 turns and 600 seconds per worker. Changes already written survive cancellation. The panel uses session history for reports. Screenshots use example data and a loopback model.

![Compare worker deliveries](screenshots/compare.png)

[Preview 0.13.2](https://github.com/pi-rust/rpi-plugins/releases/tag/rpi-agent-flow-v0.13.2-preview) requires a development desktop and installer supporting the workflow icon and native Agent Flow capabilities. Public WorkrPi 0.1.59 cannot install this preview. Independent worktrees, Git integration and Mess are host features. The plugin TAR does not include the desktop or Mess server. See the [preview guide in Chinese](PREVIEW.md).
