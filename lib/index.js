/**
 * Host half: registers the settings-page API and exposes the MCP status probe.
 *
 * Route installation is deliberately optional. A headless or SDK profile has no
 * web connection, and a settings page must never prevent the profile from
 * booting. Missing credentials or connection services degrade only the
 * affected settings endpoints.
 */

import { DEFAULT_MCP_URL, ROUTE_PREFIX } from './constants.js'
import { installRoutes } from './routes.js'

export const name = 'dsh-wechat-devtools-mcp'
export const inject = []

function serviceOf(ctx, service) {
  try {
    const direct = ctx?.[service]
    if (direct !== undefined) return direct
  } catch {
    // Frozen proxies can throw on property access.
  }
  try {
    return ctx?.get?.(service)
  } catch {
    return undefined
  }
}

function attempt(install, label, log) {
  try {
    const dispose = install()
    return typeof dispose === 'function' ? dispose : () => {}
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    log(`${label}安装失败，该部分已停用：${message}`)
    return () => {}
  }
}

export function apply(ctx, config = {}) {
  const log = (message) => {
    console.warn(`[dsh-wechat-devtools-mcp] ${message}`)
  }
  const effect = typeof ctx.effect === 'function'
    ? (fn, label) => ctx.effect(fn, label)
    : (fn) => {
        const dispose = fn()
        return typeof dispose === 'function' ? dispose : () => {}
      }

  const mcpUrl = typeof config.mcpUrl === 'string' && config.mcpUrl.trim()
    ? config.mcpUrl.trim()
    : typeof process.env.WECHAT_DEVTOOLS_MCP_URL === 'string' && process.env.WECHAT_DEVTOOLS_MCP_URL.trim()
      ? process.env.WECHAT_DEVTOOLS_MCP_URL.trim()
      : DEFAULT_MCP_URL

  const install = (inner) => {
    const connection = serviceOf(inner, 'connection')
    if (!connection || typeof connection.fetch?.register !== 'function') return () => {}
    return installRoutes(connection, {
      getCredentials: () => serviceOf(inner, 'credentials') ?? serviceOf(ctx, 'credentials'),
      mcpUrl,
      fetchImpl: typeof config.fetchImpl === 'function' ? config.fetchImpl : undefined,
      timeoutMs: typeof config.timeoutMs === 'number' ? config.timeoutMs : undefined,
    })
  }

  const ready = serviceOf(ctx, 'webServer') !== undefined && serviceOf(ctx, 'connection') !== undefined
  if (ready) {
    effect(() => attempt(() => install(ctx), 'HTTP 端点', log), 'dsh-wechat-devtools-mcp: HTTP 端点')
    return
  }

  if (typeof ctx.inject !== 'function') {
    log(`缺少 connection 服务，且当前上下文不支持延迟注入；${ROUTE_PREFIX} 未注册`)
    return
  }
  ctx.inject(['webServer', 'connection'], (inner) => {
    effect(() => attempt(() => install(inner), 'HTTP 端点', log), 'dsh-wechat-devtools-mcp: HTTP 端点')
  })
}

export { ROUTE_PREFIX }
