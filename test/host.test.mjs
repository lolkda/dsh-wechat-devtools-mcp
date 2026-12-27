import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apply, ROUTE_PREFIX } from '../lib/index.js'

function fakeConnection() {
  const registered = []
  return {
    registered,
    connection: {
      fetch: {
        register(entry) {
          registered.push(entry)
          return () => {}
        },
      },
    },
  }
}

test('apply installs routes immediately when web services already exist', () => {
  const { registered, connection } = fakeConnection()
  const ctx = {
    get: (service) => (service === 'webServer' ? {} : service === 'connection' ? connection : undefined),
    effect: (fn) => fn(),
  }
  apply(ctx, {})
  assert.equal(registered.length, 4)
  assert.ok(registered.every((entry) => entry.path.startsWith(ROUTE_PREFIX)))
  assert.ok(registered.some((entry) => entry.path.endsWith('/status')))
  assert.ok(registered.some((entry) => entry.path.endsWith('/token')))
  assert.ok(registered.some((entry) => entry.path.endsWith('/token/clear')))
  assert.ok(registered.some((entry) => entry.path.endsWith('/tunnel')))
})

test('apply waits for web services with delayed injection', () => {
  const { registered, connection } = fakeConnection()
  let pending
  const ctx = {
    get: () => undefined,
    effect: (fn) => fn(),
    inject: (services, callback) => {
      assert.deepEqual(services, ['webServer', 'connection'])
      pending = callback
    },
  }
  apply(ctx, {})
  assert.equal(registered.length, 0)
  pending({ get: (service) => (service === 'webServer' ? {} : connection) })
  assert.equal(registered.length, 4)
})

test('apply degrades instead of throwing without a connection service', () => {
  const ctx = { get: () => undefined }
  assert.doesNotThrow(() => apply(ctx, {}))
})

test('apply contains a route registration failure', () => {
  const ctx = {
    get: (service) => (service === 'webServer'
      ? {}
      : service === 'connection'
        ? { fetch: { register() { throw new Error('boom') } } }
        : undefined),
    effect: (fn) => fn(),
  }
  assert.doesNotThrow(() => apply(ctx, {}))
})
