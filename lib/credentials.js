/** DSH credentials service adapter for the WeChat DevTools MCP token. */

import { CREDENTIAL_REF } from './constants.js'

const TOKEN_FORBIDDEN = /[\s\u0000-\u001f\u007f]/
const MAX_TOKEN_LENGTH = 4096

function failure(message, status, code) {
  return Object.assign(new Error(message), { status, code })
}

/** Trim and validate a token before it is handed to the credentials service. */
export function normalizeToken(value) {
  if (typeof value !== 'string') throw failure('Token 必须是字符串', 400, 'invalid-token')
  const token = value.trim()
  if (!token) throw failure('Token 不能为空', 400, 'invalid-token')
  if (token.length > MAX_TOKEN_LENGTH) throw failure('Token 过长', 400, 'invalid-token')
  if (TOKEN_FORBIDDEN.test(token)) throw failure('Token 包含不允许的字符', 400, 'invalid-token')
  return token
}

/** Describe whether the token is configured without returning its value. */
export async function describeCredential(service) {
  if (!service || typeof service.describe !== 'function') {
    return {
      available: false,
      ref: CREDENTIAL_REF,
      configured: false,
      source: null,
      writable: false,
    }
  }
  const info = await service.describe(CREDENTIAL_REF)
  return {
    available: true,
    ref: CREDENTIAL_REF,
    configured: info?.configured === true,
    source: typeof info?.source === 'string' ? info.source : null,
    writable: info?.writable === true,
  }
}

/** Resolve the token for an internal probe. Never return this value to the browser. */
export async function readToken(service) {
  if (!service || typeof service.resolve !== 'function') return undefined
  const hit = await service.resolve(CREDENTIAL_REF)
  if (!hit || typeof hit.value !== 'string') return undefined
  const token = hit.value.trim()
  return token || undefined
}

export async function saveToken(service, value) {
  if (!service || typeof service.set !== 'function') {
    throw failure('当前 DSH profile 缺少 credentials 服务，无法保存 Token', 503, 'credentials-unavailable')
  }
  const token = normalizeToken(value)
  await service.set(CREDENTIAL_REF, token)
  return describeCredential(service)
}

export async function clearToken(service) {
  if (!service || typeof service.unset !== 'function') {
    throw failure('当前 DSH profile 缺少 credentials 服务，无法清除 Token', 503, 'credentials-unavailable')
  }
  await service.unset(CREDENTIAL_REF)
  return describeCredential(service)
}
