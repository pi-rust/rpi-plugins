# SSH Diagnostics

[中文](README.md) · [Tests](../../tests/official/README.md)

0.2.0 candidate. Install the TAR in local WorkrPi, review `desktop.insertDraft` and bundled skill `work-ssh-check-v2`. Open the project tree action, review the target, prepare the draft and send it manually. The panel cannot run commands. Results appear in the conversation. Closing clears the form but leaves drafts and history intact.

Provide an approved hostname or IPv4, account and port with a verified known_hosts entry. POSIX OpenSSH, default public keys or local agent required. System, load and disk checks use `uname -sr`, `uptime` and `df -Pk /`. SSH config, forwarding, passwords and interactive prompts are disabled. Connection timeout 8 seconds, overall deadline 20 seconds, output up to 4 KiB and 10 lines. Stop and verify identity independently on failure. No saved hosts.

Use Python 3.11+ with approved read and bash tools at the trusted project root. Inputs and outputs may reach the model. Only use data approved for sharing. Check dependencies, permissions and targets before retrying. The skill is installed globally and may be visible to other projects. Review retained skills in Resources after disabling or removing the panel.

On Linux with systemd, select a single service such as `demo.service`. A fixed `systemctl show` query returns LoadState, ActiveState, SubState and optionally Result. Verify these values individually. No service controls. The loopback test uses OpenSSH and fixture responses. Live systemd validation is pending.

After upgrading from 0.1.0, `work-ssh-check` may remain installed globally. Confirm the draft targets `work-ssh-check-v2`.
