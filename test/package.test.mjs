import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { parse } from 'yaml'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const pkg = JSON.parse(read('package.json'))
const lock = JSON.parse(read('package-lock.json'))
const rawPatch = read('cordis.patch.yml')
const patch = parse(rawPatch, { logLevel: 'silent' })
const rows = patch.flatMap((layer) => layer.insert ?? [])
const hostRow = rows.find((entry) => entry.id === 'dsh-wechat-devtools-mcp')
const mcpRow = rows.find((entry) => entry.id === 'wechat-devtools-mcp')

test('source package is a DSH bundle with a web client', () => {
  assert.equal(pkg.name, '@lolkda/dsh-wechat-devtools-mcp')
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/)
  assert.equal(lock.version, pkg.version)
  assert.equal(pkg.main, 'lib/index.js')
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh?.client?.platform, 'web')
  assert.deepEqual(pkg.dsh?.client?.inject, ['@deepseek-ai/dsh-client-ui-settings'])
  assert.equal(pkg.exports?.['./client'], './client/client.js')
  assert.equal(pkg.dsh?.compatibility, undefined)
  assert.equal(pkg.engines, undefined)
  assert.equal(pkg.files.includes('test'), false)
  assert.equal(pkg.files.includes('node_modules'), false)
})

test('published files include both halves, patch, docs and readme', () => {
  for (const file of ['lib', 'client', 'docs', 'cordis.patch.yml', 'README.md', 'LICENSE']) {
    assert.ok(pkg.files.includes(file), `missing ${file}`)
  }
})

test('patch mounts the settings host and direct Streamable HTTP MCP client', () => {
  assert.ok(hostRow, 'host row is missing')
  assert.equal(hostRow.name, '@lolkda/dsh-wechat-devtools-mcp')

  assert.ok(mcpRow, 'mcp row is missing')
  assert.equal(mcpRow.name, '@deepseek-ai/dsh-mcp-client')
  assert.deepEqual(mcpRow.inject, ['credentials'])
  assert.equal(mcpRow.config?.serverName, 'wechat_devtools')
  assert.equal(mcpRow.config?.transport, 'streamable-http')
  assert.match(mcpRow.config?.url ?? '', /WECHAT_DEVTOOLS_MCP_URL/)
  assert.match(mcpRow.config?.url ?? '', /http:\/\/127\.0\.0\.1:43418\/mcp/)
  assert.equal(
    mcpRow.config?.headers?.Authorization,
    'Bearer ${credential:WECHAT_DEVTOOLS_MCP_TOKEN}',
  )
  assert.equal(mcpRow.config?.expandTemplates, true)
  assert.equal(mcpRow.config?.toolLoading, 'on-demand')
  assert.equal(mcpRow.config?.failOnStartupError, false)
  assert.equal(mcpRow.config?.toolCallTimeoutMs, 120000)
  assert.equal(rows.length, 2)
})

test('patch is static and contains no secret or platform path', () => {
  assert.doesNotMatch(rawPatch, /\/usr\/local\/bin/)
  assert.doesNotMatch(rawPatch, /--token\s+\S+/)
  assert.doesNotMatch(rawPatch, /(?<![A-Za-z])[A-Za-z0-9]{32,}(?![A-Za-z])/)
})

test('README documents prerequisites and first-connection authorization', () => {
  const readme = read('README.md')
  for (const marker of [
    'dsh-mcp-client',
    'project.config.json',
    'touristappid',
    '复制 MCP 配置',
    '服务端口',
    'OpenSSH Client',
    '登录',
    'load_tools',
  ]) {
    assert.ok(readme.includes(marker), `README is missing ${marker}`)
  }
})

test('npm pack contains runtime files and no tests or lockfile', () => {
  const output = execFileSync('npm', ['pack', '--dry-run', '--json'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const [pack] = JSON.parse(output)
  const files = pack.files.map((file) => file.path)

  for (const expected of [
    'package.json',
    'cordis.patch.yml',
    'lib/index.js',
    'lib/constants.js',
    'lib/credentials.js',
    'lib/mcp-status.js',
    'lib/routes.js',
    'lib/tunnel.js',
    'client/client.js',
    'docs/specs/wechat-devtools-mcp.md',
    'README.md',
    'LICENSE',
  ]) {
    assert.ok(files.includes(expected), `${expected} is missing from npm pack`)
  }
  assert.ok(!files.some((file) => file.startsWith('test/')), 'tests must not be published')
  assert.ok(!files.some((file) => file === 'package-lock.json'), 'lockfile must not be published')
  assert.ok(!files.some((file) => file.startsWith('node_modules/')), 'node_modules must not be published')
})
