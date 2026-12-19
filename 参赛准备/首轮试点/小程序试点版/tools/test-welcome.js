const { test } = require('node:test')
const assert = require('node:assert/strict')
const store = require('../aimatch/utils/store')

function launch (context) {
  let welcome
  const routes = []
  global.Page = config => { welcome = config }
  global.wx = { switchTab: options => routes.push(options.url), showToast () {} }
  const entry = require.resolve('../aimatch/pages/welcome/index.js')
  delete require.cache[entry]
  require(entry)
  welcome.setData = patch => Object.assign(welcome.data, patch)
  context.mock.timers.enable({ apis: ['setTimeout'] })
  return { welcome, routes }
}

test('已注册账号冷启动同步与 1.5 秒开屏并行，直接进入首页', async context => {
  const { welcome, routes } = launch(context)
  const sync = context.mock.method(store, 'sync', async () => ({ me: { role: 'client' } }))
  const pending = welcome.connect(true)
  assert.equal(sync.mock.callCount(), 1)
  await Promise.resolve()
  context.mock.timers.tick(1499)
  assert.equal(welcome.data.screen, 'splash')
  assert.deepEqual(routes, [])
  context.mock.timers.tick(1)
  await pending
  assert.deepEqual(routes, ['/pages/needs/list/index'])
})

test('慢连接满 1.5 秒结束开屏，注册必须确认身份与资料展示，防止重复提交', async context => {
  const { welcome, routes } = launch(context)
  const session = Promise.withResolvers()
  context.mock.method(store, 'sync', () => session.promise)
  const register = context.mock.method(store, 'execute', async () => ({ registered: true }))
  const pending = welcome.connect(true)
  context.mock.timers.tick(1500)
  assert.equal(welcome.data.screen, 'connecting')
  session.resolve({ registrationRequired: true })
  await pending
  assert.equal(welcome.data.screen, 'register')
  const role = value => welcome.onRole({ currentTarget: { dataset: { role: value } } })
  role('client')
  welcome.setData({ company: '企业示例', accepted: true })
  role('provider')
  welcome.setData({ nickname: '小凡', direction: '网页设计' })
  await welcome.onRegister()
  assert.equal(register.mock.callCount(), 0)
  welcome.onAccept({ detail: { value: ['public'] } })
  await Promise.all([welcome.onRegister(), welcome.onRegister()])
  assert.equal(register.mock.callCount(), 1)
  assert.deepEqual(register.mock.calls[0].arguments, ['register', { name: '小凡', role: 'provider', direction: '网页设计', accepted: true, policy: require('../aimatch/config/constants').PRIVACY_VERSION }])
  assert.deepEqual(routes, ['/pages/needs/list/index'])
})

test('连接失败后允许重试，不重复播放开屏', async context => {
  const { welcome, routes } = launch(context)
  const sync = context.mock.method(store, 'sync', async () => { throw new Error('offline') })
  const pending = welcome.connect(true)
  context.mock.timers.tick(1500)
  await pending
  assert.equal(welcome.data.screen, 'error')
  sync.mock.mockImplementation(async () => ({ me: { role: 'provider' } }))
  await welcome.connect(false)
  assert.deepEqual(routes, ['/pages/needs/list/index'])
})
