import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildSshCommand, parsePort, tunnelInfo, WINDOWS_OPENSSH_CLIENT } from '../lib/tunnel.js'

test('builds the Windows reverse tunnel command for the DevTools port', () => {
  assert.equal(
    buildSshCommand({ host: '192.168.1.100', user: 'root', localPort: 63824 }),
    'ssh -N -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes -R 43418:127.0.0.1:63824 root@192.168.1.100',
  )
})

test('uses the user placeholder when the SSH user is blank', () => {
  const expected = 'ssh -N -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes -R 43418:127.0.0.1:63824 <user>@192.168.1.100'
  assert.equal(buildSshCommand({ host: '192.168.1.100', user: '   ', localPort: '63824' }), expected)
  assert.equal(buildSshCommand({ host: '192.168.1.100', localPort: 63824 }), expected)
})

test('supports a non-default SSH port and validates all ports', () => {
  assert.equal(
    buildSshCommand({ host: 'h', user: 'u', sshPort: 2222, localPort: 1 }),
    'ssh -N -o ServerAliveInterval=30 -o ExitOnForwardFailure=yes -p 2222 -R 43418:127.0.0.1:1 u@h',
  )
  assert.equal(parsePort(' 63824 '), 63824)
  for (const bad of [0, 70000, '0', '70000', 'abc', '', null, 1.5]) {
    assert.throws(() => parsePort(bad), /1-65535/, `expected ${String(bad)} to be rejected`)
    assert.throws(() => buildSshCommand({ host: 'h', user: 'u', localPort: bad }), /1-65535/)
  }
})

test('rejects unsafe host and user input', () => {
  for (const host of ['bad host', 'h;rm', 'h`x`', 'h$(x)']) {
    assert.throws(() => buildSshCommand({ host, user: 'root', localPort: 63824 }), /不允许/)
  }
  assert.throws(() => buildSshCommand({ host: 'h', user: 'root;rm', localPort: 63824 }), /不允许/)
})

test('tunnelInfo exposes OpenSSH Client guidance only', () => {
  const info = tunnelInfo({ host: '192.168.1.100' })
  assert.equal(info.host, '192.168.1.100')
  assert.equal(info.remotePort, 43418)
  assert.equal(info.sshPort, 22)
  assert.ok(Array.isArray(info.windowsClient))
  assert.equal(info.windowsClient.length, WINDOWS_OPENSSH_CLIENT.length)
  assert.match(info.windowsClient[0].command, /OpenSSH\.Client/)
  assert.equal('windowsServer' in info, false)
})
