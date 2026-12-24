# Docker Inspector

[中文](README.md) · [Tests](../../tests/official/README.md)

0.2.0 candidate. Install the TAR in local WorkrPi, review `desktop.insertDraft` and bundled skill `work-compose-read-v2`. Open the project tree action, review the target, prepare the draft and send it manually. The panel cannot run commands. Results appear in the conversation. Closing clears the form but leaves drafts and history intact.

Use a local POSIX Docker socket and Compose project name. Match both project and working-directory labels. Status lists up to 50 containers. Select Colima explicitly to use its default profile socket. The local option uses Docker Desktop or the system socket. One-off containers are excluded. Copy the 12-character container ID from status for a specific replica. It is required when the service has several matches. Inspect health, restart count, OOM status and exit code or request 1–100 log lines. Missing health and nonfinal exit codes are null. The script rechecks labels and the full ID.

The panel requests work-compose-read-v2. The previous global resource work-compose-read is retained.

 Only GET, no remote contexts, project scripts or restart. Large responses and requests over 15 seconds fail. Trust the engine and labels. Common secret filtering is incomplete.

Use Python 3.11+ with approved read and bash tools at the trusted project root. Inputs and outputs may reach the model. Only use data approved for sharing. Check dependencies, permissions and targets before retrying. The skill is installed globally and may be visible to other projects. Review retained skills in Resources after disabling or removing the panel.
