/**
 * Read-only Streamable HTTP probe for WeChat DevTools MCP status.
 *
 * This is a small JSON-RPC client used only by the settings page. The real
 * DSH MCP connection is owned by @deepseek-ai/dsh-mcp-client.
 */

import { DEFAULT_MCP_URL, DEFAULT_TIMEOUT_MS } from './constants.js'

export const DEFAULT_CLIENT_INFO = Object.freeze({ name: 'dsh-mcp-client', version: '0.0.1' })

const PROTOCOL_VERSION = '2025-06-18'
const STATUS_TOOL = 'check_wechatide_status'

function emptyStatus(endpoint) {
  return {
    state: 'error',
    reachable: false,
    endpoint,
    error: null,
    hint: null,
    loginExpired: null,
    loginUser: null,
    skillVersion: null,
    versionRelation: null,
    warning: null,
  }
}

function parseRpcMessages(text, contentType) {
  const trimmed = text.trim()
  if (!trimmed) return []
  if ((contentType || '').includes('text/event-stream') || /^(?:event|data|id|retry):/m.test(trimmed)) {
    const messages = []
    for (const block of trimmed.split(/\r?\n\r?\n/)) {
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
      if (data.length === 0) continue
      const joined = data.join('\n').trim()
      if (!joined || joined === '[DONE]') continue
      try {
        messages.push(JSON.parse(joined))
      } catch {
        for (const line of data) {
          try {
            messages.push(JSON.parse(line))
          } catch {
            // Ignore non-JSON event data.
          }
        }
      }
    }
    return messages
  }
  try {
    const parsed = JSON.parse(trimmed)
    return Array.isArray(parsed) ? parsed : [parsed]
  } catch {
    return []
  }
}

function classifyHttpFailure(status, text) {
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = undefined
  }
  const message = typeof parsed?.error?.message === 'string'
    ? parsed.error.message
    : typeof parsed?.message === 'string' ? parsed.message : ''
  if (status === 401) {
    return {
      state: 'unauthorized',
      reachable: true,
      error: 'MCP Token 无效或已失效',
      hint: '请在微信开发者工具「设置 → 安全」重新复制 MCP 配置，并在下方更新 Token。',
    }
  }
  if (
    status === 403
    && (
      /authorization pending/i.test(message)
      || /authorization pending/i.test(text)
      || parsed?.error?.code === -32002
      || parsed?.error?.data?.status === 'pending'
    )
  ) {
    return {
      state: 'authorization_pending',
      reachable: true,
      error: message || 'Client authorization pending',
      hint: '请在微信开发者工具中查看授权弹窗并允许 dsh-mcp-client 连接；首次连接需要授权，之后自动通过。',
    }
  }
  return {
    state: 'error',
    reachable: true,
    error: message || `HTTP ${status}`,
    hint: null,
  }
}

async function postRpc({ fetchImpl, url, token, payload, sessionId, timeoutMs }) {
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  }
  if (sessionId) headers['Mcp-Session-Id'] = sessionId
  let response
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError'
    const cause = typeof error?.cause?.code === 'string' ? `（${error.cause.code}）` : ''
    return {
      ok: false,
      failure: {
        state: 'unreachable',
        reachable: false,
        error: timedOut ? '连接 MCP 端点超时' : `无法连接 MCP 端点${cause}`,
        hint: '请确认 Windows 侧的 SSH 反向隧道已建立，并检查 MCP 端点地址。',
      },
    }
  }
  let text = ''
  try {
    text = await response.text()
  } catch {
    // The body is optional for notifications and error paths.
  }
  const nextSession = response.headers?.get?.('mcp-session-id') || sessionId
  if (!response.ok) return { ok: false, failure: classifyHttpFailure(response.status, text) }
  if (payload.id === undefined) return { ok: true, sessionId: nextSession, text }
  const contentType = response.headers?.get?.('content-type') || ''
  const messages = parseRpcMessages(text, contentType)
  const message = messages.find((item) => item && item.id === payload.id && ('result' in item || 'error' in item))
  if (!message) {
    return {
      ok: false,
      failure: { state: 'error', reachable: true, error: 'MCP 响应格式无效', hint: null },
    }
  }
  if (message.error) {
    return {
      ok: false,
      failure: {
        state: 'error',
        reachable: true,
        error: typeof message.error.message === 'string' ? message.error.message : 'MCP 请求失败',
        hint: null,
      },
    }
  }
  return { ok: true, sessionId: nextSession, result: message.result }
}

function parseToolPayload(result) {
  if (!result || typeof result !== 'object') return undefined
  if (result.structuredContent && typeof result.structuredContent === 'object') return result.structuredContent
  const blocks = Array.isArray(result.content)
    ? result.content.filter((block) => block?.type === 'text' && typeof block.text === 'string')
    : []
  for (const block of blocks) {
    try {
      const parsed = JSON.parse(block.text)
      if (parsed && typeof parsed === 'object') return parsed
    } catch {
      // Keep looking for a JSON text block.
    }
  }
  return undefined
}

export async function probeMcpStatus({
  url = DEFAULT_MCP_URL,
  token,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  clientInfo = DEFAULT_CLIENT_INFO,
} = {}) {
  const base = emptyStatus(url)
  if (typeof token !== 'string' || !token.trim()) {
    return {
      ...base,
      state: 'token_missing',
      hint: '请在下方「MCP Token」中保存从微信开发者工具复制的 Token。',
    }
  }
  if (typeof fetchImpl !== 'function') {
    return { ...base, state: 'error', error: '当前运行环境缺少 fetch' }
  }
  const authToken = token.trim()

  const initialized = await postRpc({
    fetchImpl,
    url,
    token: authToken,
    payload: {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo,
      },
    },
    timeoutMs,
  })
  if (!initialized.ok) return { ...base, ...initialized.failure }

  const ready = await postRpc({
    fetchImpl,
    url,
    token: authToken,
    payload: { jsonrpc: '2.0', method: 'notifications/initialized', params: {} },
    sessionId: initialized.sessionId,
    timeoutMs,
  })
  if (!ready.ok) return { ...base, ...ready.failure }

  const call = await postRpc({
    fetchImpl,
    url,
    token: authToken,
    payload: {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: STATUS_TOOL, arguments: {} },
    },
    sessionId: ready.sessionId,
    timeoutMs,
  })
  if (!call.ok) return { ...base, ...call.failure }

  const result = call.result
  const payload = parseToolPayload(result)
  if (result?.isError) {
    const text = Array.isArray(result.content)
      ? result.content.filter((block) => block?.type === 'text' && typeof block.text === 'string').map((block) => block.text).join('\n')
      : ''
    return {
      ...base,
      state: 'error',
      reachable: true,
      error: payload?.message || payload?.error || text || 'check_wechatide_status 调用失败',
    }
  }
  if (!payload) {
    return { ...base, state: 'error', reachable: true, error: '无法解析 check_wechatide_status 的结果' }
  }
  if (payload.success === false) {
    return {
      ...base,
      state: 'error',
      reachable: true,
      error: typeof payload.error === 'string' ? payload.error : typeof payload.message === 'string' ? payload.message : 'check_wechatide_status 返回失败',
    }
  }
  return {
    ...base,
    state: 'connected',
    reachable: true,
    loginExpired: typeof payload.loginExpired === 'boolean' ? payload.loginExpired : null,
    loginUser: payload.loginUser && typeof payload.loginUser === 'object'
      ? { nickName: typeof payload.loginUser.nickName === 'string' ? payload.loginUser.nickName : null }
      : null,
    skillVersion: typeof payload.skillVersion === 'string' ? payload.skillVersion : null,
    versionRelation: typeof payload.versionRelation === 'string' ? payload.versionRelation : null,
    warning: typeof payload.warning === 'string' ? payload.warning : null,
  }
}
