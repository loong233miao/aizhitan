const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { build } = require('./build.js')
const { cliReader } = require('../../AI直谈-运营后台/read-only.js')
const { PRIVACY_VERSION: policy } = require('../aimatch/config/constants.js')
const entry = path.resolve(__dirname, '../cloudfunctions/aimatchBeta/index.js')
const resolveModule = createRequire(entry)
const code = fs.readFileSync(entry, 'utf8')

function fixture () {
  const data = new Map([['pilot_v1', { label: '不可读写的原测试档案' }]])
  const database = {
    collection (collection) {
      assert.equal(collection, 'aimatch_rooms')
      return { doc (id) {
        assert.match(id, /^beta_(v1|(?:av|att|vrp)_[a-f0-9]{24}(_\d+)?)$/)
        return {
          get: async () => ({ data: structuredClone(data.get(id) || null) }),
          set: async input => data.set(id, structuredClone(input.data)),
          remove: async () => data.delete(id)
        }
      } }
    },
    runTransaction: async task => task(database)
  }
  const device = identity => {
    const sdk = { init () {}, getWXContext: () => ({ OPENID: identity }), database: options => {
      assert.equal(options.throwOnNotFound, false)
      return database
    } }
    const context = { Buffer, exports: {}, console: { error () {} },
      process: { env: { CLIENT_OPENID: 'former-client', PROVIDER_OPENID: 'former-provider', AIMATCH_STORAGE: 'isolated-v2' } },
      require: name => name === 'wx-server-sdk' ? sdk : resolveModule(name) }
    vm.runInNewContext(code, context)
    return (action, input = {}, revision = 0) => context.exports.main({ action, data: input, revision })
  }
  return { device, data }
}

const join = (member, role, name) => member('register', { role, name, direction: '网页开发', accepted: true, policy })

test('内测包可重复生成，三个客户端入口均指向多人云函数，未混入演示素材', () => {
  build(true)
  for (const file of ['utils/backend.js', 'components/profile-photo/index.js', 'utils/chat-voice.js']) {
    const contents = fs.readFileSync(path.resolve(__dirname, '../aimatch', file), 'utf8')
    assert.match(contents, /name: 'aimatchBeta'/)
    assert.doesNotMatch(contents, /name: 'aimatch'|pilot_v1/)
  }
  assert.doesNotMatch(code, /CLIENT_OPENID|PROVIDER_OPENID|pilot_v1|AIMATCH_STORAGE/)
  for (const file of ['aimatch/utils/seed.js', 'aimatch/utils/demo-previews.js', 'cloudfunctions/aimatchBeta/utils/seed.js']) {
    assert.equal(fs.existsSync(path.resolve(__dirname, '..', file)), false)
  }
})

test('实际注册页首次选择身份、勾选协议、进入不同首页，再打开直接登录', async context => {
  const { device } = fixture()
  const clientRoot = path.resolve(__dirname, '../aimatch') + path.sep
  const reset = () => {
    for (const filename of Object.keys(require.cache)) if (filename.startsWith(clientRoot)) delete require.cache[filename]
  }
  context.after(() => { reset(); delete global.wx; delete global.getApp; delete global.Page })
  for (const [identity, role] of [['former-client', 'provider'], ['former-provider', 'client']]) {
    const member = device(identity)
    for (const first of [true, false]) {
      reset()
      const tabs = []
      const warnings = []
      let page
      global.wx = {
        cloud: { init () {}, async callFunction ({ name, data }) {
          assert.equal(name, 'aimatchBeta')
          return { result: await member(data.action, data.data, data.revision) }
        } },
        switchTab: options => tabs.push(options.url), showToast: options => warnings.push(options.title), getStorageSync () {}
      }
      global.getApp = () => ({ syncBadge () {} })
      global.Page = definition => {
        page = definition
        page.setData = (values, done) => { Object.assign(page.data, values); if (done) done() }
      }
      require('../aimatch/pages/welcome/index.js')
      await page.connect(false)
      if (first) {
        assert.equal(page.data.screen, 'register')
        assert.equal(page.data.role, '')
        page.onRole({ currentTarget: { dataset: { role } } })
        page.setData({ company: '内测团队', nickname: '测试用户', direction: '网页设计' })
        await page.onRegister()
        assert.equal(tabs.length, 0)
        assert.match(warnings.pop(), /协议/)
        page.onAccept({ detail: { value: ['public'] } })
        await Promise.all([page.onRegister(), page.onRegister()])
      }
      assert.deepEqual(tabs, ['/pages/needs/list/index'])
      require('../aimatch/pages/needs/list/index.js')
      await page.onShow()
      assert.equal(page.data.homeRole, role)
      assert.equal(page.data.isClient, role === 'client')
      assert.equal(page.data.list.length, role === 'client' ? 1 : 0)
      assert.deepEqual(warnings, [])
      page.onUnload()
    }
  }
})

test('原双机账号均从空白注册页开始，可反选身份；再次进入保持本人身份', async () => {
  const { device, data } = fixture()
  const maker = device('former-client')
  const customer = device('former-provider')
  for (const member of [maker, customer]) assert.equal((await member('sync')).registrationRequired, true)
  assert.equal(data.size, 1)
  assert.ok((await maker('register', { role: 'provider', name: '测试', direction: '测试', accepted: true })).error)
  const first = await join(maker, 'provider', '原型设计师')
  assert.equal(first.view.me.role, 'provider')
  assert.equal(first.view.companies.length + first.view.needs.length + first.view.cases.length + first.view.convs.length, 0)
  assert.equal(first.view.providers.length, 1)
  const second = await join(customer, 'client', '内测团队')
  assert.equal(second.view.me.role, 'client')
  assert.equal(second.view.providers.length, 1)
  assert.equal((await join(maker, 'client', '重复注册')).view.me.role, 'provider')
  assert.equal((await device('former-client')('sync')).view.me.id, first.view.me.id)
  assert.equal((await device('former-provider')('sync')).view.me.id, second.view.me.id)
  assert.ok((await maker('switchRole', { role: 'client' })).error)
  assert.equal(data.get('pilot_v1').label, '不可读写的原测试档案')
  assert.equal(Object.keys(data.get('beta_v1').room.accounts).length, 2)
})

test('企业发布小型需求、求职者接单、双方消息和附件互通；第三人无法读会话或附件', async () => {
  const { device, data } = fixture()
  const customer = device('former-client')
  const maker = device('former-provider')
  const third = device('third')
  await join(customer, 'client', '内测需求方')
  await join(maker, 'provider', '内测开发者')
  await join(third, 'provider', '其他成员')
  const proposal = { title: '企业产品网页制作', category: 'small', desc: '用虚构产品资料制作一个能在手机和电脑上浏览的网站，交付预览页面。', negotiable: true }
  assert.ok((await customer('addNeed', { ...proposal, category: 'enterprise' })).error)
  const needId = (await customer('addNeed', proposal)).value.id
  assert.equal((await maker('sync')).view.needs[0].id, needId)
  const cid = (await maker('direct', { needId })).value.id
  await maker('send', { cid, text: '仅双方可见的交付问题' })
  assert.equal((await customer('sync')).view.convs[0].unread, 1)
  await customer('send', { cid, text: '先看首页样稿' })
  assert.equal((await maker('sync')).view.convs[0].messages.at(-1).text, '先看首页样稿')
  const content = Buffer.from('%PDF-1.4\n模拟文件内容\n%%EOF').toString('base64')
  const result = await maker('sendAttachment', { cid, name: '测试.pdf', type: 'file', content })
  const msgId = result.view.convs[0].messages.at(-1).id
  assert.equal((await customer('getAttachment', { cid, msgId })).value.content, content)
  assert.ok((await third('getAttachment', { cid, msgId })).error)
  assert.equal((await third('sync')).view.convs.length, 0)
  assert.ok(Array.from(data.keys()).some(id => id.startsWith('beta_att_')))
  const invitation = await customer('trial', { cid, samples: '首页', criteria: '可以预览' })
  const card = invitation.view.convs[0].messages.at(-1).id
  await maker('answer', { cid, msgId: card, accept: true })
  await maker('milestone', { cid, msgId: card, step: 'deliver', version: 0, note: '已预览' })
  const accepted = await customer('milestone', { cid, msgId: card, step: 'accept', version: 1, note: '确认可用' })
  assert.equal(accepted.view.companies[0].completed, 1)
  assert.equal(data.get('pilot_v1').label, '不可读写的原测试档案')
})

test('只读后台只查多人文档，空白时显示零，版本错误不回退到原双机版', async () => {
  const { device, data } = fixture()
  const reader = cliReader('aizhitan-test-fixture', async args => {
    const query = JSON.parse(JSON.parse(args[args.indexOf('--command') + 1])[0].Command)
    assert.equal(query.filter._id, 'beta_v1')
    assert.equal(query.projection.schema, 1)
    assert.equal(query.projection['room.privateContacts'], undefined)
    assert.equal(query.projection['room.convs.messages.text'], undefined)
    return JSON.stringify({ data: { results: [data.has('beta_v1') ? [data.get('beta_v1')] : []] } })
  }, true)
  assert.equal((await reader.read()).totals.users, 0)
  await join(device('former-provider'), 'client', '内测团队')
  assert.equal((await reader.read()).totals.companies, 1)
  assert.equal(reader.actor.writable, false)
  await assert.rejects(reader.write(), /只读/)
  data.set('beta_v1', { schema: 'wrong' })
  await assert.rejects(reader.read(), /版本不匹配/)
})

test('二十名独立注册用户达到上限后仅阻止新注册；数据格式不匹配时不覆盖', async () => {
  const { device, data } = fixture()
  for (let index = 0; index < 20; index++) {
    const member = device('member' + index)
    assert.ok((await join(member, index % 2 ? 'provider' : 'client', '虚构成员' + index)).value.registered)
  }
  assert.match((await join(device('extra'), 'client', '新成员')).error, /名额已满/)
  assert.equal((await device('member0')('sync')).view.providers.length, 10)
  data.set('beta_v1', { schema: 'unknown' })
  assert.ok((await join(device('member0'), 'provider', '拒绝覆盖')).error)
  assert.deepEqual(data.get('beta_v1'), { schema: 'unknown' })
})
