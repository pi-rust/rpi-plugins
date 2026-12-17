# Scheduled Tasks

[中文](README.md) · English

Open the project scheduler from the clock icon in WorkrPi's left rail. The panel supports fixed intervals, exact times, and cron expressions, with the latest run result for each job.

## Install and use

Use WorkrPi and a local node with interactive plugin panels and the `node.scheduler.*` capabilities. Import the plugin TAR in **Settings → Integrations → Resource Catalog → Plugins**. Review and grant the six scheduling capabilities, select a local project, and open the clock panel.

Create and save a fixed-interval job. From its details, you can pause, resume, or run it immediately. The 0.2.3 preview automatically updates queued or running jobs while their details are open, showing the status, exit code, and output. The panel also follows the active theme on WorkrPi versions that provide theme updates.

Release acceptance requires captures of the job list, creation form, and run result on a host with full local scheduling support. In the WorkrPi 0.1.39 install check, the clock opened the panel. Refresh reported that the node did not support `node.scheduler.list`, which left New Job disabled. [Host interface and acceptance steps](HOST_INTEGRATION.md)

For a command-line scheduler setup and a verified example run, see [rpi-cron](../../crates/rpi-cron/README.en.md).
