# Scheduled Tasks

[中文](README.md) · English

Open the project scheduler from the clock icon in WorkrPi's left rail. It appears in a dedicated left column while keeping the current conversation and right inspector available. The panel supports daily schedules, fixed intervals, exact times, and cron expressions, with run records for each job.

## Install and use

Import the TAR in **Settings → Integrations → Resource Catalog → Plugins**. Review the grants, including the new `node.projects.list` grant in 0.2.5 for registered local project names and paths. Use a local WorkrPi node with `sidebar.tabs` and `node.jobs.*`. Plugin 0.2.9 requires WorkrPi Desktop `>=0.1.94, <0.2.0`. The project dropdown also needs `node.projects.list`. Default and custom directories still work on older job nodes.

1. Select a local project, open the clock panel and create a job.
2. Daily schedules default to 09:00 China time (UTC+08:00). Choose an hour and minute.
3. Select the action and working directory. Agent jobs default to a fresh disposable directory. Commands default to the current project directory. For either type, choose a registered project or enter an existing absolute directory. Selecting a project saves its path and keeps the job in its original project.
4. Enter the prompt or command and save. Open the details to check the next run and directory, run immediately, or pause. Run status and output refresh automatically.

## Task center and reminders

Review the additional `desktop.setUiItems`, `desktop.notify`, `desktop.state.get` and `desktop.state.set` panel grants. The task center shows loaded and enabled schedule counts or the latest observed attempt for the job you inspected. When the panel sees the same queued or running attempt finish, it requests one workbench notice. Reviewing earlier runs does not repeat it. The host may throttle notices. They contain no job titles, instructions or output. You can still manage schedules if publication or reminders fail.

Confirm `background.run`, `background.host.state.get`, `background.host.setUiItems` and `background.host.schedules.summary` separately. Start the project worker from Installed Plugins. Every 15 seconds it checks local counts, the next scheduled time and the latest completed run status, even after the panel closes. Times use UTC. No titles, paths, commands or output are included.

Due reminders check the time last recorded by the panel. Only a confirmed node outcome is shown as a result. Open the clock to run, cancel or edit tasks. Stopping the worker, revoking grants or changing context ends monitoring and leaves scheduling intact.

## Pause, stop, and delete

Review the new local `node.jobs.cancel` permission when upgrading to 0.2.8.

- **Pause schedule** prevents future triggers. A separate indicator shows any queued or active run.
- **Stop this run** cancels only the current attempt and keeps the schedule and records. Enabled schedules can trigger again.
- **Stop and delete** pauses an enabled schedule, requests cancellation, then checks that the attempt has ended before deleting the job and its records. If cancellation fails, the job remains and a paused schedule stays paused. Review and confirm again if another run has started.

Stopping or deleting a job cannot undo actions already performed. Pause the schedule to keep the results without future triggers.

## Finding jobs and results

The panel shows the project that owns the jobs. A job created in project A with project B as its working directory stays in A. Agent jobs use disposable sessions. Open the job details to review results after the session closes.

Nodes with run history keep the latest ten attempts including the current one. Select a timestamp to review status and output. Deleting the job clears its records. Older nodes keep only the latest attempt. An upgrade cannot recover overwritten results. If a fixed interval elapses during a run, updated nodes wait a full interval after the run finishes before starting again.

Click the clock again or press Esc in the workbench to collapse the left column. Narrow windows may temporarily fold project navigation. The left column hides at 700 pixels or less.

Release acceptance requires captures of the job list, creation form, and run result on a host with full local job support. The node must provide `node.jobs.*` for listing, saving, enabling, running and deleting jobs. [Host interface and acceptance steps](HOST_INTEGRATION.md)

For a command-line scheduler setup and a verified example run, see [rpi-cron](../../crates/rpi-cron/README.en.md).
