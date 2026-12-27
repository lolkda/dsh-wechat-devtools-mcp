import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const source = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8')

test('client registers the settings section with a stable id and label', () => {
  assert.match(source, /name: 'settings\.section'/)
  assert.match(source, /id: 'dsh-wechat-devtools-mcp'/)
  assert.match(source, /LABEL = '微信开发者工具 MCP'/)
  assert.match(source, /label: \(\) => LABEL/)
  assert.match(source, /order: SECTION_ORDER/)
})

test('client calls every host endpoint', () => {
  for (const endpoint of ['/status', '/token', '/token/clear', '/tunnel']) {
    assert.match(source, new RegExp(endpoint.replace('/', '\\/')))
  }
})

test('client includes authorization, token, tunnel and OpenSSH guidance', () => {
  for (const marker of [
    'dsh-mcp-client',
    'authorization_pending',
    'MCP Token',
    'project.config.json',
    'touristappid',
    '--token',
    'ServerAliveInterval=30',
    'ExitOnForwardFailure=yes',
    '43418',
    '127.0.0.1',
    'Get-WindowsCapability -Online',
    'OpenSSH.Client',
    'mcp__wechat_devtools__load_tools',
  ]) {
    assert.ok(source.includes(marker), `missing client guidance: ${marker}`)
  }
})

test('client does not depend on UI primitives or Chrome-specific fixtures', () => {
  assert.doesNotMatch(source, /dsh-client-ui-primitives/)
  assert.doesNotMatch(source, /require\(['"]react-dom/)
  assert.doesNotMatch(source, /chrome\.exe/i)
})

test('client module registers its settings section and degrades on errors', async () => {
  const loaded = []
  const appended = []
  globalThis.window = {
    location: { hostname: '192.168.1.100' },
    __ModuleLoader__: {
      load(definition) {
        loaded.push(definition)
      },
    },
  }
  globalThis.document = {
    getElementById: () => null,
    createElement: (tag) => ({ tag, id: '', textContent: '', remove() {} }),
    head: { appendChild: (node) => appended.push(node) },
    body: { appendChild: () => {} },
    execCommand: () => true,
  }
  globalThis.localStorage = { getItem: () => null, setItem: () => {} }

  await import('../client/client.js')
  assert.equal(loaded.length, 1)
  assert.equal(loaded[0].id, '@lolkda/dsh-wechat-devtools-mcp')

  let presetStates = []
  let stateIndex = 0
  const React = {
    Component: class {
      constructor(props) {
        this.props = props
        this.state = { error: null }
      }
    },
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState(initial) {
      const index = stateIndex
      stateIndex += 1
      if (index < presetStates.length) return [presetStates[index], () => {}]
      return [typeof initial === 'function' ? initial() : initial, () => {}]
    },
    useEffect: () => {},
    useCallback: (fn) => fn,
  }

  const clientExports = loaded[0].factory((name) => {
    if (name === 'react') return React
    throw new Error(`unexpected require ${name}`)
  })
  assert.equal(clientExports.name, 'dsh-wechat-devtools-mcp')
  assert.deepEqual(clientExports.inject, ['slots'])

  let slotName
  let registration
  const ctx = {
    effect(fn) {
      fn()
    },
    slots: {
      inject(name, callback) {
        slotName = name
        return callback()
      },
      register(options, render) {
        registration = { options, render }
        return () => {}
      },
    },
  }
  clientExports.apply(ctx)
  assert.equal(slotName, 'settings.section')
  assert.equal(registration.options.name, 'settings.section')
  assert.equal(registration.options.id, 'dsh-wechat-devtools-mcp')
  assert.equal(registration.options.label(), '微信开发者工具 MCP')
  assert.equal(registration.options.order, 65)
  assert.equal(appended.length, 1)
  assert.equal(appended[0].id, 'dsh-wechat-devtools-mcp')
  assert.match(appended[0].textContent, /\.dswx-section/)

  const tree = registration.render()
  assert.equal(typeof tree.type, 'function')
  const broken = new tree.type({ children: tree.children[0] })
  broken.state = tree.type.getDerivedStateFromError(new Error('boom'))
  const fallback = broken.render()
  assert.equal(fallback.type, 'div')
  assert.equal(fallback.props.className, 'dswx-error')
  assert.match(fallback.children[0], /设置页渲染失败：boom/)

  const collectText = (node) => {
    if (typeof node === 'string') return node
    if (Array.isArray(node)) return node.map(collectText).join(' ')
    if (!node || typeof node !== 'object') return ''
    return collectText(node.children)
  }
  const findElement = (node, predicate) => {
    if (Array.isArray(node)) {
      for (const item of node) {
        const hit = findElement(item, predicate)
        if (hit !== undefined) return hit
      }
      return undefined
    }
    if (!node || typeof node !== 'object') return undefined
    if (predicate(node)) return node
    return findElement(node.children, predicate)
  }

  const Section = tree.children[0].type
  presetStates = [null, null, false, false, '状态接口失败', '', false, '', '', '', '', '']
  stateIndex = 0
  const failed = Section({})
  const alert = findElement(failed, (node) => node.type === 'div' && node.props?.role === 'alert')
  assert.ok(alert, 'failure alert is missing')
  assert.match(collectText(alert), /状态接口失败/)
  assert.ok(findElement(alert, (node) => node.type === 'button' && collectText(node).includes('重试')))
  assert.ok(findElement(failed, (node) => node.type === 'input' && node.props?.type === 'password'))

  presetStates = [
    {
      credential: { available: true, ref: 'WECHAT_DEVTOOLS_MCP_TOKEN', configured: true, source: 'stored', writable: true },
      mcp: {
        state: 'connected',
        reachable: true,
        endpoint: 'http://127.0.0.1:43418/mcp',
        error: null,
        hint: null,
        loginExpired: false,
        loginUser: { nickName: '测试用户' },
        skillVersion: '0.3.16',
        versionRelation: 'equal',
        warning: null,
      },
    },
    null,
    false,
    false,
    '',
    '',
    false,
    '',
    '',
    '',
    'root',
    '63824',
  ]
  stateIndex = 0
  const connected = Section({})
  assert.match(collectText(connected), /测试用户/)
  assert.match(collectText(connected), /0\.3\.16/)
  assert.match(collectText(connected), /63824/)
})
