# Scheduled Tasks

[中文](README.md) · English

Open the project scheduler from the clock icon in WorkrPi's left rail. It appears in a dedicated left column while keeping the current conversation and right inspector available. The panel supports fixed intervals, exact times, and cron expressions, with the latest run result for each job.

## Install and use

The 0.2.4 preview requires WorkrPi 0.1.72 or a later compatible build supporting `sidebar.tabs`. Version 0.2.3 still opens in the right inspector. Creating and running jobs requires `node.jobs.*` on the local node. Import the plugin TAR in **Settings → Integrations → Resource Catalog → Plugins**. Review and grant the job capabilities, select a local project, and open the clock panel.

Create and save a fixed-interval job. You can provide an absolute working directory while editing it. Agent jobs use a disposable temporary directory by default, while command jobs use the current project directory by default. From the details, you can pause, resume, or run it immediately. The panel automatically updates queued or running jobs while their details are open, showing the status, exit code, and output. It follows WorkrPi's light, dark, and custom themes.

Click the clock again or press Esc in the workbench to collapse the left column. Narrow windows may temporarily fold project navigation. The left column hides at 700 pixels or less.

Release acceptance requires captures of the job list, creation form, and run result on a host with full local job support. The node must provide `node.jobs.*` for listing, saving, enabling, running and deleting jobs. [Host interface and acceptance steps](HOST_INTEGRATION.md)

For a command-line scheduler setup and a verified example run, see [rpi-cron](../../crates/rpi-cron/README.en.md).
