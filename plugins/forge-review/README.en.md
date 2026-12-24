# GitHub and GitLab Review

[中文](README.md) · [Tests](../../tests/official/README.md)

0.2.0 candidate. Install the TAR in local WorkrPi, review `desktop.insertDraft` and bundled skill `work-forge-read-v2`. Open the project tree action, review the target, prepare the draft and send it manually. The panel cannot run commands. Results appear in the conversation. Closing clears the form but leaves drafts and history intact.

Requires authenticated `gh` for github.com or `glab` for gitlab.com on POSIX. Enter an explicit repo and issue, PR or MR number. Issues show title and state. PRs show combined commit status and up to 30 check runs. MRs show a matching head pipeline. Missing results are unknown. Each CLI GET has a 20-second deadline and 1 MiB limit. No review submission or remote changes.

Use Python 3.11+ with approved read and bash tools at the trusted project root. Inputs and outputs may reach the model. Only use data approved for sharing. Check dependencies, permissions and targets before retrying. The skill is installed globally and may be visible to other projects. Review retained skills in Resources after disabling or removing the panel.

Paste a canonical HTTPS link without a query or fragment. Parsing replaces the target and clears the old SHA. Optionally pin a PR or MR to a full 40- or 64-digit head SHA. The skill checks the revision and branches twice and stops on changes. Compare visible and total checks. A mismatched or missing pipeline is unknown. Tests use offline fixtures. Live permissions and rate limits remain unverified.

Response fields follow the [GitHub PR](https://docs.github.com/en/rest/pulls/pulls) · [Check runs](https://docs.github.com/en/rest/checks/runs) · [Commit statuses](https://docs.github.com/en/rest/commits/statuses) · [GitLab MR](https://docs.gitlab.com/api/merge_requests/)

After upgrading from 0.1.0, `work-forge-read` may remain installed globally. Confirm the draft targets `work-forge-read-v2`.
