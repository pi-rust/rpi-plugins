# API Checks

[中文](README.md)

Import 0.2.0 on a local WorkrPi build with project file reads, public HTTPS GET and draft insertion. Open API 调试 from the project tree. Use an authorized public, unauthenticated, read-only endpoint. Fill path or query variables such as {{id}}. Check the expanded URL and approve it in the native prompt. Never place credentials in the URL. Clear the form between targets.

Check the HTTP status and up to 12 distinct JSON Pointers against expected JSON values. Empty pointer means root. Reports omit the URL, field, expected value and body. Review before sending. No automatic retry or persistence.

Copy a generated version 1 JSON check into your project. It includes the URL template, status and expected values. Variable inputs and the response are excluded. Review for secrets first. Load a project JSON file up to 32 KiB to replace the form. Loading never sends a request. Editing the URL resets variables. Changing the URL or assertions detaches the file, otherwise its digest is checked again before sending. Test a sample status and body offline to exercise the assertions. The report distinguishes sample checks from HTTP requests.

The host limits requests to public IPv4 domains over standard HTTPS with a 1024-byte URL and a 32 KiB UTF-8 response. No redirects, private addresses, custom headers or writes. Remove through the resource catalog.
