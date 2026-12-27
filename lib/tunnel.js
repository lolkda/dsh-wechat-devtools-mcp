/** SSH tunnel command helpers. Commands are generated and copied, never executed. */

import { networkInterfaces } from 'node:os'
import { DEFAULT_REMOTE_PORT, DEFAULT_SSH_PORT } from './constants.js'

export const WINDOWS_OPENSSH_CLIENT = Object.freeze([
  {
    label: '检查 OpenSSH Client',
    command: "Get-WindowsCapability -Online | Where-Object Name -like 'OpenSSH.Client*'",
  },
  {
    label: '安装 OpenSSH Client',
    command: 'Add-WindowsCapability -Online -Name OpenSSH.Client~~~~0.0.1.0',
  },
])

/** The first non-loopback IPv4 address, used when the browser is opened on localhost. */
export function defaultHost() {
  const interfaces = networkInterfaces()
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      const family = entry.family === 4 || entry.family === 'IPv4'
      if (family && !entry.internal && entry.address) return entry.address
    }
  }
  return '127.0.0.1'
}

function cleanToken(value, label) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text || /[\s"'`$\\;&|<>]/.test(text)) {
    throw Object.assign(new Error(`${label}包含不允许的字符`), { status: 400, code: 'invalid-tunnel-input' })
  }
  return text
}

/** Parse an integer TCP port in the range 1-65535. */
export function parsePort(value, label = '端口') {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : ''
  if (!/^\d+$/.test(text)) {
    throw Object.assign(new Error(`${label}必须是 1-65535 的整数`), { status: 400, code: 'invalid-port' })
  }
  const port = Number(text)
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw Object.assign(new Error(`${label}必须是 1-65535 的整数`), { status: 400, code: 'invalid-port' })
  }
  return port
}

/**
 * Build the Windows-side SSH reverse tunnel command.
 * `localPort` is the DevTools service/MCP port shown on the Windows machine.
 */
export function buildSshCommand({
  host,
  user = '',
  sshPort = DEFAULT_SSH_PORT,
  remotePort = DEFAULT_REMOTE_PORT,
  localPort,
} = {}) {
  const target = cleanToken(host, '主机地址')
  const account = typeof user === 'string' && user.trim() ? cleanToken(user, 'SSH 用户名') : '<user>'
  const ssh = parsePort(sshPort, 'SSH 端口')
  const remote = parsePort(remotePort, 'DSH 侧隧道端口')
  const local = parsePort(localPort, 'Windows 侧 DevTools 端口')
  const portArgument = ssh === DEFAULT_SSH_PORT ? '' : ` -p ${ssh}`
  return `ssh -N -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes${portArgument} -R ${remote}:127.0.0.1:${local} ${account}@${target}`
}

export function tunnelInfo({
  host = defaultHost(),
  sshPort = DEFAULT_SSH_PORT,
  remotePort = DEFAULT_REMOTE_PORT,
} = {}) {
  return {
    host,
    sshPort,
    remotePort,
    windowsClient: WINDOWS_OPENSSH_CLIENT,
  }
}
