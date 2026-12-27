# @lolkda/dsh-wechat-devtools-mcp

把微信开发者工具内置的 Streamable HTTP MCP 接入 DeepSeek Harness（DSH），并在设置弹窗提供「微信开发者工具 MCP」状态与配置页。

## 功能

- 设置弹窗左侧导航新增「微信开发者工具 MCP」。
- 通过 `@deepseek-ai/dsh-mcp-client` 以 `streamable-http` 直连 `http://127.0.0.1:43418/mcp`，工具按需加载（`on-demand`）。
- 展示 MCP 连接状态、微信开发者工具登录状态与 skill 版本。
- 管理 MCP Token：保存在 DSH 凭据服务 `WECHAT_DEVTOOLS_MCP_TOKEN`，不写入配置、状态文件或日志，并通过 `${credential:WECHAT_DEVTOOLS_MCP_TOKEN}` 注入 `Authorization`。
- 生成并复制 Windows 侧 SSH 反向隧道命令（DSH 主机监听 `43418`）。
- 提示首次在开发者工具中授权 `dsh-mcp-client`、使用前置条件以及 Windows OpenSSH Client 安装命令。
- 不做版本切换：MCP 内置于微信开发者工具，没有独立的上游 npm 版本。

## 前置条件

- 使用 DSH 的 `web` profile（插件不声明 DSH 或 Node 版本范围）。
- 微信开发者工具支持 Skills/MCP：官方要求 Nightly Electron Build `2.02.2607032` 及以上（以「设置 → 安全」中能看到「复制 MCP 配置」为准）。
- 微信开发者工具已登录；项目目录包含有效的 `project.config.json`，`appid` 不能为空或 `touristappid`。
- 微信开发者工具「设置 → 安全 → 服务端口」已开启。
- 从微信开发者工具「设置 → 安全 → 复制 MCP 配置」中取得 `--token` 的值作为 MCP Token；它与「CLI 访问令牌」不是同一个。

## 安装

本项目未发布到 npm，不包含发布 workflow。通过本地 tarball 安装：

```bash
git clone https://github.com/lolkda/dsh-wechat-devtools-mcp.git
cd dsh-wechat-devtools-mcp
npm install
npm pack
dsh plugin --profile web add "file:$PWD/lolkda-dsh-wechat-devtools-mcp-0.1.0.tgz"
```

安装后重启 DSH。

## 使用

1. 打开 DSH 设置 →「微信开发者工具 MCP」，粘贴 MCP Token 并点击「保存 Token」。凭据保存后 DSH 会按凭据更新自动重建 MCP 连接。
2. 在运行微信开发者工具的 Windows 机器上建立 SSH 反向隧道。在设置页填写 DSH 主机 SSH 用户名和「Windows 侧微信开发者工具服务端口」，复制生成的命令，在 PowerShell 中执行并保持窗口常驻。示例：

   ```powershell
   ssh -N -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes -R 43418:127.0.0.1:63824 root@192.168.1.100
   ```

   `63824` 是 Windows 侧开发者工具「设置 → 安全 → 服务端口」显示的端口，`43418` 是 DSH 主机侧默认监听端口。
3. 首次连接时，微信开发者工具会弹出授权请求，请允许 `dsh-mcp-client` 连接；授权一次后自动通过。`dsh-mcp-client` 是 DSH MCP 客户端发送的 clientName。
4. 新建会话后，工具按需加载：先调用 `mcp__wechat_devtools__load_tools`，再使用 `mcp__wechat_devtools__*` 工具。
5. 如果 DSH 主机侧端口需要修改，或 MCP 端点直接在本地可达，在启动 DSH 前设置 `WECHAT_DEVTOOLS_MCP_URL`（例如 `http://127.0.0.1:63824/mcp`），插件与 `mcp-client` 行都会读取它；设置后需重启 DSH。

## Token 与安全

- MCP Token 存于 DSH 凭据服务；`cordis.patch.yml` 只引用 `${credential:WECHAT_DEVTOOLS_MCP_TOKEN}`，不包含密钥。设置页 API 只返回是否配置、来源和是否可写，不返回 Token 值。
- SSH 用户名和 Windows 侧端口是非敏感偏好，保存在浏览器 `localStorage`。
- 设置页路由依赖 DSH connection 的浏览器会话鉴权与 origin 栅栏。

## 状态与故障排查

- **未配置 Token**：在设置页保存从开发者工具复制的 MCP Token。
- **待授权**：在微信开发者工具的授权弹窗中允许 `dsh-mcp-client` 连接。
- **不可达**：确认 SSH 隧道窗口仍在运行、Windows 侧 DevTools 端口填写正确、DSH 主机 `43418` 未被占用。
- **HTTP 401**：MCP Token 无效或已失效，重新复制 MCP 配置并更新 Token。
- **`/mcp` 404**：开发者工具版本过旧（缺少 Skills/MCP），或服务端口不是该端口；升级并重新开启服务端口。
- **登录状态异常**：页面会显示登录用户或「登录已过期」，请在微信开发者工具中重新登录。
- 项目打开失败时检查 `project.config.json` 是否存在，`appid` 是否有效且不是 `touristappid`。

## 开发

```bash
npm install
npm test
npm run pack:check
```

规格见 [docs/specs/wechat-devtools-mcp.md](docs/specs/wechat-devtools-mcp.md)。

## 许可

本包代码使用 MIT。微信开发者工具 MCP 由微信开发者工具内置提供；本插件不包含或修改其代码。实现结构参考本地 `dsh-chrome-devtools-mcp` 项目。
