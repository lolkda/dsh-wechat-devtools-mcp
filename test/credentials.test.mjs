import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  clearToken,
  describeCredential,
  normalizeToken,
  readToken,
  saveToken,
} from '../lib/credentials.js'

const REF = 'WECHAT_DEVTOOLS_MCP_TOKEN'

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

test('normalizeToken trims and rejects empty, whitespace, control and long values', () => {
  assert.equal(normalizeToken('  secret-token  '), 'secret-token')
  for (const bad of ['', '   ', 'a b', 'a\tb', 'a\nb', 'x'.repeat(4097), 123, null]) {
    assert.throws(() => normalizeToken(bad), /Token/)
  }
})

test('describeCredential reports state without leaking values or masked previews', async () => {
  const service = fakeCredentials([[REF, 'secret-token']])
  const info = await describeCredential(service)
  assert.deepEqual(info, { available: true, ref: REF, configured: true, source: 'stored', writable: true })
  assert.ok(!JSON.stringify(info).includes('secret-token'))
  assert.ok(!('masked' in info))

  const empty = await describeCredential(fakeCredentials())
  assert.equal(empty.available, true)
  assert.equal(empty.configured, false)
  assert.equal(empty.source, null)

  const missing = await describeCredential(undefined)
  assert.equal(missing.available, false)
  assert.equal(missing.configured, false)
  assert.equal(missing.writable, false)
})

test('saveToken writes the trimmed secret and clearToken unsets it', async () => {
  const service = fakeCredentials()
  const saved = await saveToken(service, '  secret-token  ')
  assert.equal(service.store.get(REF), 'secret-token')
  assert.equal(saved.configured, true)
  assert.ok(!JSON.stringify(saved).includes('secret-token'))
  assert.equal(await readToken(service), 'secret-token')

  const cleared = await clearToken(service)
  assert.equal(service.store.has(REF), false)
  assert.equal(cleared.configured, false)
  assert.equal(await readToken(service), undefined)
})

test('invalid tokens do not touch an existing stored token', async () => {
  const service = fakeCredentials([[REF, 'existing-token']])
  for (const bad of ['', '   ', 'bad token', 42]) {
    await assert.rejects(() => saveToken(service, bad), /Token/)
    assert.equal(service.store.get(REF), 'existing-token')
  }
  await assert.rejects(
    () => saveToken(undefined, 'token'),
    (error) => error.status === 503 && error.code === 'credentials-unavailable',
  )
  await assert.rejects(
    () => clearToken(undefined),
    (error) => error.status === 503 && error.code === 'credentials-unavailable',
  )
  assert.equal(await readToken(undefined), undefined)
})
