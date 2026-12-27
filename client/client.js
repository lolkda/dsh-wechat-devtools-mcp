/**
 * Browser half: the "微信开发者工具 MCP" settings section.
 *
 * It deliberately uses plain React elements and DSH design tokens instead of
 * importing a UI primitives package. Every data source keeps rendering when
 * another endpoint is down, so status or tunnel failures never block token
 * management or navigation.
 */

window.__ModuleLoader__.load({
  id: '@lolkda/dsh-wechat-devtools-mcp',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useState } = React

    const ROUTE = '/api/dsh-wechat-devtools-mcp'
    const SECTION_ORDER = 65
    const STYLE_ID = 'dsh-wechat-devtools-mcp'
    const SSH_USER_KEY = 'dsh-wechat-devtools-mcp.ssh-user'
    const DEVTOOLS_PORT_KEY = 'dsh-wechat-devtools-mcp.devtools-port'
    const REMOTE_PORT = 43418
    const DEFAULT_CLIENT_NAME = 'dsh-mcp-client'
    const LABEL = '微信开发者工具 MCP'

    const FALLBACK_WINDOWS_CLIENT = [
      { label: '检查 OpenSSH Client', command: "Get-WindowsCapability -Online | Where-Object Name -like 'OpenSSH.Client*'" },
      { label: '安装 OpenSSH Client', command: 'Add-WindowsCapability -Online -Name OpenSSH.Client~~~~0.0.1.0' },
    ]

    function errorMessage(error) {
      if (!error) return '未知错误'
      if (error.name === 'AbortError') return ''
      return error instanceof Error ? error.message : String(error)
    }

    async function request(path, { signal, method = 'GET', body } = {}) {
      const response = await fetch(`${ROUTE}${path}`, {
        method,
        credentials: 'same-origin',
        headers: body === undefined ? undefined : { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      })
      const payload = await response.json().catch(() => null)
      if (!payload) {
        if (response.status === 401) throw new Error('浏览器会话未认证（HTTP 401），请刷新页面后重试')
        if (response.status === 403) throw new Error('宿主拒绝了请求（HTTP 403），请使用 DSH 启动时给出的地址访问')
        throw new Error(`接口返回了非 JSON 响应（HTTP ${response.status}）`)
      }
      if (!response.ok || payload.ok === false) throw new Error(payload.error || `请求失败（HTTP ${response.status}）`)
      return payload
    }

    function injectStyle() {
      const existing = document.getElementById(STYLE_ID)
      if (existing) return null
      const tag = document.createElement('style')
      tag.id = STYLE_ID
      tag.textContent = CSS
      document.head.appendChild(tag)
      return tag
    }

    function formatTime(value) {
      if (!value) return '—'
      const date = new Date(value)
      return Number.isFinite(date.getTime()) ? date.toLocaleString() : value
    }

    function sourceLabel(source) {
      if (!source) return '—'
      if (source === 'stored' || source === 'store' || source === 'local') return 'DSH 凭据存储'
      if (source === 'env' || source === 'environment') return '环境变量'
      return source
    }

    function relationLabel(relation) {
      if (!relation) return ''
      if (relation === 'equal') return '一致'
      if (relation === 'skip_check') return '未校验'
      return relation
    }

    function parsePort(value) {
      const text = typeof value === 'string' ? value.trim() : ''
      if (!/^\d+$/.test(text)) return null
      const port = Number(text)
      return Number.isSafeInteger(port) && port >= 1 && port <= 65535 ? port : null
    }

    function badgeOf(status) {
      if (!status) return { tone: 'muted', text: '未知' }
      const mcp = status.mcp || {}
      if (mcp.state === 'connected') {
        return mcp.loginExpired
          ? { tone: 'warn', text: '已连接 · 登录过期' }
          : { tone: 'ok', text: '已连接' }
      }
      if (mcp.state === 'authorization_pending') return { tone: 'warn', text: '待授权' }
      if (mcp.state === 'token_missing') return { tone: 'bad', text: '未配置 Token' }
      if (mcp.state === 'unreachable') return { tone: 'bad', text: '不可达' }
      if (mcp.state === 'unauthorized') return { tone: 'bad', text: 'Token 无效' }
      if (mcp.state === 'credentials_unavailable') return { tone: 'bad', text: '凭据服务不可用' }
      return { tone: 'bad', text: '异常' }
    }

    function loginLabel(status) {
      const mcp = status?.mcp
      if (!mcp || !status?.credential?.configured) return { text: '—', tone: 'muted' }
      if (mcp.state !== 'connected') return { text: '—', tone: 'muted' }
      if (mcp.loginExpired) return { text: '登录已过期，请在开发者工具重新登录', tone: 'bad' }
      if (mcp.loginUser?.nickName) return { text: `已登录：${mcp.loginUser.nickName}`, tone: 'ok' }
      return { text: '已登录', tone: 'ok' }
    }

    function skillLabel(status) {
      const mcp = status?.mcp
      if (!mcp?.skillVersion) return '—'
      const relation = relationLabel(mcp.versionRelation)
      return relation ? `${mcp.skillVersion}（${relation}）` : mcp.skillVersion
    }

    function statusNotice(status) {
      const mcp = status?.mcp
      if (!mcp) return ''
      if (mcp.hint) return mcp.hint
      if (mcp.state === 'token_missing') {
        return '请在下方「MCP Token」中保存从微信开发者工具复制的 Token。'
      }
      if (mcp.state === 'unreachable') {
        return '请确认 Windows 侧的 SSH 反向隧道已建立，再点击刷新。'
      }
      if (mcp.state === 'authorization_pending') {
        return `请在微信开发者工具中查看授权弹窗并允许 ${DEFAULT_CLIENT_NAME} 连接；首次连接需要授权，之后自动通过。`
      }
      if (mcp.state === 'unauthorized') {
        return '请在微信开发者工具「设置 → 安全」重新复制 MCP 配置，并在下方更新 Token。'
      }
      if (mcp.state === 'credentials_unavailable') {
        return '当前 DSH profile 缺少 credentials 服务，无法读取或保存 Token。'
      }
      return ''
    }

    class Boundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }

      static getDerivedStateFromError(error) {
        return { error }
      }

      render() {
        if (this.state.error) {
          return h('div', { className: 'dswx-error', role: 'alert' }, `设置页渲染失败：${errorMessage(this.state.error)}`)
        }
        return this.props.children
      }
    }

    function Row({ label, children, tone }) {
      return h('div', { className: 'dswx-row' },
        h('span', { className: 'dswx-row-label' }, label),
        h('span', { className: tone ? `dswx-row-value dswx-tone-${tone}` : 'dswx-row-value' }, children),
      )
    }

    function Commands({ title, items, prefix, copied, onCopy }) {
      return h('div', { className: 'dswx-commands' },
        h('h4', { className: 'dswx-subhead' }, title),
        items.map((item, index) => {
          const key = `${prefix}-${index}`
          return h('div', { className: 'dswx-command', key },
            h('div', { className: 'dswx-command-head' },
              h('span', null, item.label),
              h('button', {
                type: 'button',
                className: 'dswx-button dswx-button--ghost',
                onClick: () => onCopy(item.command, key),
              }, copied === key ? '已复制' : '复制'),
            ),
            h('pre', { className: 'dswx-code' }, item.command),
          )
        }),
      )
    }

    function WechatDevtoolsSection() {
      const [status, setStatus] = useState(null)
      const [tunnel, setTunnel] = useState(null)
      const [loading, setLoading] = useState(true)
      const [refreshing, setRefreshing] = useState(false)
      const [error, setError] = useState('')
      const [tokenInput, setTokenInput] = useState('')
      const [savingToken, setSavingToken] = useState(false)
      const [tokenError, setTokenError] = useState('')
      const [tokenNotice, setTokenNotice] = useState('')
      const [copied, setCopied] = useState('')
      const [sshUser, setSshUser] = useState(() => {
        try {
          return localStorage.getItem(SSH_USER_KEY) || ''
        } catch {
          return ''
        }
      })
      const [devtoolsPort, setDevtoolsPort] = useState(() => {
        try {
          return localStorage.getItem(DEVTOOLS_PORT_KEY) || ''
        } catch {
          return ''
        }
      })

      useEffect(() => {
        const controller = new AbortController()
        let cancelled = false
        async function load() {
          setLoading(true)
          const results = await Promise.allSettled([
            request('/status', { signal: controller.signal }),
            request('/tunnel', { signal: controller.signal }),
          ])
          if (cancelled) return
          const [statusResult, tunnelResult] = results
          if (statusResult.status === 'fulfilled') {
            setStatus(statusResult.value)
            setError('')
          } else {
            const message = errorMessage(statusResult.reason)
            if (message) setError(message)
          }
          if (tunnelResult.status === 'fulfilled') setTunnel(tunnelResult.value)
          setLoading(false)
        }
        void load()
        return () => {
          cancelled = true
          controller.abort()
        }
      }, [])

      useEffect(() => {
        try {
          localStorage.setItem(SSH_USER_KEY, sshUser)
        } catch {
          // Private browsing may reject localStorage; the command still works.
        }
      }, [sshUser])

      useEffect(() => {
        try {
          localStorage.setItem(DEVTOOLS_PORT_KEY, devtoolsPort)
        } catch {
          // Private browsing may reject localStorage; the command still works.
        }
      }, [devtoolsPort])

      useEffect(() => {
        if (!copied) return undefined
        const timer = setTimeout(() => setCopied(''), 1800)
        return () => clearTimeout(timer)
      }, [copied])

      const refreshStatus = useCallback(async () => {
        setRefreshing(true)
        try {
          const data = await request('/status')
          setStatus(data)
          setError('')
        } catch (failure) {
          setError(errorMessage(failure))
        } finally {
          setRefreshing(false)
        }
      }, [])

      const submitToken = useCallback(async () => {
        const value = tokenInput.trim()
        if (!value) {
          setTokenError('请输入 MCP Token')
          return
        }
        setSavingToken(true)
        setTokenError('')
        setTokenNotice('')
        try {
          const data = await request('/token', { method: 'POST', body: { token: value } })
          setStatus((current) => current ? { ...current, credential: data.credential } : current)
          setTokenInput('')
          setTokenNotice(data.message || 'Token 已保存；MCP 连接会随凭据更新自动重建。')
          await refreshStatus()
        } catch (failure) {
          setTokenError(errorMessage(failure))
        } finally {
          setSavingToken(false)
        }
      }, [refreshStatus, tokenInput])

      const clearStoredToken = useCallback(async () => {
        setSavingToken(true)
        setTokenError('')
        setTokenNotice('')
        try {
          const data = await request('/token/clear', { method: 'POST' })
          setStatus((current) => current ? { ...current, credential: data.credential } : current)
          setTokenNotice(data.message || 'Token 已清除。')
          await refreshStatus()
        } catch (failure) {
          setTokenError(errorMessage(failure))
        } finally {
          setSavingToken(false)
        }
      }, [refreshStatus])

      const copyText = useCallback(async (text, key) => {
        try {
          await navigator.clipboard.writeText(text)
          setCopied(key)
          return
        } catch {
          // Fall through to the textarea fallback.
        }
        try {
          const area = document.createElement('textarea')
          area.value = text
          area.setAttribute('readonly', 'readonly')
          area.style.position = 'fixed'
          area.style.opacity = '0'
          document.body.appendChild(area)
          area.select()
          const ok = document.execCommand('copy')
          area.remove()
          if (ok) setCopied(key)
          else setError('复制失败，请手动选择命令文本')
        } catch {
          setError('复制失败，请手动选择命令文本')
        }
      }, [])

      const credential = status?.credential || null
      const mcp = status?.mcp || null
      const pageHost = typeof window !== 'undefined' ? window.location.hostname : ''
      const tunnelHost = pageHost && !['localhost', '127.0.0.1', '::1'].includes(pageHost)
        ? pageHost
        : tunnel?.host || pageHost || '127.0.0.1'
      const sshPort = tunnel?.sshPort ?? 22
      const remotePort = tunnel?.remotePort ?? REMOTE_PORT
      const port = parsePort(devtoolsPort)
      const sshAccount = sshUser.trim() || '<user>'
      const portArgument = sshPort === 22 ? '' : ` -p ${sshPort}`
      const sshCommand = port === null
        ? ''
        : `ssh -N -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes${portArgument} -R ${remotePort}:127.0.0.1:${port} ${sshAccount}@${tunnelHost}`
      const sshPreview = port === null
        ? `ssh -N -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes${portArgument} -R ${remotePort}:127.0.0.1:<端口> ${sshAccount}@${tunnelHost}`
        : sshCommand
      const windowsClient = tunnel?.windowsClient ?? FALLBACK_WINDOWS_CLIENT
      const badge = badgeOf(status)
      const login = loginLabel(status)
      const notice = statusNotice(status)
      const mcpError = mcp?.state === 'authorization_pending' ? '' : (mcp?.error || '')
      const pageError = error || mcpError

      if (loading) {
        return h('section', { className: 'dswx-section' },
          h('h2', { className: 'dswx-title' }, LABEL),
          h('p', { className: 'dswx-hint' }, '正在读取 MCP 状态…'),
        )
      }

      return h('section', { className: 'dswx-section' },
        h('header', { className: 'dswx-header' },
          h('div', null,
            h('h2', { className: 'dswx-title' }, LABEL),
            h('p', { className: 'dswx-subtitle' }, 'MCP 连接、开发者工具登录状态、Token 与 SSH 隧道。'),
          ),
          h('span', { className: `dswx-badge dswx-badge--${badge.tone}` }, badge.text),
        ),

        pageError ? h('div', { className: 'dswx-error', role: 'alert' },
          h('span', null, pageError),
          h('button', { type: 'button', className: 'dswx-button dswx-button--ghost', onClick: refreshStatus }, '重试'),
        ) : null,

        h('div', { className: 'dswx-card' },
          h('div', { className: 'dswx-card-head' },
            h('h3', null, '连接状态'),
            h('button', { type: 'button', className: 'dswx-button dswx-button--ghost', onClick: refreshStatus, disabled: refreshing }, refreshing ? '刷新中…' : '刷新'),
          ),
          h('div', { className: 'dswx-grid' },
            h(Row, { label: 'MCP 状态', tone: badge.tone === 'ok' ? 'ok' : badge.tone === 'warn' ? 'muted' : 'bad' }, badge.text),
            h(Row, { label: 'MCP 端点' }, mcp?.endpoint || `http://127.0.0.1:${remotePort}/mcp`),
            h(Row, { label: 'Token', tone: credential?.configured ? 'ok' : 'muted' },
              credential?.configured ? `已配置（${sourceLabel(credential.source)}）` : '未配置',
            ),
            h(Row, { label: '开发者工具登录', tone: login.tone }, login.text),
            h(Row, { label: 'Skill 版本' }, skillLabel(status)),
          ),
          notice ? h('p', { className: 'dswx-notice', role: 'status' }, notice) : null,
          mcp?.warning && mcp.versionRelation !== 'skip_check'
            ? h('p', { className: 'dswx-hint' }, mcp.warning)
            : null,
        ),

        h('div', { className: 'dswx-card' },
          h('div', { className: 'dswx-card-head' },
            h('h3', null, 'MCP Token'),
            h('span', { className: 'dswx-meta' }, 'DSH 凭据服务'),
          ),
          h('p', { className: 'dswx-hint' },
            '在微信开发者工具「设置 → 安全 → 复制 MCP 配置」中复制 Token（配置里的 --token 参数值），粘贴到这里。Token 只保存在 DSH 凭据服务，不写入配置或日志。',
          ),
          h('label', { className: 'dswx-field' },
            h('span', null, 'MCP Token'),
            h('input', {
              className: 'dswx-input',
              type: 'password',
              autoComplete: 'off',
              value: tokenInput,
              placeholder: credential?.configured ? '已配置；输入新 Token 可替换' : '粘贴 MCP Token',
              onChange: (event) => setTokenInput(event.target.value),
            }),
          ),
          h('div', { className: 'dswx-actions' },
            h('button', {
              type: 'button',
              className: 'dswx-button dswx-button--primary',
              onClick: submitToken,
              disabled: savingToken || !tokenInput.trim(),
            }, savingToken ? '保存中…' : '保存 Token'),
            h('button', {
              type: 'button',
              className: 'dswx-button dswx-button--ghost',
              onClick: clearStoredToken,
              disabled: savingToken || !credential?.configured,
            }, '清除 Token'),
          ),
          tokenNotice ? h('p', { className: 'dswx-notice', role: 'status' }, tokenNotice) : null,
          tokenError ? h('p', { className: 'dswx-error', role: 'alert' }, tokenError) : null,
          h('p', { className: 'dswx-foot' },
            `保存或清除后，DSH 会按凭据变化自动重建 MCP 连接；首次连接可能需要在微信开发者工具中授权 ${DEFAULT_CLIENT_NAME}。`,
          ),
        ),

        h('div', { className: 'dswx-card' },
          h('div', { className: 'dswx-card-head' },
            h('h3', null, 'SSH 反向隧道'),
            h('span', { className: 'dswx-meta' }, '只生成命令，不执行'),
          ),
          h('label', { className: 'dswx-field' },
            h('span', null, 'SSH 用户名（DSH 主机账号）'),
            h('input', {
              className: 'dswx-input',
              value: sshUser,
              placeholder: 'user',
              onChange: (event) => setSshUser(event.target.value),
            }),
          ),
          h('label', { className: 'dswx-field' },
            h('span', null, 'Windows 侧微信开发者工具服务端口'),
            h('input', {
              className: 'dswx-input',
              inputMode: 'numeric',
              value: devtoolsPort,
              placeholder: '63824',
              onChange: (event) => setDevtoolsPort(event.target.value),
            }),
          ),
          h('p', { className: 'dswx-hint' },
            `在运行开发者工具的 Windows 机器上执行（PowerShell），保持窗口常驻；隧道把 Windows 的 DevTools MCP 端口映射到 DSH 主机的 ${remotePort}。当前 DSH 主机：${tunnelHost}。`,
          ),
          h('pre', { className: 'dswx-code' }, sshPreview),
          h('div', { className: 'dswx-actions' },
            h('button', {
              type: 'button',
              className: 'dswx-button dswx-button--primary',
              onClick: () => copyText(sshCommand, 'ssh'),
              disabled: port === null,
            }, copied === 'ssh' ? '已复制' : '复制命令'),
          ),
          devtoolsPort.trim() !== '' && port === null
            ? h('p', { className: 'dswx-error', role: 'alert' }, 'Windows 侧 DevTools 服务端口必须是 1-65535 的整数')
            : null,
          h('details', { className: 'dswx-details' },
            h('summary', null, 'Windows OpenSSH 安装与开启（只需要 Client）'),
            h('p', { className: 'dswx-hint' }, '反向隧道只需要 OpenSSH Client；不需要 OpenSSH Server。'),
            h(Commands, { title: 'OpenSSH Client', items: windowsClient, prefix: 'client', copied, onCopy: copyText }),
          ),
          h('p', { className: 'dswx-foot' },
            `命令中的 127.0.0.1:${remotePort} 是 DSH 主机侧地址；Windows 侧端口请查看微信开发者工具「设置 → 安全 → 服务端口」。`,
          ),
        ),

        h('div', { className: 'dswx-card' },
          h('div', { className: 'dswx-card-head' },
            h('h3', null, '使用前置'),
            h('span', { className: 'dswx-meta' }, '首次连接'),
          ),
          h('ul', { className: 'dswx-list' },
            h('li', null, '微信开发者工具已登录，并在「设置 → 安全」开启「服务端口」。'),
            h('li', null, '项目目录包含有效的 project.config.json，appid 不能为空或 touristappid。'),
            h('li', null, `首次连接时，开发者工具会弹出授权请求：请允许 ${DEFAULT_CLIENT_NAME} 连接；之后自动通过。`),
            h('li', null, '需要支持 Skills/MCP 的新版微信开发者工具（官方要求 Nightly Electron Build 2.02.2607032 及以上，或在「设置 → 安全」中能看到「复制 MCP 配置」）。'),
            h('li', null, '工具默认按需加载：在 Agent 中用 mcp__wechat_devtools__load_tools 加载 mcp__wechat_devtools__* 工具。'),
          ),
        ),
      )
    }

    const inject = ['slots']

    function apply(ctx) {
      ctx.effect(() => {
        const tag = injectStyle()
        return () => {
          if (tag !== null) tag.remove()
        }
      }, 'wechat-devtools-mcp: settings styles')

      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'dsh-wechat-devtools-mcp',
        order: SECTION_ORDER,
        label: () => LABEL,
        inject: () => ({}),
      }, () => h(Boundary, null, h(WechatDevtoolsSection))))
    }

    const CSS = `
.dswx-section{max-width:760px;min-width:0;display:flex;flex-direction:column;gap:12px;padding-bottom:12px;color:var(--dsw-alias-label-primary)}
.dswx-header{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;min-width:0}
.dswx-title{margin:0;font-size:16px;line-height:24px;font-weight:600}
.dswx-subtitle{margin:2px 0 0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.dswx-badge{flex:none;display:inline-flex;align-items:center;height:24px;padding:0 10px;border-radius:12px;font-size:12px;line-height:24px;white-space:nowrap}
.dswx-badge--ok{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 14%,transparent);color:var(--dsw-alias-state-success-primary)}
.dswx-badge--warn{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 14%,transparent);color:var(--dsw-alias-state-warn-primary)}
.dswx-badge--bad{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent);color:var(--dsw-alias-state-error-primary)}
.dswx-badge--muted{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-tertiary)}
.dswx-card{display:flex;flex-direction:column;gap:10px;min-width:0;padding:14px;border:.5px solid var(--dsw-alias-border-l1);border-radius:16px;background:var(--dsw-alias-bg-base)}
.dswx-card-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.dswx-card-head h3{margin:0;font-size:14px;line-height:22px;font-weight:600}
.dswx-meta{font-size:11px;line-height:16px;color:var(--dsw-alias-label-quaternary)}
.dswx-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 18px;min-width:0}
.dswx-row{display:flex;flex-direction:column;gap:2px;min-width:0;padding:6px 0;border-bottom:.5px solid var(--dsw-alias-border-l1)}
.dswx-row-label{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}
.dswx-row-value{font-size:13px;line-height:20px;overflow-wrap:anywhere}
.dswx-tone-ok{color:var(--dsw-alias-state-success-primary)}
.dswx-tone-bad{color:var(--dsw-alias-state-error-primary)}
.dswx-tone-muted{color:var(--dsw-alias-label-tertiary)}
.dswx-field{display:flex;flex-direction:column;gap:6px;min-width:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.dswx-input{box-sizing:border-box;width:100%;height:34px;padding:0 10px;border:.5px solid var(--dsw-alias-border-l3);border-radius:9px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px}
.dswx-input:focus{outline:none;border-color:var(--dsw-alias-state-business-primary)}
.dswx-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
.dswx-button{display:inline-flex;align-items:center;justify-content:center;min-height:32px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l3);border-radius:16px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:20px;cursor:pointer;white-space:nowrap}
.dswx-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dswx-button:disabled{color:var(--dsw-alias-label-quaternary);border-color:var(--dsw-alias-border-l4);cursor:default}
.dswx-button--primary{border-color:transparent;background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground)}
.dswx-button--primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}
.dswx-button--primary:disabled{background:var(--dsw-alias-button-primary-dimmed);color:var(--dsw-alias-label-quaternary)}
.dswx-button--ghost{border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary)}
.dswx-hint,.dswx-foot{margin:0;font-size:11px;line-height:17px;color:var(--dsw-alias-label-quaternary);overflow-wrap:anywhere}
.dswx-error{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:0;padding:8px 10px;border:.5px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 35%,transparent);border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 7%,transparent);color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px}
.dswx-notice{margin:0;padding:8px 10px;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 8%,transparent);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.dswx-code{margin:0;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Consolas,monospace);font-size:11px;line-height:17px;white-space:pre-wrap;overflow-wrap:anywhere;overflow:auto;max-height:220px}
.dswx-details{border-top:.5px solid var(--dsw-alias-border-l1);padding-top:8px}
.dswx-details summary{cursor:pointer;font-size:12px;line-height:20px;color:var(--dsw-alias-label-secondary)}
.dswx-subhead{margin:8px 0 4px;font-size:12px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.dswx-command{display:flex;flex-direction:column;gap:4px;margin:6px 0}
.dswx-command-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}
.dswx-command-head .dswx-button{min-height:26px;padding:0 8px;font-size:11px}
.dswx-list{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
@media(max-width:640px){.dswx-grid{grid-template-columns:1fr}.dswx-header{flex-direction:column}.dswx-badge{align-self:flex-start}}
`

    return { name: 'dsh-wechat-devtools-mcp', inject, apply }
  },
})
