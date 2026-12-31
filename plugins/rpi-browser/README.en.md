# Page Clippings 0.5.0

Select text in the built-in WorkrPi browser, review it, then copy it or append a quotation to the current draft. Page details and a viewport preview are available separately. Opening the panel makes no page requests. The plugin never sends messages, follows instructions from the page or submits forms.

## Start from a webpage

1. Use standard WorkrPi Desktop `>=0.1.94, <0.2.0` with interactive panels and browser outlets. Review the grants when importing `rpi-browser-0.5.0.tar`. No separate Chromium installation, extension or helper is required.
2. Open a visible HTTP(S) tab in a local session. The toolbar entry 网页摘录 and the page controls 网页工具, 页面信息 and 截图预览 open the same panel. Only the buttons inside the panel request data. The host provides the context action in its page controls and leaves the website's native context menu alone.
3. **Collect a selection.** Highlight visible body text, choose 摘录选区 in the page controls, then click 领取选区 within 30 seconds. The host allows one claim and skips hidden text, form fields and editable regions. Keep the target page active. After failure, expiry or clearing, select the text again and reopen via 摘录选区.
4. **Review and reuse.** Click 复制选区 to copy the returned text. If direct copying is blocked, use ⌘C or Ctrl+C on the selected text. 追加引用到草稿 appends an untrusted-content warning and quoted lines to the existing draft. Review and send it yourself. If the selection was truncated or the quotation would exceed 4096 UTF-8 bytes, you can still copy the preview. Select a shorter passage to append it.
5. **Inspect the page.** 查看信息 shows the title, URL without query or fragment, and readiness at the time of the request. 复制网址 copies just the displayed URL. Hide sensitive content before clicking 截取视口 for a JPEG thumbnail. The preview may include form fields and personal details. It is never attached to the conversation. Each preview reflects its own request time. Clear and reopen the panel after the page changes.

## Local grants and limits

| Independent local grant | Purpose |
| --- | --- |
| `desktop.browser.selection` | Claim once with `{}` after opening via `browser.selection.actions`. General page access and the old Chromium grant do not cover this operation. |
| `desktop.browser.observe` | Request `browser.info` for page details. |
| `desktop.browser.capture` | Request the default visible viewport from `browser.screenshot`. Full-page capture is never requested. |
| `desktop.insertDraft` | Append text to the local session draft on click. |

The plugin requests no general page reading, interaction, navigation, file access, transfer or persistent storage permissions. Page text and titles are treated as untrusted text. Avoid copying secrets or adding sensitive material to drafts. The clipboard and workbench draft can retain content you have copied or appended.

The composer, its footer and the regular inspector tab can open the panel without binding a webpage. After a session, tab or origin change, manual takeover or grant revocation, check permissions and reopen from the target page. A failed request clears panel previews. 清空预览 also discards pending preview results. It cannot undo a draft request already dispatched. Check the draft before trying again if insertion was unconfirmed.

## Compatibility with the custom preview

The plugin retains ID `rpi-browser`, contribution IDs `browser-tools`, `agent`, `composer`, `inspect` and panel ID `agent`. Upgrading replaces the 0.4.0 custom preview under the same ID and requires reviewing new grants. The composer footer now only opens the panel. Standard hosts do not gain `desktop.chromium`, `chromium.*`, a dedicated Chromium process, account management, automation queues or file transfers. Profile data is not migrated.

The original [Chinese preview notes](history/chromium-0.4.0/README.md), [plugin manifest](history/chromium-0.4.0/plugin.json) and [component manifest](history/chromium-0.4.0/panels/component.json) are historical records. The notes include obsolete build commands and development-only features. The history directory is outside the 0.5.0 panel bundle.

## Offline checks

`src/official.html` generates `panels/main.html`. Configure `RPI_WORK` and `NODE_PATH` per the [test guide](../../tests/official/README.md). Run `node tests/official/rpi-browser.cjs` and `WEBKIT=1 node tests/official/rpi-browser.cjs` at the repository root. The tests load the real desktop message bridge and DOM selection filter with simulated native operations and copy results. Actual grants, system clipboard behavior and desktop upgrade require separate verification.
