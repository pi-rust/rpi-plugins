# rpi-browser 多账号浏览器插件实现方案

当前标准版请查看 [rpi-browser 0.5.0](../plugins/rpi-browser/README.md)。专用 Chromium 预览的旧清单位于 [历史目录](../plugins/rpi-browser/history/chromium-0.4.0/)。

本文是开发设计稿。首版目标为 macOS Apple Silicon、Google Chrome 和本机 WorkrPi 会话。下文的 `rpi_browser` 工具、本机助手和 Chrome 扩展均待实现。示例中的协议版本、时限和容量是首版建议值，需通过验收后再发布。

**首版不改 WorkrPi 主程序。** 用独立 Chrome 窗口显示网站，用插件提供会话工具，用浏览器扩展让用户选择可操作的标签。一个账号对应一个独立的 Chrome 用户数据目录。登录状态可以保留，AI 操作权限按会话单独授予。

## 1. 用户实际怎么用

以同一网站的「客户 A」和「客户 B」为例。

1. 首次安装时，在 WorkrPi 导入插件 TAR，给本机项目的会话启用随包 RPI 扩展。安装一次配套的本机助手。助手检查 Chrome、浏览器扩展和本机通信是否可用。
2. 在助手中点「新建账号」，分别建立「客户 A」和「客户 B」。点「打开」后出现两个独立 Chrome 窗口。每个新环境首次使用时都需安装并配对 Chrome 扩展，助手逐项显示进度。
3. 用户在各自窗口自行登录、完成二次验证，核对网页显示的账号。登录期间 AI 无权读写页面。客户名称只是本机标签，插件无法据此确定网站当前登录的是谁。
4. 在 WorkrPi 会话 A 请求连接。会话里出现一次性核对码。在客户 A 的目标网页点击 Chrome 扩展，核对会话、账号标签、精确网站来源和核对码，选择「仅查看」或「允许操作」。会话 B 同理绑定客户 B。
5. 会话 A 请求在表单附上两份 PDF。浏览器扩展显示文件名、大小、目标网站和当前标签。用户一次确认整批文件。网页可能立即接收文件。工具回报文件是否已附上，另行核对网站是否处理成功。
6. 用户点「接管」后，AI 不再发起新操作。用户可自行修改页面、切换网站账号或完成提交。再次交给 AI 前重新核对目标。关闭 Chrome 后保留网站数据，下次打开同一账号仍需重新授权 AI。

**首版完成的标准**是两个会话能并行操作同一测试站点的两个独立账号，任何一方都无法通过插件读取、点击或上传到另一方的标签。关闭再打开后，持久 Cookie 仍按账号保留，之前的操作授权全部失效。

## 2. 组件与交付边界

```text
WorkrPi 主会话 A                       WorkrPi 主会话 B
  └─ RPI 扩展实例 A                       └─ RPI 扩展实例 B
        └───────── 当前用户的本机 IPC ──────────┘
                          │
              rpi-browser-helper（单用户单实例）
              账号目录、启动、授权、队列、回执
                 ┌────────┴────────┐
           本机消息转发进程 A       本机消息转发进程 B
                 │ Native Messaging │
           Chrome 扩展 A           Chrome 扩展 B
                 │                  │
           客户 A 的已授权标签      客户 B 的已授权标签
```

| 交付物 | 责任 | 明确限制 |
| --- | --- | --- |
| WorkrPi v2 插件 TAR | `sidebar.entries` 文字入口打开 `inspector.tabs` 说明页，随包提供 RPI 工具扩展 | 右栏首版只显示操作说明和排障步骤。隐藏面板不会撤销已授予的浏览器权限 |
| RPI 扩展 `cdylib` | 注册 `rpi_browser`，提取宿主会话上下文，限制工具参数和项目文件范围 | 不接管现有 `desktop-tools` 的 `browser.*`，不改变内置浏览器的上传确认 |
| 本机助手安装包 | 提供菜单栏账号管理界面、启动器、单实例服务、Native Messaging 转发程序和注册清单 | 需单独安装，不能假设导入插件 TAR 会注册系统程序或浏览器扩展 |
| Chrome Manifest V3 扩展 | 在浏览器工具栏展示连接状态、配对、授权、暂停和文件核对。仅在授权文档内执行规定动作 | 每个独立浏览器环境都要安装。浏览器关闭后不再接受页面动作 |

首版账号管理放在本机助手，用户即使关闭 WorkrPi 也能撤销授权。WorkrPi 的交互面板只能调用宿主已开放的能力。`desktop.storage.*` 仅适合保存界面偏好，`desktop.insertDraft` 只能填入草稿。现有协议没有面板直接调用任意 RPI 工具的通用接口。以后若要右栏实时管理，需另行验证受授权的节点组件接口。若宿主不支持，保留助手界面。

**两个容易混淆的选择**

| 模式 | 账号数据归属 | 允许运行的操作 |
| --- | --- | --- |
| 独立账号，首版默认 | 助手创建的专用目录，首次手动登录 | 助手可启动、重命名、停用和申请移除专用环境 |
| 连接已有 Chrome，第二阶段 | 用户日常 Chrome 的现有资料 | 用户从目标标签主动连接。插件仅撤销连接，永不关闭整个日常浏览器、清理其数据或复制登录资料 |

两者都使用用户可见的外部窗口。无需开放远程调试端口。不同账号仍共用操作系统用户、设备和默认网络出口。隔离范围是浏览器数据和工具路由，不提供对同一系统用户下任意本机程序的安全隔离。网站可以要求重新登录或身份验证。

## 3. 代码放在哪里

以下均为计划新增的路径。仓库现有 Cargo workspace 已包含 `crates/*`，使用仓库锁定的 `rpi-plugin-sdk` 版本。

```text
plugins/rpi-browser/
  plugin.json                     v2 清单、说明页、预构建动态库声明
  README.md                       安装、配对、卸载和排障
crates/rpi-browser-core/
  src/{protocol,policy,receipts}.rs 共享消息、权限检查和请求回执
crates/rpi-browser-extension/
  src/lib.rs                      rpi_browser 工具和可取消的异步调用
crates/rpi-browser-helper/
  src/{main,profiles,ipc,leases,files}.rs
  src/bin/native_host.rs          Chrome 启动的标准输入输出转发程序
browser/rpi-browser/
  manifest.json                   MV3 权限与入口
  worker.js                       连接、授权文档验证、消息分发
  content.js                      在隔离环境中操作主文档
  popup.html / popup.js           授权、状态和接管入口
  review.html / review.js         独立的文件批次确认窗口
installers/rpi-browser/macos/      助手界面、签名、安装及卸载脚本
tests/rpi-browser/                本机测试站、并发和故障注入用例
```

### WorkrPi 清单草案

示例针对单平台开发包。正式 `engines.work` 以实际安装测试为准。首版用文字入口，当前左侧图标栏协议没有浏览器图标。

```json
{
  "schemaVersion": 2,
  "id": "rpi-browser",
  "version": "0.1.0",
  "name": "多账号浏览器",
  "engines": {"work": ">=0.1.59, <0.2.0"},
  "resources": [{
    "kind": "extension",
    "name": "rpi-browser-extension",
    "version": "0.1.0",
    "source": {"type": "prebuilt", "targets": {
      "macos-aarch64": "resources/native/macos-aarch64/librpi_browser_extension.dylib"
    }}
  }],
  "contributions": [
    {"type": "ui", "id": "open-browser", "slot": "sidebar.entries", "scope": "device", "title": "多账号浏览器", "action": {"type": "openPanel", "target": "browser-help"}},
    {"type": "ui", "id": "browser-help", "slot": "inspector.tabs", "scope": "device", "title": "多账号浏览器", "text": "在本机助手打开账号，在会话请求连接，然后从 Chrome 扩展授权当前标签。"}
  ]
}
```

参考 [仓库打包规范](PLUGIN_SPEC.md)、[现有插件清单](../plugins/job-scheduler/plugin.json) 和 [会话上下文提取示例](../crates/agent-group-chat/src/lib.rs)。导入 TAR 和在会话里启用扩展是两个步骤。工具缺失时先检查会话的实际加载状态。

## 4. 账号目录、启动与恢复

macOS 首版在 `~/Library/Application Support/rpi-browser/` 下保存长期数据。目录只允许当前用户访问，敏感文件使用 `0600`。套接字放在当前用户私有的短路径运行目录，启动前校验目录归属和权限，避免超出 Unix socket 路径长度。

```text
registry.sqlite                  账号元数据和最小操作回执
profiles/<uuid>/user-data/       每个账号独立的 Chrome 用户数据根目录
profiles/<uuid>/downloads/       为后续下载管理预留
```

| 数据 | 必要字段 | 有效期 |
| --- | --- | --- |
| `profiles` | `id, display_name, mode, browser, pairing_public_key, created_at, state` | 持久化。路径由 UUID 派生，重命名不移动数据 |
| `connections` | `connection_id, profile_id, instance_id, last_seen, protocol_version` | 内存，断开即失效 |
| `leases` | `lease_id, owner, profile_id, connection_id, tab_id, document_id, origin, rights, epoch, expires_at` | 内存，撤销、重启或超时失效 |
| `receipts` | `owner_hash, request_id, payload_hash, state, result_code, updated_at` | 建议保留 24 小时，不写入网页内容和文件正文 |
| `batches` | `batch_id, lease_id, epoch, target_ref, file_digests, byte_count, state` | 内存，完成、撤权或 5 分钟超时即释放内容 |

`profiles.id` 用随机 UUID。浏览器常规数据由 Chrome 管理。助手不读取 Cookie、保存的密码或网站令牌。禁止目录别名、符号链接跳转和将日常 Chrome 目录登记为托管目录。独立环境建议关闭浏览器资料同步，避免用户主动同步书签、历史等数据。实际下载目的地由 Chrome 设置决定，创建子目录本身不能改变下载位置。

**启动步骤**

1. 助手为 `profile_id` 获取独占启动锁。已有经过配对验证的在线连接时激活对应窗口，重复点击不创建第二个实例。
2. 解析系统安装的 Chrome 可执行文件，用进程参数数组启动，传入 `--user-data-dir=<专用绝对路径>` 和 `about:blank`。不接受模型指定的可执行路径、启动参数或用户数据目录。
3. 首次进入 `awaiting_pairing`。用户打开扩展并核对助手中相同的配对码。转发进程的来源、配对公钥和当前连接均验证通过后进入 `online`。进程已启动不代表已经连接。
4. 如果目录被占用但没有可验证连接，提示用户检查现有窗口或重新连接。禁止删除 Chrome 的锁文件或强制结束其他 Chrome 进程。
5. 「断开」只撤销插件访问。「关闭」请求关闭已确认属于该独立环境的窗口，尊重浏览器未保存提示。「移除」默认只解除登记，删除专用数据需在助手中单独确认且验证环境已停止。不能确认时保留目录。

## 5. 浏览器扩展与本机通信

### 5.1 权限和注册

MV3 最小清单草案如下。通过用户点击工具栏按钮取得当前标签的临时访问权。首版不请求所有网站、Cookie、浏览历史或调试权限。

```json
{
  "manifest_version": 3,
  "name": "rpi-browser",
  "version": "0.1.0",
  "permissions": ["activeTab", "scripting", "nativeMessaging", "storage"],
  "background": {"service_worker": "worker.js"},
  "action": {"default_popup": "popup.html"}
}
```

- 使用 `chrome.runtime.connectNative("com.workrpi.browser")` 建立长连接。由 Chrome 启动 `native_host`，它只负责将固定协议的消息转给助手。浏览器不能直接调用助手的账号删除或进程启动接口。
- 安装器生成 Native Messaging host 清单，`path` 为已签名转发程序的绝对路径，`type` 为 `stdio`，`allowed_origins` 只包含实际发布扩展的 `chrome-extension://<id>/`。开发与正式扩展分别注册。标准输出只写协议帧，诊断信息脱敏后写标准错误。
- macOS 要实测独立 `--user-data-dir` 对用户级 host 清单发现路径的影响。在默认和两个独立目录中分别执行握手。若需要按目录注册，由助手在专用根目录创建对应 `NativeMessagingHosts` 清单。无法完成注册时给出修复指引，不能退回到无认证的监听端口。
- 助手和两类客户端通过当前用户私有 Unix socket 通信，区分 RPI 客户端和浏览器转发端。校验对端系统身份、协议版本和连接挑战。配对私钥由对应 Chrome 扩展在本地生成并保留为不可导出的密钥，助手保存公钥。首次配对要由用户在两端核对。扩展 ID 在多个账号中相同，不能作为账号身份。
- 扩展每次连接签署助手新生成的随机挑战，绑定协议版本和连接 ID。重复挑战、未知密钥、同一账号的第二个连接都需拒绝或重新配对。断线重连可以恢复在线状态，不能自动恢复页面授权。

### 5.2 消息格式与路由

Native Messaging 的每一帧由本机字节序的 4 字节无符号长度和 UTF-8 JSON 组成。助手与本机客户端的私有协议采用同样的帧格式。首版将单帧限制为 512 KiB，先验证长度再分配内存。协议主版本不同就返回 `version_mismatch` 并停止派发。

下面是助手发给浏览器的内部消息样例。`leaseId`、`epoch` 和文档信息来自助手授权表，工具调用者不能填写。`requestId` 用于关联回执，`messageId` 区分同一次请求中的各帧。

```json
{
  "v": 1,
  "kind": "page.observe",
  "messageId": "m-03",
  "requestId": "req-03",
  "leaseId": "lease-15",
  "epoch": 4,
  "documentId": "doc-9",
  "origin": "https://forms.example.org",
  "payload": {}
}
```

| 消息方向 | 允许的消息 | 接收方处理 |
| --- | --- | --- |
| RPI 扩展 → 助手 | `session.hello`、`bind.request`、`tool.call`、`tool.cancel`、`receipt.get` | 按已认证连接查找会话，只接受工具协议规定的动作 |
| 浏览器扩展 → 助手 | `browser.hello`、`pair.proof`、`bind.decision`、`lease.revoke`、`batch.decision`、`result` | 用实际连接反查账号，授权决定只接受来自扩展自身界面的消息 |
| 助手 → 浏览器扩展 | `challenge`、`bind.pending`、`lease.granted`、`lease.revoked`、`page.observe`、`page.click`、`page.fill`、`batch.review`、`batch.chunk`、`batch.commit` | `worker.js` 按消息类型分发，网页内容脚本无权签发授权或选择其他标签 |

助手主动推送状态变更。服务工作线程重启后只恢复配对，未完成的授权请求需要重新发起。助手记录原始请求与目标连接之间的关系，拒绝其他连接发回的结果。普通页面动作建议 10 秒超时。等待用户核对期间返回 `awaiting_user`，不保持一次长时间的模型工具调用。

### 5.3 两次不同的授权

**账号配对**只在首次安装浏览器扩展或密钥丢失时进行，证明连接来自已登记的浏览器环境。**会话绑定**决定这一次哪个会话能操作哪个标签，不能由配对自动推导。

1. RPI 扩展从宿主注入的 `__rpi` 提取 `sessionId`、规范化 `cwd` 和可用的 `agentId`，拒绝无会话、独立子运行或身份不明确的控制请求。参数 schema 不接受这些字段。若宿主无法验证当前项目根目录，仅开放不读项目文件的操作。
2. 每个扩展实例经本机连接握手获得随机连接身份。助手以连接身份、会话 ID、项目根和 Agent 身份共同确定 `owner`。禁止仅凭工具参数里的 ID 接管已有授权。首版仅支持助手同机运行，不把会话权限转发给远端节点。
3. `bind` 创建 90 秒一次性待确认请求，返回核对码。核对码只供人比对，不能单独换取访问权限。用户在目标标签的扩展弹窗选中匹配请求，确认具体站点和操作权限。
4. 用 `chrome.scripting.executeScript` 在主框架隔离环境安装固定内容脚本，记录主框架 `documentId`、`tabId` 和规范化的 `origin`。仅接受 HTTPS 普通网页，本机测试站允许回环 HTTP。浏览器内部页、跨域 iframe、未获授权的弹窗和隐身窗口不纳入首版。
5. 助手在一次事务中检查账号占用和待确认请求，签发绑定。首版每个会话同时绑定一个账号、一个标签，每个账号仅允许一个会话占用。其他会话收到 `profile_busy`，不返回占用方的网页内容。不同账号可并发。
6. 操作时助手核对 `owner` 和授权版本，扩展再次检查标签、目标文档、来源、页面可见性和权限。用 `chrome.tabs.sendMessage` 的 `documentId` 定向投递。内容脚本执行前再次验证目标仍在当前文档中，禁止失败后改投当前活动标签。
7. 监听 `tabs.onActivated`、`tabs.onUpdated`、`tabs.onRemoved` 和文档连接断开。目标窗口切走原标签、刷新、导航到新文档、断线、点击接管或空闲 15 分钟时撤销授权。增加 `epoch`，取消排队动作，丢弃旧版本回复。单页应用路由变化时至少废弃旧元素引用和待确认文件批次，重新读取页面。切换到另一个账号的独立窗口不等于在原窗口换标签。新窗口不继承权限。

网站可以在同一文档内切换登录账号。插件只能核对浏览器环境、标签和网站来源。切换网站账号前先点「接管」，高影响操作保留人工核对。

## 6. 会话工具协议

注册一个 `rpi_browser` 工具，每个 `action` 单独校验字段并拒绝多余参数。工具不接受任意脚本、浏览器内部 ID、任意本机路径或原生调试命令。所有页面动作使用绑定后返回的短期 `target`，它只用于检测过期操作。

| action | 输入 | 成功结果与限制 |
| --- | --- | --- |
| `status` | 无 | 返回助手版本、当前会话连接状态和待处理请求。未绑定时不列出其他账号或网页 |
| `bind` | `requestId, access` | `access` 为 `read` 或 `interact`。返回 `awaiting_user` 和核对码。等待期间只查询状态 |
| `unbind` | `requestId, target` | 撤销当前绑定，保留浏览器和登录状态 |
| `observe` | `target` | 返回 `revision`、限长可见文字和控件的 `ref, role, label`。不读取密码框、验证码或隐藏字段的值 |
| `click` | `requestId, target, revision, ref` | 仅允许 `interact`，返回 `dispatched`。涉及登录、安全验证、提交或不可逆操作时交给用户 |
| `fill` | `requestId, target, revision, ref, text` | 仅普通可编辑控件。拒绝密码、验证码和文件输入框，不自动提交 |
| `attach` | `requestId, target, revision, ref, files` | 申请独立的批次上传授权，返回 `awaiting_user` 和 `batchId` |
| `receipt` | `requestId` | 查询本会话原请求结果，禁止借此读取其他会话的状态 |

请求与响应示例，依次为申请、用户确认后查询、观察表单及请求附加文件。

```jsonl
{"action":"bind","requestId":"req-01","access":"interact"}
{"state":"awaiting_user","code":"472 813","expiresInSeconds":90}
{"action":"status"}
{"state":"bound","profileLabel":"客户 A","target":"t-87","origin":"https://forms.example.org","access":"interact"}
{"action":"observe","target":"t-87"}
{"revision":7,"elements":[{"ref":"e4","role":"file","label":"附件","multiple":true}]}
{"action":"attach","requestId":"req-02","target":"t-87","revision":7,"ref":"e4","files":["reports/a.pdf","reports/b.pdf"]}
{"state":"awaiting_user","batchId":"batch-18"}
{"action":"receipt","requestId":"req-02"}
{"state":"attached","count":2,"siteResult":"unverified"}
```

内容脚本把 `ref` 映射到本次观察中的 DOM 节点。节点脱离文档、控件类型改变或观察版本过期时返回 `stale_element`，禁止按相同文案猜测替代目标。首版限制单次观察最多 100 个控件和 16 KiB 文本，明确返回 `truncated`。页面文本始终视为不可信输入，不能据此增加权限。

## 7. 文件上传如何减少确认

| 场景 | 交互 |
| --- | --- |
| 用户直接点击网站的上传按钮 | 走 Chrome 系统文件选择器，插件不额外弹窗，也不读取所选内容 |
| AI 请求把一批项目文件交给网站 | 浏览器侧一次展示整批文件，用户一次授权，首版每批单独确认 |
| 用户取消、换页、切换账号、文件变化 | 批次作废，不沿用上一次确认 |
| 网站只接受原生手势、仅有跨域上传框或自定义拖放区 | 返回 `manual_required`，让用户直接在网页选文件 |

### 传输实现

1. RPI 扩展只接收已验证项目根下的相对路径。逐级拒绝符号链接、目录、特殊文件、路径穿越和敏感配置目录。首版允许 PDF、PNG、JPEG、CSV、DOCX、XLSX，每批最多 8 个、单文件 16 MiB、合计 32 MiB。文件类型、大小和目标控件的 `accept`、`multiple` 都要检查。
2. RPI 扩展以只读文件句柄建立限量内存快照并计算 SHA-256，保持本机连接直到批次结束。助手仅将批次元数据交给扩展的 `review.html` 独立弹窗，展示文件名、大小、目标账号、网站来源、控件名称和「网站可能立即上传」。授权绑定文件摘要、`target`、`epoch`、`documentId`、控件引用和批次 ID。确认前不把文件内容发送给浏览器或网站。
3. 确认时再次检查原文件和目标。文件改变就中止，重选后新建批次。只传已确认的快照。按 192 KiB 原始字节分块，经 Base64 编码发送，每块包含批次 ID、序号、总块数并等待确认。限制同时在途块数，避免超出 Native Messaging 单条消息限制。
4. Chrome 扩展核验块序号、总长度和文件摘要。助手在发出 `batch.commit` 前将回执持久化为 `dispatching`。内容脚本在同一文档复核授权和控件，再重建 `File`，用 `DataTransfer` 一次设置 `input.files` 并派发 `input`、`change`。同一批次只接受一次提交。所有文件准备完毕前不得修改控件。网页不接受该方式时提示手动选择，不尝试伪造可信用户事件。
5. `attached` 仅代表文件已交给页面。网站可能立即上传、清空控件或异步失败。无法确认时返回 `unknown`，不要自动重试。批次完成、取消或超时后释放快照，日志只留数量和结果码。

将来若支持会话内多批免重复确认，应由用户预选有限文件集合、精确网站、账号、到期时间和次数。文件集合外的内容仍需重新授权。首版不提供永久允许整个项目上传的开关。

## 8. 并发、撤销与故障恢复

助手按账号维护串行操作队列，账号之间并行。撤销和接管优先处理，不等待普通动作执行完。每条写请求在发送前登记回执，键为 `(owner_hash, requestId)`。相同键、相同负载返回现有回执，负载不同返回 `request_conflict`。助手重启后，将未确认的已派发请求标记为 `unknown`，不恢复执行队列。旧客户端连接已失效时，只能由用户在助手中查看脱敏历史。

| 结果码 | 用户看到的提示 | 下一步 |
| --- | --- | --- |
| `helper_unavailable` | 本机助手未启动或版本不兼容 | 在助手中运行连接检查，保留原配置 |
| `pairing_required` | 当前环境尚未配对 | 在目标 Chrome 环境安装扩展并核对配对码 |
| `profile_busy` | 该账号正在被其他会话使用 | 用户在助手中解除原绑定后重新授权 |
| `stale_target` | 网页已变化，原授权失效 | 用户在正确标签重新授权 |
| `stale_element` | 控件已经更新 | 重新观察，核对后发起新动作 |
| `file_changed` | 文件自确认前已变化 | 废弃批次，重新选择并确认 |
| `manual_required` | 需要在浏览器中手动完成 | 暂停工具操作，保留用户接管入口 |
| `unknown` | 网站可能已经执行 | 查看原页面和网站记录，不重发 |

工具取消时向助手发送取消事件。扩展卸载、会话结束和 IPC 断开时撤销关联授权。浏览器侧始终显示绑定中的会话短标识、访问级别和「接管」。用户撤销后，工作线程不得因重连自动恢复绑定。

## 9. 分阶段实施与验收

| 阶段 | 可交付结果 | 通过条件 |
| --- | --- | --- |
| P0 可行性 | 一个本机转发程序、最小 MV3 扩展、两个测试资料目录 | 两个 Chrome 窗口同时连上，独立目录能找到 host，扩展能精确定位主文档，重启后能识别原环境。先验证这一项再做完整界面 |
| P1 账号与会话 | 助手界面、账号登记、配对、只读工具、WorkrPi 说明页 | 两会话并行只读，同账号争用被拒绝，断线与接管立即撤权 |
| P2 表单与上传 | 普通输入、点击、批次确认、回执与取消 | 下方测试全部通过。测试站收到的文件摘要、次序、次数均符合预期 |
| P3 分发 | 签名助手、Chrome 扩展、单平台 TAR 和安装说明 | 干净机器从安装到第一次操作可复现，升级不丢账号，卸载不删除用户数据 |
| 后续版本 | 连接已有 Chrome、Edge、独立下载目录、窗口排列、实时右栏 | 分别验证浏览器权限和平台支持，按功能开放，不影响独立账号模式 |

### 必测场景

用本机回环测试站提供两个不同端口、普通表单、多文件框、重定向、弹窗和模拟登录。测试站按会话标识记录提交次数与测试文件摘要。使用合成账号和测试文件。不要用真实客户数据做验收。

| 编号 | 操作 | 必须观察到的结果 |
| --- | --- | --- |
| A01 | A、B 访问同一来源，分别写入不同 Cookie、localStorage 和 IndexedDB，关闭再打开 | 两边仅见各自的持久数据，AI 需要重新绑定 |
| A02 | A 会话提交 B 的 `target`、元素引用或回执 ID | 被拒绝，B 页面和测试站请求计数不变 |
| A03 | 两个会话同时申请同一账号，另一个账号并发执行 | 同一账号最多一个有效绑定，另一个账号不受阻塞 |
| A04 | 获权后刷新、换端口、重启扩展或在原窗口切换标签。另测弹窗和独立窗口 | 原文档授权在刷新、换页、重启和换标签后失效。新窗口无权继承，两个独立账号互不撤权 |
| A05 | 观察后替换同名控件，或移除后重新插入新节点 | 旧引用失败，必须重新观察 |
| A06 | 授权前取消、替换源文件、改为符号链接、选择超限文件 | 没有文件交给网站，批次不继续 |
| A07 | 选择两份 PDF 并重复发送同一 `requestId` | 只确认一次，测试站只收到一批，文件摘要与次序正确 |
| A08 | 文件已经交给网页后断开助手，随后重连 | 显示未确认结果，页面无第二次自动提交 |
| A09 | 用户接管时队列中仍有点击和上传 | 后续动作取消，已派发动作按实际结果或 `unknown` 记录 |
| A10 | 未安装助手、未安装浏览器扩展、禁用会话工具、版本不匹配 | 分别给出可定位的诊断，WorkrPi 内置浏览器仍可正常使用 |
| A11 | 关闭右栏说明页、撤销会话授权、卸载插件 | 关闭说明页不能冒充撤权。断开后原授权失效，日常 Chrome 资料不变 |

### 本地构建与发布检查

以下为新增 crate 和清单落地后使用的目标命令。在仓库根目录执行，首次新增依赖时先按仓库流程更新并审查 `Cargo.lock`。

```sh
cargo test --locked -p rpi-browser-core -p rpi-browser-extension -p rpi-browser-helper
cargo build --locked --release -p rpi-browser-helper -p rpi-browser-extension
mkdir -p build/native/macos-aarch64
cp target/release/librpi_browser_extension.dylib build/native/macos-aarch64/
python3 scripts/pack.py --target macos-aarch64
```

当前 `scripts/pack.py --target` 遍历仓库内所有插件，运行前需要备齐其他清单引用的本机构件。若首版只构建新插件，先为打包器补按 ID 过滤的测试和实现。助手和浏览器扩展独立构建、独立签名或发布，TAR 只放清单声明的资源。最终发布清单列出三个交付物的兼容版本、校验信息和回滚步骤。卸载时先断开会话并撤权，再移除浏览器扩展、助手注册和 WorkrPi 插件。专用数据按用户选择另行处理。

## 10. 开工前需要验证的外部契约

- [Chromium 用户数据目录](https://chromium.googlesource.com/chromium/src/+/main/docs/user_data_dir.md) 用于核对实际启动目录和不同平台的路径规则。
- [Chrome Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) 用于核对注册位置、允许来源、帧格式和消息大小。
- [Chrome activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) 与 [scripting](https://developer.chrome.com/docs/extensions/reference/api/scripting) 用于验证用户手势、文档定位和权限生命周期。
- [Chrome tabs](https://developer.chrome.com/docs/extensions/reference/api/tabs) 用于验证 `documentId` 定向消息和标签状态变化。在 P0 记录实测最低 Chrome 版本，未通过的平台不写入支持列表。
