# 微信开发者工具 MCP DSH 插件

## 1. 文档信息

- 文档标识：wechat-devtools-mcp
- 规格状态：草稿
- 最后更新：2026-12-25 06:08 +08:00
- 实现状态：已实现（2026-12-25 06:08 +08:00）
- 验证状态：通过（2026-12-25 06:08 +08:00）
- 当前交接摘要：完成 0.1.0 实现；`npm test` 36 项通过、`npm pack --dry-run` 通过；临时 DSH_HOME profile 安装 tarball 且 `dsh --profile web --dump-config` 显示 Host 与 mcp-client 行；`probeMcpStatus` 对 `127.0.0.1:43418/mcp`（已授权 clientName `dsh-probe`）实测 connected。未改正式 web profile，未做浏览器级视觉验证。
- 关联文档：参考项目（本地）：`/app/project/dsh-chrome-devtools-mcp`

## 2. 目标与范围

### 背景

微信开发者工具内置 Streamable HTTP MCP 服务（`POST /mcp`，需 MCP Token，首次连接需在开发者工具中按 clientName 授权）；实测端点 `http://127.0.0.1:43418/mcp` 暴露 53 个工具。参照本地项目 `/app/project/dsh-chrome-devtools-mcp` 的 DSH profile bundle 结构，需要创建一个面向微信开发者工具 MCP 的 DSH 插件：挂载 MCP 工具，并提供 Token、连接状态和 SSH 隧道命令的设置页。

### 目标

- 在 `/app/project/dsh-wechat-devtools-mcp` 创建本地可安装的 DSH profile bundle（包名 `@lolkda/dsh-wechat-devtools-mcp`）。
- 通过 `@deepseek-ai/dsh-mcp-client` 以 `streamable-http` 直连微信开发者工具 MCP（默认 `http://127.0.0.1:43418/mcp`），`toolLoading: on-demand`。
- 在 DSH 设置弹窗新增「微信开发者工具 MCP」分区，展示连接状态、登录状态、skill 版本，管理 MCP Token，生成 SSH 反向隧道命令，提示首次授权与 Windows OpenSSH Client 安装/启用。
- MCP Token 以 DSH credentials key 存储，并通过 `${credential:...}` 模板注入。
- 提供 README、规格、单元测试和 `npm pack --dry-run` 打包校验。

### 非目标

- 不修改微信开发者工具或其 MCP 服务端，不管理开发者工具的安装、登录和升级。
- 不启动或托管 SSH 进程，只生成并复制隧道命令。
- 不做 MCP 上游版本切换（MCP 内置于开发者工具）。
- 不实际发布到 npm，不创建远程仓库。
- 不包含 `.github/workflows` 的 CI 或发布流程。
- 不修改当前正式 `web` profile。

## 3. 参与深度与委托

- 参与深度：架构与设计
- 局部例外：无
- 需要用户确认：完整设置页范围、直连 Streamable HTTP、只生成并复制 SSH 隧道命令、on-demand 工具加载、Token 存 DSH 凭据服务、本地精简交付。均已确认。
- 模型自主决定：Host/Client 模块拆分、API 路由与字段、状态与缓存实现、UI 样式、默认端口 43418（可配置覆盖）、credentials key 命名、serverName、测试组织与错误文案。
- 当前执行授权：允许在 `/app/project/dsh-wechat-devtools-mcp` 内新建源码、规格、README、测试并执行本机测试和打包校验；可按需创建临时 profile 验证；不修改当前正式 `web` profile，不发布到 npm，不创建远程仓库。

## 4. 行为要求与约束

### R-001：Bundle 挂载与 MCP 直连

- 参与者或触发方：DSH 加载 web profile 的插件配置。
- 前置条件与输入：DSH 版本满足兼容要求；profile 存在 credentials 服务。
- 必须满足的行为：`cordis.patch.yml` 插入 Host/Client 插件行与 `@deepseek-ai/dsh-mcp-client` 行；mcp-client 配置 `serverName` 为 `wechat_devtools`，`transport` 为 `streamable-http`，`url` 默认 `http://127.0.0.1:43418/mcp`（可由 `WECHAT_DEVTOOLS_MCP_URL` 覆盖），`headers` 中 `Authorization` 为 `Bearer ${credential:WECHAT_DEVTOOLS_MCP_TOKEN}`，启用 `expandTemplates` 与 `toolLoading: on-demand`，且 `failOnStartupError: false`。
- 输出或状态变化：MCP 工具以 `mcp__wechat_devtools__<rawName>` 进入 Agent 工具集；按需加载使用 `mcp__wechat_devtools__load_tools`。
- 边界与失败行为：Token 未配置时进入等待凭据状态，不阻塞 DSH 启动；隧道未建立或端点不可达时按 mcp-client 重连策略处理，不自动创建 SSH 隧道；任何失败不得输出 Token。

### R-002：设置页入口与渲染

- 参与者或触发方：用户打开 DSH 设置弹窗并选择「微信开发者工具 MCP」。
- 前置条件与输入：插件已安装并启用，web client 已加载。
- 必须满足的行为：设置弹窗左侧导航出现「微信开发者工具 MCP」，点击后渲染插件设置页；页面初始进入加载状态并请求状态与凭据信息。
- 输出或状态变化：页面显示连接状态、登录状态、skill 版本、Token 配置状态、SSH 隧道命令生成、授权提示和 OpenSSH 指引。
- 边界与失败行为：任一接口失败仍渲染页面并显示可读错误与重试按钮；页面渲染异常由错误边界隔离，不影响其他设置分区。

### R-003：连接与 DevTools 状态探测

- 参与者或触发方：设置页加载或用户点击刷新。
- 前置条件与输入：Host 可读取 credentials 并访问 MCP 端点。
- 必须满足的行为：返回明确状态之一（未配置 Token、不可达、待授权、已连接、错误），不把不可达伪装为已连接；Token 已配置且端点可达时，通过 MCP 调用 `check_wechatide_status` 获取 `loginExpired`、`loginUser`、`skillVersion`、`versionRelation` 等；探测必须有超时，单次失败不影响其他状态项。
- 输出或状态变化：页面显示登录用户、是否过期、skill 版本、skill 版本关系以及不可用原因。
- 边界与失败行为：连接超时、HTTP 401/403、非 JSON 响应、MCP 错误都返回对应错误状态与提示；403 且 `Client authorization pending` 时提示在开发者工具中授权 `dsh-mcp-client`；不重试写入操作。

### R-004：MCP Token 管理

- 参与者或触发方：用户在设置页输入 Token 后保存或清除。
- 前置条件与输入：Host 存在 credentials 服务；Token 输入为表单文本。
- 必须满足的行为：保存前 trim 并拒绝空值；通过 credentials 服务把 Token 写入 `WECHAT_DEVTOOLS_MCP_TOKEN`；清除时调用 unset；状态接口只返回 configured/source/writable 等非敏感信息。
- 输出或状态变化：保存/清除成功后更新凭据状态并提示 mcp-client 连接将随凭据变化自动重建；页面不显示 Token 原文。
- 边界与失败行为：非法或空 Token 拒绝保存且不改变已有状态；凭证服务写入失败返回错误；Token 不出现在 API 响应、HTML、日志或错误信息中。

### R-005：SSH 反向隧道命令生成

- 参与者或触发方：用户在设置页填写 SSH 用户名、DSH 主机和 Windows 侧 DevTools 服务端口，或点击复制。
- 前置条件与输入：页面可获得当前 DSH 页面主机；端口为 1-65535 的整数；用户名可为空。
- 必须满足的行为：生成 `ssh -N -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes -R 43418:127.0.0.1:<端口> <用户>@<主机>`；用户名为空时使用占位符而不是空串；提供复制按钮与复制反馈；说明命令在 Windows PowerShell 中执行并保持窗口常驻。
- 输出或状态变化：用户可复制命令；DSH 侧端口默认 43418，按 `WECHAT_DEVTOOLS_MCP_URL` 中的端口生成（设置页隧道命令随之更新）。
- 边界与失败行为：端口非法时显示校验错误且不生成命令；不执行 ssh，不保存密码或私钥。

### R-006：首次授权与使用前置提示

- 参与者或触发方：用户查看设置页或 README，或在 R-003 返回待授权状态。
- 前置条件与输入：DevTools 已安装并开启服务端口；MCP Token 已从「设置 → 安全 → 复制 MCP 配置」获取。
- 必须满足的行为：页面与 README 说明：需登录开发者工具、项目含有效 appid 与 `project.config.json`、首次连接需在开发者工具弹窗授权 `dsh-mcp-client`、DevTools 版本需满足 MCP/Skills 支持要求；状态为待授权时在页面显示对应提示。
- 输出或状态变化：提示内容可读且可操作。
- 边界与失败行为：不自动修改开发者工具设置，不绕过授权，不伪造成功状态。

### R-007：Windows OpenSSH 指引

- 参与者或触发方：用户在设置页展开 OpenSSH 指引。
- 前置条件与输入：无。
- 必须满足的行为：展示可复制的 OpenSSH Client 检查与安装命令（如 `Get-WindowsCapability -Online | Where-Object Name -like 'OpenSSH.Client*'`、`Add-WindowsCapability -Online -Name OpenSSH.Client~~~~0.0.1.0`），并说明反向隧道只需要 OpenSSH Client。
- 输出或状态变化：命令可复制；不执行命令。
- 边界与失败行为：命令仅为 Windows 指引，不代表在 DSH 主机执行。

### R-008：失败隔离、安全与路由

- 参与者或触发方：任一依赖、网络、输入或页面错误。
- 前置条件与输入：设置页 API 请求；请求体（如适用）。
- 必须满足的行为：Host 半边安装失败或缺失 connection/credentials 时降级对应部分并记录可读日志，不阻止 DSH 启动；设置页路由使用统一 JSON `{ ok: true, ... }` / `{ ok: false, code, error }`；限制请求体大小并拒绝非法 JSON；不执行 shell、不把 Token 写入响应或日志；API 走官方 connection fetch 注册。
- 输出或状态变化：错误响应包含状态码与可读信息；未知路径返回 404。
- 边界与失败行为：单点失败不抛出未处理异常破坏插件树；不将设置页敏感数据暴露给未认证请求（依赖 connection 的鉴权与同源栅栏）。

### 相关约束

- 参考项目 `/app/project/dsh-chrome-devtools-mcp` 的包结构、设置页样式和路由模式作为实现基线。
- 面向 DSH `0.4.0-rc.1` 适配；插件不声明 DSH 或 Node 版本范围，避免宿主升级时被版本声明阻断加载。
- DSH 的 `dsh-mcp-client` 使用 clientInfo `{"name":"dsh-mcp-client","version":"0.0.1"}` 连接 MCP 服务器。
- 微信开发者工具 MCP 的 MCP Token 与 CLI 访问令牌相互独立。

## 5. 关键决定

### D-001：包含完整设置页

- 状态：已确认
- 结论：插件包含「微信开发者工具 MCP」设置页，提供状态、Token 管理、SSH 隧道命令、授权与 OpenSSH 提示；不做版本切换。
- 理由：Token、随机端口、隧道与首次授权是配置中最易出错的环节；版本切换对内置 MCP 不适用。
- 考虑过的备选：仅 MCP 挂载 + README；完整设置页 + 额外功能。
- 未采用原因：用户选择完整设置页；不引入范围外的额外功能。
- 影响范围：R-002、R-003、R-004、R-005、R-006、R-007。

### D-002：DSH 通过原生 mcp-client 直连 Streamable HTTP

- 状态：已确认
- 结论：使用 `@deepseek-ai/dsh-mcp-client` 的 `streamable-http`，不编写 stdio 桥接或 launcher。
- 理由：DSH 已支持 url + headers + credentials 模板 + 重连，减少常驻进程与维护成本。
- 考虑过的备选：stdio 桥接；两者都支持。
- 未采用原因：增加复杂度和额外进程；直连已覆盖所需能力。
- 影响范围：R-001、R-003、R-008。

### D-003：SSH 隧道只生成并复制命令

- 状态：已确认
- 结论：设置页只生成并复制 `ssh -N ... -R 43418:127.0.0.1:<端口> <user>@<host>`，不启动或托管 SSH 进程。
- 理由：与参考项目一致；避免在 DSH 主机保存 Windows SSH 凭据。
- 考虑过的备选：DSH 托管 SSH 进程；两者都做。
- 未采用原因：需要管理凭据和进程生命周期，超出本次范围。
- 影响范围：R-005、R-007。

### D-004：MCP 工具使用 on-demand 加载

- 状态：已确认
- 结论：`toolLoading: on-demand`；工具在 Agent 调用 `mcp__wechat_devtools__load_tools` 后加载。
- 理由：53 个工具定义较大，eager 会显著增加每轮请求上下文；on-demand 仅在系统提示放目录。
- 考虑过的备选：eager；可配置默认 on-demand。
- 未采用原因：用户选择 on-demand；暂不增加配置开关。
- 影响范围：R-001。

### D-005：MCP Token 存 DSH 凭据服务

- 状态：已确认
- 结论：使用 credentials key `WECHAT_DEVTOOLS_MCP_TOKEN`；patch 用 `${credential:WECHAT_DEVTOOLS_MCP_TOKEN}` 模板注入；设置页只展示配置状态。
- 理由：Token 属于机密，DSH 凭据服务避免明文写入配置、状态文件和日志。
- 考虑过的备选：插件 `state.json` 明文存储。
- 未采用原因：泄漏风险高，且 DSH 已有标准凭据机制。
- 影响范围：R-001、R-004、R-008。

### D-006：本地精简交付

- 状态：已确认
- 结论：项目包含源码、README、规格、测试与打包校验；不包含 CI/发布 workflow，不实际发布，不创建远程仓库。
- 理由：用户当前需要本地可用的 DSH 项目，发布与远程仓库不在本次范围。
- 考虑过的备选：对齐参考项目的 CI/发布 workflow。
- 未采用原因：用户选择本地精简。
- 影响范围：交付范围与非目标。

### D-007：默认项目结构与运行参数

- 状态：委托范围内决定
- 结论：项目目录 `/app/project/dsh-wechat-devtools-mcp`，包名 `@lolkda/dsh-wechat-devtools-mcp`；默认 DSH 侧隧道端口 43418（可用 `WECHAT_DEVTOOLS_MCP_URL` 覆盖）；serverName `wechat_devtools`；credentials key `WECHAT_DEVTOOLS_MCP_TOKEN`；无上游版本切换；不新增 SSH 进程管理。
- 理由：沿用参考项目结构和用户当前已跑通的端口。
- 考虑过的备选：使用其他端口/包名或动态选择端口。
- 未采用原因：当前 43418 已可用且可覆盖；其他命名无额外收益。
- 影响范围：R-001、R-005、R-006。

## 6. 验收标准

### AC-001：Bundle 配置与 MCP 挂载

- 对应规则：R-001
- 前置条件：项目依赖安装完成，DSH 版本在兼容区间。
- 操作或输入：检查 `cordis.patch.yml` 与 `package.json` 的 bundle 声明，并执行配置解析测试。
- 预期结果：包含 Host 插件行与 `@deepseek-ai/dsh-mcp-client` 行；serverName `wechat_devtools`、transport `streamable-http`、url 默认指向 `127.0.0.1:43418/mcp`、Authorization 使用 `${credential:WECHAT_DEVTOOLS_MCP_TOKEN}` 模板、`expandTemplates: true`、`toolLoading: on-demand`、`failOnStartupError: false`。
- 验证状态：通过（2026-12-25 06:08 +08:00）
- 验证证据：`test/package.test.mjs` 解析 `cordis.patch.yml` 与 `package.json` 通过；`npm pack --dry-run` 通过；临时 DSH_HOME 安装 tarball 后 `dsh --profile web --dump-config` 退出码 0，包含 Host 行、mcp-client 行及 serverName/transport/url/Authorization/toolLoading 配置。

### AC-002：设置页入口与渲染降级

- 对应规则：R-002
- 前置条件：Client bundle 可加载，存在 `settings.section` 插槽。
- 操作或输入：在源码/测试中加载客户端模块；模拟状态接口失败或返回错误。
- 预期结果：注册 id 为 `dsh-wechat-devtools-mcp`、label 为「微信开发者工具 MCP」的设置分区；接口失败时仍能渲染页面并显示错误与重试，不抛出未处理异常。
- 验证状态：通过（2026-12-25 06:08 +08:00）
- 验证证据：`test/client.test.mjs` 实际加载 `client/client.js`，验证 `settings.section` 注册 id/label/order、样式注入、ErrorBoundary 降级，以及失败态 alert/重试与已连接态的 stub React 渲染；`node --check client/client.js` 通过。未在运行中的 DSH Web 设置页做浏览器级视觉验证。

### AC-003：状态探测结果分类

- 对应规则：R-003
- 前置条件：Host 状态路由可用。
- 操作或输入：分别模拟未配置 Token、端点不可达/超时、401、403 authorization pending、正常响应（含 loginUser 与 skillVersion）。
- 预期结果：返回对应状态和可读提示；403 pending 提示授权 `dsh-mcp-client`；正常响应展示登录用户、loginExpired、skillVersion；单次失败不导致路由崩溃。
- 验证状态：通过（2026-12-25 06:08 +08:00）
- 验证证据：`test/mcp-status.test.mjs` 分类测试与 `test/routes.test.mjs` 路由测试通过；本机 `probeMcpStatus` 对 `http://127.0.0.1:43418/mcp`（clientName `dsh-probe`）实测返回 connected、loginExpired=false、nickName=あの花 -、skillVersion=0.3.16。

### AC-004：Token 保存与清除

- 对应规则：R-004
- 前置条件：credentials 服务可用；测试替身可记录调用。
- 操作或输入：提交前后带空格的 Token、空 Token、清除操作。
- 预期结果：合法 Token 经 trim 后写入 `WECHAT_DEVTOOLS_MCP_TOKEN`；空值被拒绝且不改状态；清除调用 unset；状态接口返回 configured 等信息且任何响应和日志均不含 Token 原文。
- 验证状态：通过（2026-12-25 06:08 +08:00）
- 验证证据：`test/credentials.test.mjs` 与 `test/routes.test.mjs` 使用测试替身验证保存、查询、清除、非法输入拒绝与响应不含 Token；未对正式凭据服务执行写入。

### AC-005：SSH 隧道命令生成

- 对应规则：R-005
- 前置条件：隧道生成模块可用。
- 操作或输入：输入用户名 `root`、主机 `192.168.1.100`、端口 `63824`；空用户名；端口 `0` / `70000` / `abc`。
- 预期结果：合法输入生成 `ssh -N -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes -R 43418:127.0.0.1:63824 root@192.168.1.100`；空用户名使用占位符；非法端口返回校验错误且不生成命令。
- 验证状态：通过（2026-12-25 06:08 +08:00）
- 验证证据：`test/tunnel.test.mjs` 通过，覆盖命令生成、占位符、非默认 SSH 端口、端口与危险输入校验；`test/routes.test.mjs` 验证 `/tunnel` 默认端口与端点端口 5000 的返回。

### AC-006：授权与前置提示

- 对应规则：R-006
- 前置条件：设置页渲染或 README 可读。
- 操作或输入：检查页面文案与 README；模拟状态接口返回 `authorization_pending`。
- 预期结果：包含「登录开发者工具」「有效 appid / project.config.json」「在开发者工具中授权 `dsh-mcp-client`」「开启服务端口」等提示；待授权状态显示对应提示；不声称可自动绕过授权。
- 验证状态：通过（2026-12-25 06:08 +08:00）
- 验证证据：`test/client.test.mjs` 检查页面文案，`test/package.test.mjs` 检查 README 前置条件与授权文案，`test/mcp-status.test.mjs` 验证 403 pending 提示包含 `dsh-mcp-client` 与授权说明。

### AC-007：OpenSSH 指引

- 对应规则：R-007
- 前置条件：设置页渲染。
- 操作或输入：检查 OpenSSH 指引内容与复制按钮。
- 预期结果：包含 OpenSSH Client 检查与安装命令与「反向隧道只需要 Client」说明；命令可复制且不被执行。
- 验证状态：通过（2026-12-25 06:08 +08:00）
- 验证证据：`test/client.test.mjs` 验证 OpenSSH Client 指引与复制按钮相关文案存在于客户端；`test/tunnel.test.mjs` 验证 `windowsClient` 命令组与不包含 Server 命令。

### AC-008：失败隔离与路由约束

- 对应规则：R-008
- 前置条件：Host 路由可调用；connection 服务缺失场景可模拟。
- 操作或输入：请求未知路径、非法 JSON、超大请求体；模拟缺失 connection 或 credentials；检查错误响应与日志。
- 预期结果：未知路径 404；非法 JSON 400；超大请求体 413；缺失依赖时安装降级且不抛出未处理异常；响应统一使用 `{ ok: ... }` 结构且不含 Token。
- 验证状态：通过（2026-12-25 06:08 +08:00）
- 验证证据：`test/routes.test.mjs` 覆盖 404/400/413/405/503、凭据失败降级与响应无 Token；`test/host.test.mjs` 覆盖 connection 缺失与注册失败时降级不抛错。

## 7. 未决问题与假设

### Q-001：DSH profile 具备 credentials 服务

- 类型：暂用假设
- 内容：目标 web profile 存在 `credentials` 服务以支持 Token 存储与模板解析。
- 影响范围：R-001、R-004、R-008。
- 是否阻塞：否；当前运行环境已通过 `cordis_inspect` 确认存在 `credentials` 服务，临时 profile 的 `--dump-config` 也包含 `@deepseek-ai/dsh-credentials-local` 行；其他 profile 安装时需满足该前提。
- 决定或验证方式：已在临时 profile 验证凭据服务存在；若缺失，设置页降级显示 `credentials_unavailable`。

### Q-002：MCP 端点与隧道端口默认值

- 类型：暂用假设
- 内容：默认 DSH 侧隧道端口为 43418，对应 `http://127.0.0.1:43418/mcp`；Windows 侧 DevTools 服务端口由用户在设置页填写并用于生成 `-R 43418:127.0.0.1:<端口>`。
- 影响范围：R-001、R-005。
- 是否阻塞：否。
- 决定或验证方式：已实现 `WECHAT_DEVTOOLS_MCP_URL` 覆盖；若 DSH 侧端口在安装环境被占用，启动 DSH 前设置该变量为包含新端口的本机端点；`mcp-client` 与设置页隧道命令都会使用该端口（路由测试验证 5000 端口解析）。README 记录该方式。

### Q-003：首次连接授权表现

- 类型：暂用假设
- 内容：DSH 的 `dsh-mcp-client` 以 `clientName=dsh-mcp-client` 连接，首次连接时微信开发者工具会弹出授权请求。
- 影响范围：R-003、R-006。
- 是否阻塞：否；名称来自 dsh-mcp-client 源码的 clientInfo 定义；本轮实测授权使用的是已授权的 `dsh-probe`，未触发 `dsh-mcp-client` 的首次授权弹窗。
- 决定或验证方式：正式安装后首次连接时确认授权弹窗显示 `dsh-mcp-client`；若上游改动，更新提示文案。

## 8. 技术设计

### 8.1 模块与职责

- `cordis.patch.yml`：插入 Host/Client 插件行（`@lolkda/dsh-wechat-devtools-mcp`）与 `@deepseek-ai/dsh-mcp-client` 行；配置 MCP serverName、streamable-http URL、credentials 模板 header、`expandTemplates`、`toolLoading: on-demand`。
- `lib/index.js`：Host 入口；在 connection、webServer、credentials 可用时注册设置页 API；依赖缺失时降级并返回可读日志。
- `lib/routes.js`：注册 `/api/dsh-wechat-devtools-mcp/status`、`/api/dsh-wechat-devtools-mcp/token`、`/api/dsh-wechat-devtools-mcp/token/clear`、`/api/dsh-wechat-devtools-mcp/tunnel` 等路由；统一 JSON 响应与请求体限制；路由方法仅使用 DSH `connection.fetch` 支持的 `GET`/`POST`。
- `lib/credentials.js`：封装 `WECHAT_DEVTOOLS_MCP_TOKEN` 的 describe/set/unset，使用 `ctx.credentials`；不返回明文。
- `lib/mcp-status.js`：以 fetch 实现轻量 MCP Streamable HTTP 客户端：initialize → notifications/initialized → `tools/call check_wechatide_status`，解析 SSE/JSON，处理会话 id，带超时与错误分类。
- `lib/tunnel.js`：校验端口与用户名，生成 SSH 命令与默认主机；不执行命令。
- `client/client.js`：DSH Client 设置分区；注册 `settings.section`，使用 DSH 设计 token 的样式；各数据源独立错误与重试。
- `test/*.test.mjs`：使用 Node 内置测试运行器覆盖配置、路由、凭据、隧道、状态分类与客户端语法/结构。

### 8.2 主要交互

- 浏览器 → Host API（同源、依赖 connection 鉴权）读取凭据状态、更新 Token、读取/生成隧道命令。
- Host → DSH credentials：读取/写入/清除 Token；状态接口返回非敏感信息。
- Host → MCP 端点（经用户建立的 SSH 隧道或本机直接可达）：使用 Token 调用 `check_wechatide_status` 获取状态。
- DSH mcp-client → MCP 端点：使用凭据模板注入 Authorization，直接建立 Streamable HTTP 会话；凭据变化由 DSH 触发连接重建。

### 8.3 存储与安全

- 唯一秘密是 MCP Token，存于 DSH 凭据服务的 key `WECHAT_DEVTOOLS_MCP_TOKEN`；不写入插件状态文件、配置或日志。
- 非敏感 UI 偏好（SSH 用户名、Windows 侧服务端口）保存在浏览器 `localStorage`。
- 不执行 shell 命令；不生成或保存 SSH 私钥/密码。
- 路由依赖 DSH connection 的 origin fence 与浏览器会话鉴权。

### 8.4 已知限制

- DSH 侧隧道端口默认 43418；修改时在启动 DSH 前设置 `WECHAT_DEVTOOLS_MCP_URL`（包含新端口），`mcp-client` 与设置页隧道命令会使用该地址；若 `/tunnel` 接口不可用，设置页回退显示 43418。
- 首次连接需人工在开发者工具中授权 `dsh-mcp-client`；插件不会自动批准或绕过。
- MCP 内置在开发者工具中，不提供版本切换；DevTools 版本需满足 MCP/Skills 支持要求。
- 单实例 mcp-client；不管理多个 DevTools 实例。
