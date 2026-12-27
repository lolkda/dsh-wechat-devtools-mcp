/**
 * Exact /api endpoints for the WeChat DevTools MCP settings page.
 *
 * Registration goes through the official connection fetch registry, so the
 * Host's origin fence and browser-session authentication already ran before a
 * request reaches this module.
 */

import { CREDENTIAL_REF, DEFAULT_MCP_URL, DEFAULT_REMOTE_PORT, ROUTE_PREFIX } from './constants.js'
import { clearToken, describeCredential, readToken, saveToken } from './credentials.js'
import { probeMcpStatus } from './mcp-status.js'
import { tunnelInfo } from './tunnel.js'

export { ROUTE_PREFIX }

const ENDPOINTS = [
  { path: '/status', methods: ['GET'] },
  { path: '/token', methods: ['GET', 'POST'] },
  { path: '/token/clear', methods: ['POST'] },
  { path: '/tunnel', methods: ['GET'] },
]

const MAX_BODY_BYTES = 4096

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

function failure(status, message, code = 'error') {
  return json(status, { ok: false, code, error: message })
}

async function readBody(request) {
  const length = Number(request.headers.get('content-length'))
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
    throw Object.assign(new Error('请求体过大'), { status: 413, code: 'payload-too-large' })
  }
  const text = await request.text()
  if (text.length > MAX_BODY_BYTES) {
    throw Object.assign(new Error('请求体过大'), { status: 413, code: 'payload-too-large' })
  }
  try {
    return JSON.parse(text)
  } catch {
    throw Object.assign(new Error('请求体不是合法 JSON'), { status: 400, code: 'invalid-json' })
  }
}

function credentialsOf(options) {
  if (options.credentials) return options.credentials
  if (typeof options.getCredentials === 'function') return options.getCredentials()
  return undefined
}

function endpointOf(options) {
  return options.mcpUrl || process.env.WECHAT_DEVTOOLS_MCP_URL || DEFAULT_MCP_URL
}

function tunnelRemotePort(options) {
  if (options.tunnel?.remotePort !== undefined) return options.tunnel.remotePort
  try {
    const port = Number(new URL(endpointOf(options)).port)
    return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : DEFAULT_REMOTE_PORT
  } catch {
    return DEFAULT_REMOTE_PORT
  }
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

async function statusResponse(options) {
  const service = credentialsOf(options)
  let credential
  let credentialError = null
  try {
    credential = await describeCredential(service)
  } catch (error) {
    credential = {
      available: false,
      ref: CREDENTIAL_REF,
      configured: false,
      source: null,
      writable: false,
    }
    credentialError = messageOf(error)
  }
  const endpoint = endpointOf(options)
  if (!credential.available) {
    return json(200, {
      ok: true,
      credential,
      mcp: {
        state: 'credentials_unavailable',
        reachable: false,
        endpoint,
        error: credentialError || '当前 DSH profile 缺少 credentials 服务',
        hint: '请确认 DSH profile 已加载凭据服务，然后刷新状态。',
        loginExpired: null,
        loginUser: null,
        skillVersion: null,
        versionRelation: null,
        warning: null,
      },
    })
  }
  let token
  let tokenError = null
  try {
    token = await readToken(service)
  } catch (error) {
    tokenError = messageOf(error)
  }
  const mcp = tokenError
    ? {
        state: 'error',
        reachable: false,
        endpoint,
        error: `读取 MCP Token 失败：${tokenError}`,
        hint: '请检查 DSH credentials 服务后重试。',
        loginExpired: null,
        loginUser: null,
        skillVersion: null,
        versionRelation: null,
        warning: null,
      }
    : await probeMcpStatus({
        url: endpoint,
        token,
        fetchImpl: options.fetchImpl,
        timeoutMs: options.timeoutMs,
      })
  return json(200, { ok: true, credential, mcp })
}

export function installRoutes(connection, options) {
  if (!connection || typeof connection.fetch?.register !== 'function') {
    throw new Error('connection 服务缺少 fetch.register，无法注册设置页端点')
  }
  const disposers = ENDPOINTS.map((endpoint) =>
    connection.fetch.register({
      path: `${ROUTE_PREFIX}${endpoint.path}`,
      methods: endpoint.methods,
      requestBody: 'buffered',
      fetch: (request) => handle(request, options),
    }),
  )
  return () => {
    for (const dispose of disposers) if (typeof dispose === 'function') dispose()
  }
}

export async function handle(request, options = {}) {
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/+$/, '')
  try {
    if (path === `${ROUTE_PREFIX}/status`) {
      if (request.method !== 'GET') return failure(405, '只支持 GET 请求', 'method-not-allowed')
      return await statusResponse(options)
    }
    if (path === `${ROUTE_PREFIX}/tunnel`) {
      if (request.method !== 'GET') return failure(405, '只支持 GET 请求', 'method-not-allowed')
      return json(200, {
        ok: true,
        ...tunnelInfo({ ...options.tunnel, remotePort: tunnelRemotePort(options) }),
      })
    }
    if (path === `${ROUTE_PREFIX}/token/clear`) {
      if (request.method !== 'POST') return failure(405, '只支持 POST 请求', 'method-not-allowed')
      const service = credentialsOf(options)
      try {
        const credential = await clearToken(service)
        return json(200, { ok: true, credential, message: 'Token 已清除。' })
      } catch (error) {
        return failure(Number(error?.status) || 500, messageOf(error), error?.code || 'token-clear-failed')
      }
    }
    if (path === `${ROUTE_PREFIX}/token`) {
      const service = credentialsOf(options)
      if (request.method === 'GET') {
        try {
          const credential = await describeCredential(service)
          return json(200, { ok: true, credential })
        } catch (error) {
          return failure(500, messageOf(error), 'credentials-read-failed')
        }
      }
      if (request.method === 'POST') {
        const body = await readBody(request)
        try {
          const credential = await saveToken(service, body?.token)
          return json(200, {
            ok: true,
            credential,
            message: 'Token 已保存；MCP 连接会随凭据更新自动重建。',
          })
        } catch (error) {
          return failure(Number(error?.status) || 500, messageOf(error), error?.code || 'token-save-failed')
        }
      }
      return failure(405, '只支持 GET 或 POST 请求', 'method-not-allowed')
    }
    return failure(404, '端点不存在', 'not-found')
  } catch (error) {
    const status = Number(error?.status) || 500
    return failure(status, messageOf(error), error?.code || 'error')
  }
}
