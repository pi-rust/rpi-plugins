# JSON / YAML Toolkit

[中文](README.md)

[Download 0.2.1 preview](https://github.com/pi-rust/rpi-plugins/releases/download/data-toolbox-v0.2.1-preview/data-toolbox-0.2.1.tar) for local projects on WorkrPi 0.1.x starting at 0.1.61. Import the TAR from the installed plugins tab in the resource catalog.

Import the TAR and open JSON / YAML 工具箱 in the project tree. Select formats, paste a document and click 校验并处理 to validate and convert. Inspect JSON Pointer paths or select the output and copy it with the system shortcut.

Select a path or enter a JSON Pointer such as /items/0 to extract a JSON fragment. Escape ~ as ~0 and / as ~1 in each key. Leave the pointer blank for the root. Extraction keeps the original input and output. Quote numbers with leading zeroes and wrap mapping entries in flow sequences in braces.

Supports one JSON-compatible document with string keys. Input is limited to 128 KiB, output to 512 KiB, depth to 48 and nodes to 10000. The panel embeds js-yaml 4.3.0 under MIT and uses its JSON schema. Conversion checks the parsed values, not comment or formatting preservation. Quote identifiers and precise decimals. Anchors, duplicate keys and unsafe numbers are unsupported.

Processing stays in memory. The only permission appends a draft after review. The initial question contains counts and format only. Uninstall from the resource catalog.
