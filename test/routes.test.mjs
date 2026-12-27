import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CREDENTIAL_REF, DEFAULT_MCP_URL, ROUTE_PREFIX } from '../lib/constants.js'
import { handle, installRoutes } from '../lib/routes.js'

function req(path, { method = 'GET', body, headers } = {}) {
  const finalHeaders = headers ?? (body === undefined ? undefined : { 'content-type': 'application/json' })
  return new Request(`http://localhost${ROUTE_PREFIX}${path}`, {
    method,
    headers: finalHeaders,
    body,
  })
}

function fakeCredentials(initial = []) {
  const store = new Map(initial)
  return {
    store,
    async describe(ref) {
      const configured = store.has(ref)
      return {
        configured,
        source: configured ? 'stored' : undefined,
        writable: true,
        ...(configured ? { masked: 'sec…' } : {}),
      }
    },
    async resolve(ref) {
      return store.has(ref) ? { value: store.get(ref), source: 'stored' } : undefined
    },
    async set(ref, value) {
      store.set(ref, value)
    },
    async unset(ref) {
      store.delete(ref)
    },
  }
}

function connectedFetch(payload) {
  return async (url, init) => {
    const body = JSON.parse(init.body)
    if (body.method === 'initialize') {
      const message = { jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} } } }
      return new Response(`event: message\ndata: ${JSON.stringify(message)}\n\n`, {
        status: 200,
        headers: { 'content-type': 'text/event-stream', 'mcp-session-id': 'sid-1' },
      })
    }
    if (body.method === 'notifications/initialized') {
      return new Response(null, { status: 202 })
    }
    if (body.method === 'tools/call') {
      const message = { jsonrpc: '2.0', id: 2, result: { structuredContent: payload } }
      return new Response(`event: message\ndata: ${JSON.stringify(message)}\n\n`, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      })
    }
    throw new Error(`unexpected method ${body.method}`)
  }
}

test('registers exact endpoints within the connection.fetch method contract', () => {
  const entries = []
  let disposed = 0
  const connection = {
    fetch: {
      register(entry) {
        entries.push(entry)
        return () => {
          disposed += 1
        }
      },
    },
  }
  const dispose = installRoutes(connection, {})
  assert.equal(entries.length, 4)
  assert.deepEqual(entries.map((entry) => entry.path).sort(), [
    `${ROUTE_PREFIX}/status`,
    `${ROUTE_PREFIX}/token`,
    `${ROUTE_PREFIX}/token/clear`,
    `${ROUTE_PREFIX}/tunnel`,
  ].sort())
  assert.ok(entries.every((entry) => entry.requestBody === 'buffered' && typeof entry.fetch === 'function'))
  assert.ok(entries.every((entry) => entry.methods.every((method) => ['GET', 'HEAD', 'POST'].includes(method))))
  assert.deepEqual(entries.find((entry) => entry.path === `${ROUTE_PREFIX}/token`)?.methods, ['GET', 'POST'])
  assert.deepEqual(entries.find((entry) => entry.path === `${ROUTE_PREFIX}/token/clear`)?.methods, ['POST'])
  dispose()
  assert.equal(disposed, 4)
})

test('status reports token_missing without calling the endpoint', async () => {
  const service = fakeCredentials()
  let called = false
  const response = await handle(req('/status'), {
    credentials: service,
    mcpUrl: DEFAULT_MCP_URL,
    fetchImpl: async () => {
      called = true
      throw new Error('must not fetch')
    },
  })
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.equal(body.ok, true)
  assert.equal(body.credential.configured, false)
  assert.equal(body.mcp.state, 'token_missing')
  assert.equal(body.mcp.endpoint, DEFAULT_MCP_URL)
  assert.equal(called, false)
  assert.ok(!JSON.stringify(body).includes('secret-token'))
})

test('status probes the MCP endpoint when a token is configured', async () => {
  const service = fakeCredentials([[CREDENTIAL_REF, 'secret-token']])
  const payload = {
    success: true,
    loginExpired: false,
    loginUser: { nickName: '测试用户', openid: 'openid-1' },
    skillVersion: '0.3.16',
    versionRelation: 'equal',
  }
  const response = await handle(req('/status'), {
    getCredentials: () => service,
    mcpUrl: DEFAULT_MCP_URL,
    fetchImpl: connectedFetch(payload),
  })
  const body = await response.json()
  assert.equal(response.status, 200)
  assert.equal(body.ok, true)
  assert.equal(body.credential.configured, true)
  assert.equal(body.mcp.state, 'connected')
  assert.deepEqual(body.mcp.loginUser, { nickName: '测试用户' })
  assert.equal(body.mcp.skillVersion, '0.3.16')
  assert.equal(body.mcp.versionRelation, 'equal')
  assert.ok(!JSON.stringify(body).includes('secret-token'))
  assert.ok(!('masked' in body.credential))
})

test('token save, describe and clear use the credentials key without leaking values', async () => {
  const service = fakeCredentials()
  const saveResponse = await handle(req('/token', {
    method: 'POST',
    body: JSON.stringify({ token: '  secret-token  ' }),
  }), { credentials: service })
  const saved = await saveResponse.json()
  assert.equal(saveResponse.status, 200)
  assert.equal(saved.ok, true)
  assert.equal(saved.credential.configured, true)
  assert.match(saved.message, /Token 已保存/)
  assert.equal(service.store.get(CREDENTIAL_REF), 'secret-token')
  assert.ok(!JSON.stringify(saved).includes('secret-token'))

  const describeResponse = await handle(req('/token'), { credentials: service })
  const described = await describeResponse.json()
  assert.equal(described.ok, true)
  assert.equal(described.credential.configured, true)
  assert.ok(!JSON.stringify(described).includes('secret-token'))

  const clearResponse = await handle(req('/token/clear', { method: 'POST' }), { credentials: service })
  const cleared = await clearResponse.json()
  assert.equal(clearResponse.status, 200)
  assert.equal(cleared.credential.configured, false)
  assert.equal(service.store.has(CREDENTIAL_REF), false)
  assert.equal((await handle(req('/token/clear', { method: 'DELETE' }), { credentials: service })).status, 405)
})

test('rejects empty, malformed and oversized token requests without changing state', async () => {
  const service = fakeCredentials([[CREDENTIAL_REF, 'existing-token']])

  const empty = await handle(req('/token', {
    method: 'POST',
    body: JSON.stringify({ token: '   ' }),
  }), { credentials: service })
  assert.equal(empty.status, 400)
  assert.equal((await empty.json()).code, 'invalid-token')
  assert.equal(service.store.get(CREDENTIAL_REF), 'existing-token')

  const malformed = await handle(req('/token', {
    method: 'POST',
    body: 'not-json',
    headers: { 'content-type': 'application/json' },
  }), { credentials: service })
  assert.equal(malformed.status, 400)
  assert.equal((await malformed.json()).code, 'invalid-json')
  assert.equal(service.store.get(CREDENTIAL_REF), 'existing-token')

  const oversized = await handle(req('/token', {
    method: 'POST',
    body: JSON.stringify({ token: 'x'.repeat(5000) }),
  }), { credentials: service })
  assert.equal(oversized.status, 413)
  assert.equal((await oversized.json()).code, 'payload-too-large')
  assert.equal(service.store.get(CREDENTIAL_REF), 'existing-token')

  const wrongMethod = await handle(req('/token', { method: 'PATCH' }), { credentials: service })
  assert.equal(wrongMethod.status, 405)
})

test('degrades when credentials service is missing or failing', async () => {
  const missing = await handle(req('/status'), {
    mcpUrl: DEFAULT_MCP_URL,
    fetchImpl: async () => {
      throw new Error('must not fetch')
    },
  })
  const missingBody = await missing.json()
  assert.equal(missing.status, 200)
  assert.equal(missingBody.ok, true)
  assert.equal(missingBody.credential.available, false)
  assert.equal(missingBody.mcp.state, 'credentials_unavailable')

  const brokenService = {
    async describe() {
      throw new Error('credentials down')
    },
  }
  const broken = await handle(req('/status'), {
    credentials: brokenService,
    mcpUrl: DEFAULT_MCP_URL,
    fetchImpl: async () => {
      throw new Error('must not fetch')
    },
  })
  const brokenBody = await broken.json()
  assert.equal(broken.status, 200)
  assert.equal(brokenBody.ok, true)
  assert.equal(brokenBody.mcp.state, 'credentials_unavailable')
  assert.match(brokenBody.mcp.error, /credentials down/)

  const save = await handle(req('/token', {
    method: 'POST',
    body: JSON.stringify({ token: 'secret-token' }),
  }), {})
  assert.equal(save.status, 503)
  assert.equal((await save.json()).code, 'credentials-unavailable')
})

test('tunnel endpoint exposes OpenSSH Client guidance and unknown paths return 404', async () => {
  const tunnel = await handle(req('/tunnel'), {})
  const body = await tunnel.json()
  assert.equal(tunnel.status, 200)
  assert.equal(body.ok, true)
  assert.equal(body.remotePort, 43418)
  assert.equal(typeof body.host, 'string')
  assert.ok(Array.isArray(body.windowsClient))
  assert.equal('windowsServer' in body, false)

  const custom = await handle(req('/tunnel'), { mcpUrl: 'http://127.0.0.1:5000/mcp' })
  assert.equal((await custom.json()).remotePort, 5000)

  const missing = await handle(req('/missing'), {})
  assert.equal(missing.status, 404)
  assert.equal((await missing.json()).code, 'not-found')
})
