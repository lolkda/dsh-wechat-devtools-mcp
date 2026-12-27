import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_CLIENT_INFO, probeMcpStatus } from '../lib/mcp-status.js'

const ENDPOINT = 'http://127.0.0.1:43418/mcp'
const TOKEN = 'secret-token'

function rpcResponse(result, id) {
  return { jsonrpc: '2.0', id, result }
}

function sse(messages, { sessionId } = {}) {
  const headers = { 'content-type': 'text/event-stream' }
  if (sessionId) headers['mcp-session-id'] = sessionId
  const body = messages.map((message) => `event: message\ndata: ${JSON.stringify(message)}\n\n`).join('')
  return new Response(body, { status: 200, headers })
}

function connectedFetch(payload = {
  success: true,
  loginExpired: false,
  loginUser: { nickName: '测试用户', openid: 'openid-1', headUrl: 'http://example' },
  skillVersion: '0.3.16',
  versionRelation: 'equal',
}) {
  const calls = []
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body)
    calls.push({ url, headers: init.headers, body })
    if (body.method === 'initialize') {
      return sse([
        rpcResponse({
          protocolVersion: '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'mcp-server', version: '0.1.0' },
        }, 1),
      ], { sessionId: 'sid-1' })
    }
    if (body.method === 'notifications/initialized') {
      return new Response(null, { status: 202 })
    }
    if (body.method === 'tools/call') {
      return sse([
        rpcResponse({
          content: [{ type: 'text', text: JSON.stringify(payload) }],
          structuredContent: payload,
        }, 2),
      ])
    }
    throw new Error(`unexpected method ${body.method}`)
  }
  return { calls, fetchImpl }
}

test('connected probe negotiates a session and parses check_wechatide_status', async () => {
  const { calls, fetchImpl } = connectedFetch()
  const status = await probeMcpStatus({ url: ENDPOINT, token: `  ${TOKEN}  `, fetchImpl })

  assert.equal(status.state, 'connected')
  assert.equal(status.reachable, true)
  assert.equal(status.endpoint, ENDPOINT)
  assert.equal(status.loginExpired, false)
  assert.deepEqual(status.loginUser, { nickName: '测试用户' })
  assert.equal('openid' in status.loginUser, false)
  assert.equal(status.skillVersion, '0.3.16')
  assert.equal(status.versionRelation, 'equal')
  assert.ok(!JSON.stringify(status).includes(TOKEN))

  assert.equal(calls.length, 3)
  assert.equal(calls[0].url, ENDPOINT)
  assert.equal(calls[0].headers.Authorization, `Bearer ${TOKEN}`)
  assert.equal(calls[0].headers['Mcp-Session-Id'], undefined)
  assert.equal(calls[0].body.method, 'initialize')
  assert.deepEqual(calls[0].body.params.clientInfo, DEFAULT_CLIENT_INFO)
  assert.equal(calls[0].body.params.clientInfo.name, 'dsh-mcp-client')
  assert.equal(calls[1].headers['Mcp-Session-Id'], 'sid-1')
  assert.equal(calls[1].body.method, 'notifications/initialized')
  assert.equal(calls[2].headers['Mcp-Session-Id'], 'sid-1')
  assert.equal(calls[2].body.params.name, 'check_wechatide_status')
})

test('accepts JSON responses and text-only tool content', async () => {
  const payload = {
    success: true,
    loginExpired: true,
    loginUser: null,
    skillVersion: '0.3.16',
    versionRelation: 'skip_check',
    warning: '未传入 agent skill 版本',
  }
  let calls = 0
  const fetchImpl = async (url, init) => {
    calls += 1
    const body = JSON.parse(init.body)
    if (body.method === 'initialize') {
      return new Response(JSON.stringify(rpcResponse({
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
      }, 1)), {
        status: 200,
        headers: { 'content-type': 'application/json', 'mcp-session-id': 'sid-2' },
      })
    }
    if (body.method === 'notifications/initialized') {
      return new Response(null, { status: 202 })
    }
    return new Response(JSON.stringify(rpcResponse({
      content: [{ type: 'text', text: JSON.stringify(payload) }],
    }, 2)), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  const status = await probeMcpStatus({ url: ENDPOINT, token: TOKEN, fetchImpl })
  assert.equal(calls, 3)
  assert.equal(status.state, 'connected')
  assert.equal(status.loginExpired, true)
  assert.equal(status.loginUser, null)
  assert.equal(status.skillVersion, '0.3.16')
  assert.equal(status.versionRelation, 'skip_check')
  assert.equal(status.warning, '未传入 agent skill 版本')
})

test('reports token_missing without touching the endpoint', async () => {
  let called = false
  const status = await probeMcpStatus({
    url: ENDPOINT,
    token: '   ',
    fetchImpl: async () => {
      called = true
      throw new Error('must not fetch')
    },
  })
  assert.equal(status.state, 'token_missing')
  assert.equal(status.reachable, false)
  assert.match(status.hint, /MCP Token/)
  assert.equal(called, false)
})

test('classifies invalid tokens and pending client authorization', async () => {
  const unauthorized = await probeMcpStatus({
    url: ENDPOINT,
    token: TOKEN,
    fetchImpl: async () => new Response(JSON.stringify({ error: { message: 'invalid token' } }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    }),
  })
  assert.equal(unauthorized.state, 'unauthorized')
  assert.equal(unauthorized.reachable, true)
  assert.match(unauthorized.hint, /MCP 配置/)
  assert.ok(!JSON.stringify(unauthorized).includes(TOKEN))

  const pending = await probeMcpStatus({
    url: ENDPOINT,
    token: TOKEN,
    fetchImpl: async () => new Response(JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      error: {
        code: -32002,
        message: 'Client authorization pending',
        data: { taskId: 'auth_1', status: 'pending' },
      },
    }), {
      status: 403,
      headers: { 'content-type': 'application/json' },
    }),
  })
  assert.equal(pending.state, 'authorization_pending')
  assert.equal(pending.reachable, true)
  assert.match(pending.hint, /dsh-mcp-client/)
  assert.match(pending.hint, /授权/)
  assert.match(pending.error, /Client authorization pending/)
  assert.ok(!JSON.stringify(pending).includes(TOKEN))
})

test('classifies connection failures, timeouts and malformed responses', async () => {
  const refused = await probeMcpStatus({
    url: ENDPOINT,
    token: TOKEN,
    fetchImpl: async () => {
      throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } })
    },
  })
  assert.equal(refused.state, 'unreachable')
  assert.equal(refused.reachable, false)
  assert.match(refused.error, /ECONNREFUSED/)
  assert.match(refused.hint, /SSH/)

  const timedOut = await probeMcpStatus({
    url: ENDPOINT,
    token: TOKEN,
    fetchImpl: async () => {
      throw Object.assign(new Error('timeout'), { name: 'TimeoutError' })
    },
  })
  assert.equal(timedOut.state, 'unreachable')
  assert.equal(timedOut.error, '连接 MCP 端点超时')

  const malformed = await probeMcpStatus({
    url: ENDPOINT,
    token: TOKEN,
    fetchImpl: async () => new Response('', {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    }),
  })
  assert.equal(malformed.state, 'error')
  assert.equal(malformed.reachable, true)
  assert.equal(malformed.error, 'MCP 响应格式无效')
})
