const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { build, matchesProjectConfig } = require('./build.js')
const { cliReader } = require('../../AI直谈-运营后台/read-only.js')
const { cloudSource, writeScope } = require('../../AI直谈-运营后台/source.js')
const { materials } = require('../../小程序试点版/tools/verification-fixture.js')
const { PRIVACY_VERSION: policy } = require('../aimatch/config/constants.js')
const entry = path.resolve(__dirname, '../cloudfunctions/aimatchBeta/index.js')
const resolveModule = createRequire(entry)
const code = fs.readFileSync(entry, 'utf8')

function fixture (simulation = false, conflict = false) {
  const data = new Map([['pilot_v1', { label: '不可读写的原测试档案' }]])
  let retries = 0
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
    async runTransaction (task) {
      if (!conflict) return task(database)
      for (let attempt = 0; attempt < 10; attempt++) {
        const revision = data.get('beta_v1')?.room.revision
        const records = structuredClone(data)
        const result = await task({ collection: () => ({ doc: id => ({
          get: async () => ({ data: structuredClone(records.get(id) || null) }),
          set: async input => records.set(id, structuredClone(input.data)), remove: async () => records.delete(id)
        }) }) })
        if (revision !== data.get('beta_v1')?.room.revision) { retries++; continue }
        data.clear()
        for (const [id, record] of records) data.set(id, record)
        return result
      }
      throw new Error('事务重试耗尽')
    }
  }
  const device = identity => {
    const sdk = { init () {}, getWXContext: () => ({ OPENID: identity }), database: options => {
      assert.equal(options.throwOnNotFound, false)
      return database
    } }
    const context = { Buffer, exports: {}, console: { error () {} },
      process: { env: { CLIENT_OPENID: 'former-client', PROVIDER_OPENID: 'former-provider', AIMATCH_STORAGE: 'isolated-v2',
        AIMATCH_BETA_REVIEW: simulation ? 'simulation' : '' } },
      require: name => name === 'wx-server-sdk' ? sdk : resolveModule(name) }
    vm.runInNewContext(code, context)
    let active = ''
    return async (action, input = {}, revision = 0, viewer = active) => {
      const result = await context.exports.main({ action, data: input, revision, viewer })
      if (result.view) active = result.view.me.id
      if (result.registrationRequired) active = ''
      return result
    }
  }
  return { device, data, retries: () => retries }
}

function desk (data, target, failure) {
  const actor = { id: 'desk-only', name: '独立审核员', writable: true }
  const scope = writeScope({ AIMATCH_TARGET: target, AIMATCH_BACKUP_REVISION: String(data.get('beta_v1').room.revision) })
  const connection = records => ({
    collection (name) {
      assert.equal(name, 'aimatch_rooms')
      return { doc (id) {
        assert.match(id, /^beta_(?:v1|vrp_[a-f0-9]{24}|ops_v1_\d+)$/)
        return {
          get: async () => ({ data: records.has(id) ? [structuredClone(records.get(id))] : [] }),
          async update (changes) {
            assert.equal(id, 'beta_v1')
            for (const [field, value] of Object.entries(changes)) {
              assert.match(field, /^room\.(revision|opsLog|verifications|needs|reports|restrictedUsers)$/)
              records.get(id).room[field.slice(5)] = structuredClone(value)
            }
            return { updated: 1 }
          },
          async remove () {
            assert.match(id, /^beta_vrp_/)
            return { deleted: failure !== 'cleanup' && records.delete(id) ? 1 : 0 }
          },
          async create (value) {
            assert.match(id, /^beta_ops_v1_/)
            if (failure === 'audit' || records.has(id)) return { inserted: 0 }
            records.set(id, structuredClone(value))
            return { inserted: 1 }
          }
        }
      } }
    }
  })
  const database = { ...connection(data), async runTransaction (task) {
    const records = structuredClone(data)
    const result = await task(connection(records))
    data.clear()
    for (const [key, value] of records) data.set(key, value)
    return result
  } }
  const source = cloudSource(database, actor, scope, () => actor.name, true)
  const submit = (action, extra) => source.write({ action, id: target, revision: scope.revision, confirmed: true, note: '仅核对模拟数据', ...extra })
  return { ...source, submit }
}

const join = (member, role, name) => member('register', { role, name, direction: '网页开发', accepted: true, policy })
const business = { name: '内测需求方', city: '南昌', intro: '为小型制造企业提供产品展示服务' }
const resume = { name: '内测开发者', role: '网页开发', city: '南昌', techs: ['web_dev'] }
const small = { title: '企业产品网页制作', category: 'small', desc: '用虚构产品资料制作一个能在手机和电脑上浏览的网站，交付预览页面。', negotiable: true }
const switchTo = (member, owner, role, extra = {}) => member('switchRole', { owner, confirm: true, role, existing: true, ...extra })

test('多人模拟申请默认关闭，开启后只收已补全资料的企业模拟申请，微信用户不能自审', async () => {
  const proof = { ...materials(), betaSimulation: true }
  for (const enabled of [false, true]) {
    const { device, data } = fixture(enabled)
    const customer = device('company')
    const maker = device('maker')
    assert.equal((await join(customer, 'client', business.name)).view.me.reviewEnabled, enabled)
    assert.equal((await join(maker, 'provider', resume.name)).view.me.reviewEnabled, false)
    assert.ok((await maker('applyVerification', proof)).error)
    assert.ok((await customer('applyVerification', proof)).error)
    await customer('updateCompany', business)
    for (const changes of [{ betaSimulation: false }, { creditCode: '' }, { type: 'student' }, { images: Array(2).fill(proof.images[0]) }]) {
      assert.ok((await customer('applyVerification', { ...proof, ...changes })).error)
    }
    const attempt = await customer('applyVerification', proof)
    if (!enabled) assert.ok(attempt.error)
    else {
      const { id } = attempt.view.me.verifications[0]
      assert.equal(data.get('beta_v1').room.verifications[0].betaSimulation, true)
      for (const user of [customer, maker]) {
        assert.match((await user('reviewProof', { id })).error, /无审核权限/)
        assert.match((await user('reviewVerification', { id, status: 'approved' })).error, /无审核权限/)
      }
      assert.ok((await customer('withdrawVerification', { id })).value.ok)
    }
    assert.equal(data.get('beta_v1').room.verifications.length, 0)
    assert.equal(data.size, 2)
  }
})

test('多人审批限定记录、版本与回执；凭证或日志失败回滚；通过及撤销只影响企业级招募', async () => {
  const { device, data } = fixture(true)
  const customer = device('customer')
  const maker = device('maker')
  await join(customer, 'client', business.name)
  await join(maker, 'provider', resume.name)
  await customer('updateCompany', business)
  const enterprise = { ...small, category: 'enterprise', title: '模拟订单批量核对' }
  const smallId = (await customer('addNeed', small)).value.id
  const submitted = await customer('applyVerification', { ...materials(), betaSimulation: true })
  const { id } = submitted.view.me.verifications[0]
  const room = data.get('beta_v1').room
  const row = room.verifications[0]
  const file = 'beta_' + row.proofRef
  const review = desk(data, id)
  await assert.rejects(review.inspect(smallId), /授权/)
  await assert.rejects(review.submit('hide', { id: smallId }), /授权/)
  row.betaSimulation = 'true'
  await assert.rejects(review.inspect(id), /模拟申请/)
  row.betaSimulation = true
  const inspected = await review.inspect(id)
  assert.equal(inspected.creditCode, undefined)
  assert.deepEqual(inspected.images, materials().images)
  const approval = { receipt: inspected.receipt, betaSimulation: true, sourceChecked: true, ownerChecked: true }
  await assert.rejects(review.submit('approved', { ...approval, revision: 1 }), /更新/)
  await assert.rejects(review.submit('approved', { ...approval, betaSimulation: false }), /模拟核验/)
  await assert.rejects(review.submit('approved', { ...approval, ownerChecked: false }), /分别核实/)
  await assert.rejects(review.submit('approved', { ...approval, receipt: '旧回执' }), /凭证/)
  room.restrictedUsers.push(row.owner)
  await assert.rejects(review.submit('approved', approval), /未受限/)
  room.restrictedUsers.pop()
  for (const failure of ['audit', 'cleanup']) {
    const before = structuredClone(data)
    await assert.rejects(desk(data, id, failure).submit('approved', approval), /操作已取消/)
    assert.deepEqual(data, before)
  }
  const approved = await review.submit('approved', approval)
  assert.equal(approved.reviews[0].status, 'approved')
  assert.equal(data.has(file), false)
  assert.equal(data.get('beta_ops_v1_' + approved.revision).recordId, id)
  assert.doesNotMatch(JSON.stringify(approved), /proofRef|images|receipt|91000000A000000005/)
  const posted = await customer('addNeed', enterprise)
  assert.equal(posted.view.me.canPostEnterprise, true)
  assert.equal(posted.view.me.notices[0].title, '企业模拟审核 · 模拟通过')
  assert.doesNotMatch(JSON.stringify(posted.view.me.notices), /proofRef|receipt|desk-only|images/)
  assert.match(posted.view.companies[0].badges[0], /模拟/)
  assert.equal((await maker('sync')).view.needs.length, 2)
  await assert.rejects(review.read(), /备份版本/)
  await assert.rejects(review.submit('revoked', { revision: posted.view.revision }), /备份版本/)
  const after = await desk(data, id).submit('revoked')
  assert.equal(after.needs.find(item => item.id === posted.value.id).status, 'paused')
  assert.equal(after.totals.open, 1)
  assert.deepEqual((await customer('sync')).view.me.notices.map(item => item.title), ['企业模拟审核 · 已撤销'])
  const visible = (await maker('sync')).view.needs
  assert.equal(visible.length, 1)
  assert.equal(visible[0].id, smallId)
  assert.match((await customer('addNeed', enterprise)).error, /认证/)
  assert.equal(data.get('pilot_v1').label, '不可读写的原测试档案')
})

test('多人举报与隐私处理分开，限制和恢复仅针对授权身份，双身份相互切换受控', async () => {
  const { device, data } = fixture()
  const customer = device('customer')
  const maker = device('maker')
  await join(customer, 'client', business.name)
  await customer('updateCompany', business)
  const needId = (await customer('addNeed', small)).value.id
  const personal = (await join(maker, 'provider', resume.name)).view.me.id
  await maker('updateResume', resume)
  const company = (await switchTo(maker, personal, 'client', { existing: false, accepted: true, policy, name: '模拟团队' })).view.me.id
  await switchTo(maker, company, 'provider')
  const report = await maker('report', { kind: 'need', target: needId, category: '虚假信息', detail: '测试反馈，描述有误' })
  const record = desk(data, report.view.me.reports[0].id)
  assert.equal((await record.submit('handling')).totals.reports, 1)
  assert.equal((await record.submit('resolved')).totals.reports, 0)
  assert.equal((await customer('sync')).view.me.reports.length, 0)
  const current = (await maker('sync')).view
  assert.equal(current.me.reports[0].note, '仅核对模拟数据')
  const privacy = await maker('requestExit', { owner: personal, revision: current.revision, confirm: true, reason: '更正资料' })
  const request = desk(data, privacy.view.me.reports.find(item => item.category === '更正资料').id)
  assert.equal((await request.read()).totals.privacy, 1)
  await assert.rejects(request.submit('restrict'), /记录已失效/)
  const result = await request.submit('resolved')
  assert.equal(result.totals.privacy, 0)
  assert.equal(result.totals.users, 2)
  assert.equal(result.totals.profiles, 3)
  const user = desk(data, personal)
  assert.equal((await user.submit('restrict')).totals.restricted, 1)
  assert.ok((await maker('direct', { needId })).error)
  assert.match((await switchTo(maker, personal, 'client')).error, /受限/)
  assert.equal((await customer('sync')).view.providers.length, 0)
  assert.equal((await user.submit('release')).totals.restricted, 0)
  assert.equal((await customer('sync')).view.providers.length, 1)
  const need = desk(data, needId)
  assert.equal((await need.submit('hide')).totals.moderated, 1)
  assert.equal((await maker('sync')).view.needs.length, 0)
  assert.equal((await need.submit('restore')).totals.open, 1)
  assert.ok((await maker('direct', { needId })).value.id)
  const otherIdentity = desk(data, company)
  await otherIdentity.submit('restrict')
  const restricted = (await maker('sync')).view.me
  assert.equal(restricted.canSwitch, false)
  assert.equal(restricted.restricted, false)
  assert.match((await switchTo(maker, personal, 'client')).error, /受限/)
  await otherIdentity.submit('release')
  assert.equal((await switchTo(maker, personal, 'client')).view.me.id, company)
})

test('新版默认保护详细简历，授权只对一家企业有效，撤销立即生效，旧账号保留原设置', async () => {
  const { device, data } = fixture()
  const maker = device('resume-owner')
  const client = device('client')
  const other = device('other')
  await join(client, 'client', business.name)
  await join(other, 'client', '其他企业')
  await client('updateCompany', business)
  const needId = (await client('addNeed', small)).value.id
  assert.equal((await join(maker, 'provider', resume.name)).view.me.resumePrivate, true)
  const school = '虚构学校'
  await maker('updateResume', { ...resume, school, major: '专业示例', honors: '荣誉示例' })
  const profile = async member => (await member('sync')).view.providers[0]
  assert.equal((await profile(client)).school, undefined)
  const cid = (await maker('direct', { needId })).value.id
  await maker('shareResume', { cid, allow: true })
  assert.equal((await profile(client)).school, school)
  assert.equal((await profile(other)).major, undefined)
  await maker('shareResume', { cid, allow: false })
  assert.equal((await profile(client)).honors, undefined)
  delete data.get('beta_v1').room.providers[0].resumePrivate
  assert.equal((await profile(client)).school, school)
})

test('通知只给本人，跨身份只返回总数，旧回执不能清除新处理结果，内部备注不外发', async () => {
  const { device, data } = fixture()
  const customer = device('customer')
  const maker = device('maker')
  const owner = (await join(customer, 'client', business.name)).view.me.id
  await customer('updateCompany', business)
  const needId = (await customer('addNeed', small)).value.id
  const personal = (await join(maker, 'provider', resume.name)).view.me.id
  const cid = (await maker('direct', { needId })).value.id
  await customer('send', { cid, text: '仅本人看的聊天示例' })
  const report = await maker('report', { kind: 'need', target: needId, category: '虚假信息', detail: '需求描述需要确认' })
  const review = desk(data, report.view.me.reports[0].id)
  await review.submit('handling')
  const old = (await maker('sync')).view.me.notices[0]
  assert.equal(old.title, '举报反馈 · 核实中')
  assert.equal((await customer('sync')).view.me.noticeUnread, 0)
  assert.ok((await customer('readNotices', { owner, ids: [old.id] })).error)
  await review.submit('resolved', { note: '仅本人看的处理意见' })
  assert.match((await maker('readNotices', { owner: personal, ids: [old.id] })).error, /更新/)
  const alternate = (await switchTo(maker, personal, 'client', { existing: false, accepted: true, policy, name: '模拟接单团队' })).view
  assert.equal(alternate.me.otherUnread, 2)
  assert.equal(alternate.me.notices.length, 0)
  assert.doesNotMatch(JSON.stringify(alternate), /仅本人看的|需求描述需要确认/)
  const current = (await switchTo(maker, alternate.me.id, 'provider')).view
  assert.equal(current.me.notices[0].reply, '仅本人看的处理意见')
  const acknowledged = await maker('readNotices', { owner: personal, ids: [current.me.notices[0].id] })
  assert.equal(acknowledged.view.me.noticeUnread, 0)
  assert.equal(acknowledged.view.convs[0].unread, 1)
  assert.equal((await switchTo(maker, personal, 'client')).view.me.otherUnread, 1)
  const hide = desk(data, needId)
  await hide.submit('hide', { note: '不公开的内部核对备注' })
  const hidden = (await customer('sync')).view
  assert.equal(hidden.me.notices[0].title, '需求已下架')
  assert.doesNotMatch(JSON.stringify(hidden), /不公开的内部核对备注|仅本人看的处理意见|需求描述需要确认/)
  await hide.submit('restore')
  assert.equal((await customer('sync')).view.me.notices[0].title, '需求已解除下架')
  await desk(data, owner).submit('restrict')
  const restricted = (await customer('sync')).view.me
  assert.equal(restricted.notices[0].title, '当前身份已受限')
  assert.equal((await customer('readNotices', { owner, ids: restricted.notices.map(item => item.id) })).view.me.noticeUnread, 0)
  await desk(data, owner).submit('release')
  assert.equal((await customer('sync')).view.me.notices[0].title, '当前身份已解除限制')
})

test('履约申诉和隐私申请分开提醒，隐私回复不等于已注销', async () => {
  const { device, data } = fixture()
  const client = device('client')
  const maker = device('maker')
  await join(client, 'client', business.name)
  await client('updateCompany', business)
  const needId = (await client('addNeed', small)).value.id
  const owner = (await join(maker, 'provider', resume.name)).view.me.id
  const cid = (await maker('direct', { needId })).value.id
  const trial = await client('trial', { cid, samples: '首页', criteria: '可以预览' })
  const msgId = trial.view.convs[0].messages.at(-1).id
  const accepted = await maker('answer', { cid, msgId, accept: true })
  const evidence = resolveModule('./utils/cooperation.js').evidence(accepted.view.convs[0], msgId)
  const report = await maker('report', { kind: 'chat', target: cid, category: '履约申诉', issue: '进度延期',
    consent: true, evidence, msgId, detail: '模拟延期情况说明' })
  await desk(data, report.view.me.reports[0].id).submit('handling')
  const current = (await maker('sync')).view
  assert.equal(current.me.notices[0].title, '履约申诉 · 核实中')
  const privacy = await maker('requestExit', { owner, revision: current.revision, confirm: true, reason: '退出内测并注销' })
  await desk(data, privacy.view.me.reports[0].id).submit('resolved')
  const me = (await maker('sync')).view.me
  assert.equal(me.noticeUnread, 2)
  assert.match(me.notices[0].hint, /不代表资料已删除/)
  assert.equal(me.notices[0].page, 'privacy')
  assert.equal((await client('sync')).view.me.notices.length, 0)
})

test('模拟事务竞争：重复发布与重发消息只写一次，双方同时发信不互相覆盖，超限不落库', async () => {
  const { device, data, retries } = fixture(false, true)
  const customer = device('client')
  const maker = device('maker')
  await Promise.all([join(customer, 'client', business.name), join(maker, 'provider', resume.name)])
  await customer('updateCompany', business)
  const proposal = { ...small, requestId: 'request1-abcdefghij' }
  const results = await Promise.all([customer('addNeed', proposal), customer('addNeed', proposal)])
  assert.equal(results[0].value.id, results[1].value.id)
  assert.equal(results.filter(result => result.value.repeated).length, 1)
  assert.equal(data.get('beta_v1').room.needs.length, 1)
  assert.match((await customer('addNeed', { ...proposal, title: '另一条不同内容' })).error, /内容已变化/)
  const cid = (await maker('direct', { needId: results[0].value.id })).value.id
  const message = { cid, text: '求职者只发送一次', requestId: 'request2-abcdefghij' }
  await Promise.all([maker('send', message), maker('send', message), customer('send', { ...message, text: '企业同步发送' })])
  assert.ok(retries() >= 3)
  const thread = (await maker('sync')).view.convs[0]
  assert.equal(thread.messages.length, 2)
  assert.equal(thread.unread, 1)
  assert.equal((await customer('sync')).view.convs[0].unread, 1)
  assert.doesNotMatch(JSON.stringify(thread), /request2|fingerprint/)
  const room = data.get('beta_v1').room
  room.filler = '0'.repeat(299940 - Buffer.byteLength(JSON.stringify(room)))
  const before = structuredClone(room)
  assert.match((await maker('replyText', { cid, msgId: 1, text: '不应写入'.repeat(80), requestId: 'request3-abcdefghij' })).error, /数据已满/)
  assert.deepEqual(data.get('beta_v1').room, before)
})

test('允许开发者工具补全默认项，但拒绝改变项目、打包范围或编译设置', () => {
  const expected = { appid: 'test', miniprogramRoot: 'aimatch/', cloudfunctionRoot: 'cloudfunctions/', setting: { urlCheck: true } }
  const actual = { ...expected, packOptions: { include: [], ignore: [] }, setting: { minifyWXSS: true, urlCheck: true } }
  assert.equal(matchesProjectConfig(actual, expected), true)
  for (const changes of [
    { appid: 'other' }, { miniprogramRoot: './' }, { cloudfunctionRoot: 'other/' }, { setting: { urlCheck: false } },
    { packOptions: { include: ['extra.js'], ignore: [] } }, { setting: { urlCheck: true, minifyWXSS: false } }, { unknown: true }
  ]) assert.equal(matchesProjectConfig({ ...actual, ...changes }, expected), false)
})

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
      assert.equal(page.data.list.length, 0)
      assert.match(page.data.missingBasics, role === 'client' ? /企业简介/ : /专业技能/)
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
  assert.equal(second.view.providers.length, 0)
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
  await customer('updateCompany', business)
  assert.match((await customer('addNeed', { ...small, category: 'enterprise' })).error, /认证/)
  const needId = (await customer('addNeed', small)).value.id
  assert.equal((await maker('sync')).view.needs[0].id, needId)
  const cid = (await maker('direct', { needId })).value.id
  await maker('send', { cid, text: '仅双方可见的交付问题' })
  const received = (await customer('sync')).view
  assert.equal(received.convs[0].unread, 1)
  assert.equal(received.providers[0].recommendable, false)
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

test('企业新发、重发均校验资料；可补填、撤销，原有企业认证规则不变', async () => {
  const { device } = fixture()
  const customer = device('client')
  await join(customer, 'client', business.name)
  for (const category of ['small', 'enterprise']) {
    assert.match((await customer('addNeed', { ...small, category })).error, /所在城市、企业简介/)
  }
  await customer('updateCompany', { ...business, intro: '  ' })
  assert.match((await customer('addNeed', small)).error, /企业简介/)
  assert.equal((await customer('updateCompany', business)).view.me.missingBasics.length, 0)
  const needId = (await customer('addNeed', small)).value.id
  assert.match((await customer('updateCompany', { ...business, city: ' ' })).error, /在招/)
  await customer('setNeedStatus', { needId, status: 'closed' })
  await customer('updateCompany', { ...business, city: ' ' })
  assert.match((await customer('setNeedStatus', { needId, status: 'open' })).error, /所在城市/)
  await customer('updateCompany', business)
  assert.ok((await customer('setNeedStatus', { needId, status: 'open' })).value.ok)
})

test('求职者只保存部分简历不推荐，补齐即恢复，删除必要项或受限后退出推荐', async () => {
  const { device, data } = fixture()
  const customer = device('client')
  const maker = device('maker')
  await join(customer, 'client', business.name)
  await customer('updateCompany', business)
  const needId = (await customer('addNeed', small)).value.id
  const providerId = (await join(maker, 'provider', resume.name)).view.me.id
  for (const partial of [{ ...resume, city: '  ' }, { ...resume, techs: [] }]) {
    assert.ok((await maker('updateResume', partial)).view.me.missingBasics.length)
    assert.equal((await customer('sync')).view.providers.length, 0)
    assert.match((await customer('inviteProvider', { providerId, needId })).error, /推荐/)
  }
  assert.equal((await maker('updateResume', resume)).view.me.missingBasics.length, 0)
  assert.equal((await customer('sync')).view.providers[0].recommendable, true)
  await maker('updateResume', { ...resume, techs: [] })
  assert.equal((await customer('sync')).view.providers.length, 0)
  await maker('updateResume', resume)
  data.get('beta_v1').room.restrictedUsers.push(providerId)
  assert.equal((await customer('sync')).view.providers.length, 0)
})

test('同一微信两种身份分别保存，不能互相邀请、接自己的需求或用过期窗口写入', async () => {
  const { device, data } = fixture()
  const member = device('both')
  const other = device('other')
  const enterprise = (await join(member, 'client', business.name)).view.me.id
  await member('updateCompany', business)
  const ownNeed = (await member('addNeed', small)).value.id
  const otherId = (await join(other, 'provider', '另一名求职者')).view.me.id
  await other('updateResume', { ...resume, name: '另一名求职者' })
  const cid = (await other('direct', { needId: ownNeed })).value.id
  await other('send', { cid, text: '仅企业身份的消息' })
  await member('toggleTalent', { providerId: otherId })
  const create = { existing: false, accepted: true, policy, name: resume.name, direction: resume.role }
  assert.ok((await switchTo(member, enterprise, 'provider', { ...create, accepted: false })).error)
  assert.ok((await switchTo(member, otherId, 'provider', create)).error)
  assert.equal((await member('sync')).view.me.id, enterprise)
  const switched = (await switchTo(member, enterprise, 'provider', create)).view
  assert.equal(switched.me.hasOtherRole, true)
  assert.equal(switched.convs.length + switched.needs.length + switched.me.savedTalents.length, 0)
  assert.ok((await member('direct', { needId: ownNeed })).error)
  assert.ok((await member('updateResume', resume, 0, enterprise)).error)
  const personal = switched.me.id
  await member('updateResume', resume)
  assert.equal((await device('both')('sync')).view.me.id, personal)
  const back = (await switchTo(member, personal, 'client')).view
  assert.equal(back.me.id, enterprise)
  assert.equal(back.companies[0].intro, business.intro)
  assert.equal(back.convs[0].messages[0].text, '仅企业身份的消息')
  assert.equal(back.me.savedTalents[0], otherId)
  assert.equal(back.providers.length, 1)
  assert.equal(back.providers[0].id, otherId)
  assert.ok((await member('inviteProvider', { providerId: personal, needId: ownNeed })).error)
  assert.ok((await switchTo(member, enterprise, 'provider', create)).error)
  const again = (await switchTo(member, enterprise, 'provider')).view
  assert.equal(again.providers[0].techs[0], 'web_dev')
  assert.equal(again.me.id, personal)
  assert.equal(data.get('beta_v1').room.providers.length, 2)
  assert.equal(data.get('beta_v1').room.companies.length, 1)
  data.get('beta_v1').room.restrictedUsers.push(enterprise)
  assert.match((await switchTo(member, personal, 'client')).error, /受限/)
})

test('先求职后创建企业不多占微信名额，注销无业务的企业身份保留简历', async () => {
  const { device } = fixture()
  const member = device('maker')
  const personal = (await join(member, 'provider', resume.name)).view.me.id
  await member('updateResume', resume)
  for (let index = 1; index < 20; index++) await join(device('person' + index), 'provider', '成员' + index)
  const company = (await switchTo(member, personal, 'client', { existing: false, accepted: true, policy, name: business.name })).view
  assert.equal(company.providers.length, 0)
  assert.match((await join(device('extra'), 'provider', '超额成员')).error, /已满/)
  const closed = await member('closeAccount', { owner: company.me.id, confirm: true, revision: company.revision, phrase: '确认注销' })
  assert.ok(closed.value.closed)
  const preserved = (await member('sync')).view
  assert.equal(preserved.me.id, personal)
  assert.equal(preserved.me.hasOtherRole, false)
  assert.equal(preserved.providers[0].city, resume.city)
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
  assert.equal(data.get('beta_v1').room.providers.length, 10)
  assert.equal((await device('member0')('sync')).view.providers.length, 0)
  for (let index = 1; index < 20; index += 2) {
    await device('member' + index)('updateResume', { ...resume, name: '虚构成员' + index })
  }
  assert.equal((await device('member0')('sync')).view.providers.length, 10)
  data.set('beta_v1', { schema: 'unknown' })
  assert.ok((await join(device('member0'), 'provider', '拒绝覆盖')).error)
  assert.deepEqual(data.get('beta_v1'), { schema: 'unknown' })
})

function miniProgram (context, member) {
  const clientRoot = path.resolve(__dirname, '../aimatch') + path.sep
  const reset = () => {
    for (const filename of Object.keys(require.cache)) if (filename.startsWith(clientRoot)) delete require.cache[filename]
  }
  const visited = []
  const launched = []
  const warnings = []
  const application = { matchNeed: '', focusNeed: '' }
  const badges = []
  let current, confirm = false
  reset()
  global.wx = {
    setTabBarBadge (options) { badges.push(options.text) }, removeTabBarBadge () { badges.push('') },
    cloud: { init () {}, async callFunction ({ data }) {
      return { result: await member(data.action, data.data, data.revision, data.viewer) }
    } },
    getStorageSync () {}, navigateBack () { visited.push('back') }, navigateTo (options) { visited.push(options.url) },
    reLaunch (options) { launched.push(options.url) }, showToast (options) { warnings.push(options.title) },
    showModal (options) { options.success({ confirm }) }, setNavigationBarTitle () {}, pageScrollTo () {}
  }
  global.getApp = () => application
  global.App = definition => Object.assign(application, definition)
  require('../aimatch/app.js')
  const pages = []
  global.Page = definition => {
    current = definition
    pages.push(current)
    current.setData = function (values, done) { Object.assign(this.data, values); if (done) done() }
  }
  const open = async (name, query = {}) => {
    const file = require.resolve(`../aimatch/pages/${name}/index.js`)
    delete require.cache[file]
    require(file)
    const page = current
    if (page.onLoad) page.onLoad(query)
    if (page.onShow) await page.onShow()
    return page
  }
  context.after(() => {
    for (const page of pages) if (page.onUnload) page.onUnload()
    reset()
    delete global.wx
    delete global.getApp
    delete global.App
    delete global.Page
  })
  return { open, visited, launched, warnings, badges, application, clientRoot, setConfirm (value) { confirm = value } }
}

test('实际首页筛选和消息页：空聊天、收藏、分项目推荐、清空、已读、身份未读和按需发布', async context => {
  const { device, data } = fixture()
  const member = device('market')
  const maker = device('maker')
  const buyer = device('buyer')
  const { open, visited, badges, setConfirm } = miniProgram(context, member)
  const store = require('../aimatch/utils/store.js')
  const client = (await join(member, 'client', business.name)).view.me.id
  await member('updateCompany', business)
  const person = (await join(maker, 'provider', resume.name)).view.me.id
  await maker('updateResume', resume)
  const event = dataset => ({ currentTarget: { dataset } })
  const home = await open('needs/list')
  assert.equal(home.data.hasFilters, false)
  home.onInvite(event({ id: person }))
  assert.equal(visited.pop(), '/pages/needs/publish/index')
  const first = (await member('addNeed', small)).value.id
  const second = (await member('addNeed', { ...small, title: '项目二网页制作' })).value.id
  const chat = (await maker('direct', { needId: first })).value.id
  await home.onShow()
  await home.onBookmark(event({ id: person }))
  home.onKind(event({ kind: 'saved' }))
  home.onFreshOnly()
  assert.equal(home.data.list[0].id, person)
  await maker('send', { cid: chat, text: '这个项目可以沟通' })
  await home.onShow()
  assert.equal(home.data.list.length, 0)
  home.onProject({ detail: { value: home.data.projects.findIndex(project => project.id === second) } })
  assert.equal(home.data.list[0].id, person)
  home.resetFilters()
  assert.equal(home.data.hasFilters, false)
  assert.equal(home.data.selectedId, second)
  home.onInvite(event({ id: person }))
  assert.match(visited.pop(), new RegExp('needId=' + second + '$'))
  home.onHide()
  await desk(data, first).submit('hide')
  await member('setNeedStatus', { needId: second, status: 'closed' })
  const manage = await open('me/needs')
  assert.equal(manage.data.hiddenCount, 1)
  assert.equal(manage.data.closedCount, 1)
  const inbox = await open('messages/list')
  assert.equal(badges.at(-1), '2')
  assert.equal(inbox.data.list[0].closedLabel, '平台下架')
  inbox.toggleNotices()
  await inbox.onNotice(event({ id: inbox.data.notices[0].id }))
  assert.equal(visited.pop(), '/pages/needs/detail/index?id=' + first)
  assert.equal(badges.at(-1), '1')
  await desk(data, first).submit('restore')
  await inbox.onShow()
  await inbox.onNotice(event({ all: true }))
  assert.equal(inbox.data.noticeUnread, 0)
  assert.equal(inbox.data.unreadCount, 1)
  inbox.onHide()
  await store.execute('switchRole', { owner: client, existing: false, role: 'provider', name: resume.name,
    direction: resume.role, accepted: true, confirm: true, policy })
  await join(buyer, 'client', '模拟发布企业')
  await buyer('updateCompany', business)
  const needId = (await buyer('addNeed', small)).value.id
  const thread = (await store.execute('direct', { needId })).id
  const listings = await open('needs/list')
  listings.onFreshOnly()
  assert.equal(listings.data.list[0].id, needId)
  const personal = await open('messages/list')
  assert.equal(personal.data.list.length, 0)
  assert.equal(personal.data.otherUnread, 1)
  assert.equal(personal.data.notices.length, 0)
  assert.equal(badges.at(-1), '1')
  await store.execute('send', { cid: thread, text: '我有兴趣' })
  await listings.onShow()
  assert.equal(listings.data.list.length, 0)
  listings.clearFilters()
  assert.equal(listings.data.list[0].contacted, true)
  assert.equal(listings.data.hasFilters, false)
  setConfirm(true)
  await personal.onOtherRole()
  assert.equal(store.getMe().id, client)
})

test('浏览页定时显示当前身份的新私聊，关闭保留未读，点提示打开对应会话', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  const { device } = fixture()
  const employer = device('banner-employer')
  const developer = device('banner-developer')
  const { open, visited, badges, launched } = miniProgram(context, employer)
  const client = (await join(employer, 'client', business.name)).view.me.id
  await employer('updateCompany', business)
  await join(developer, 'provider', resume.name)
  const need = (await employer('addNeed', small)).value.id
  const cid = (await developer('direct', { needId: need })).value.id
  await developer('send', { cid, text: '浏览前已有的未读' })

  const home = await open('needs/list')
  assert.equal(home.data.messageNotice, null)
  assert.equal(badges.at(-1), '1')
  const poll = async () => {
    context.mock.timers.tick(5000)
    await new Promise(resolve => setImmediate(resolve))
  }
  await employer('send', { cid, text: '我自己发出的消息' })
  await poll()
  assert.equal(home.data.messageNotice, null)

  await developer('send', { cid, text: '想看一下试做安排' })
  await developer('send', { cid, text: '我今天可以沟通' })
  await poll()
  const firstBanner = home.data.messageNotice
  assert.deepEqual(firstBanner, { cid, messageId: 4, sender: resume.name, preview: '我今天可以沟通', count: 2 })
  assert.equal(badges.at(-1), '3')
  await poll()
  assert.equal(home.data.messageNotice, firstBanner)

  let definition
  global.Component = spec => { definition = spec }
  context.after(() => { delete global.Component })
  require('../aimatch/components/message-banner/index.js')
  const banner = { ...definition.methods, data: { ...definition.data },
    setData (patch) { Object.assign(this.data, patch) } }
  const show = notice => {
    banner.data.notice = notice
    definition.properties.notice.observer.call(banner, notice)
  }
  show(firstBanner)
  context.mock.timers.tick(7000)
  assert.equal(banner.data.visible, false)
  assert.equal((await employer('sync')).view.convs[0].unread, 3)
  show(firstBanner)
  banner.dismiss()
  assert.equal(banner.data.visible, false)
  assert.equal((await employer('sync')).view.convs[0].unread, 3)

  await developer('send', { cid, text: '这是下一条新消息' })
  await poll()
  show(home.data.messageNotice)
  assert.equal(banner.data.visible, true)
  assert.equal(home.data.messageNotice.preview, '这是下一条新消息')
  banner.open()
  assert.equal(visited.pop(), '/pages/chat/index?cid=' + encodeURIComponent(cid))
  assert.equal(banner.data.visible, false)

  const alternate = await employer('switchRole', { owner: client, existing: false, role: 'provider', name: resume.name,
    direction: resume.role, accepted: true, confirm: true, policy })
  assert.equal(alternate.error, undefined)
  assert.equal(alternate.view.me.role, 'provider')
  assert.equal((await developer('send', { cid, text: '另一身份的消息' })).error, undefined)
  await poll()
  assert.equal(home.data.messageNotice, null)
  assert.equal(launched.pop(), '/pages/welcome/index')
  home.onHide()
  await home.onShow()
  assert.equal(home.data.messageNotice, null)
  assert.equal(badges.at(-1), '5')
  home.onHide()
  assert.equal((await switchTo(employer, alternate.view.me.id, 'client')).error, undefined)
  await home.onShow()
  assert.equal(launched.pop(), '/pages/welcome/index')
  await home.onShow()
  assert.equal(home.data.messageNotice, null)

  const nextNeed = (await employer('addNeed', { ...small, title: '第二个网页项目' })).value.id
  const newChat = (await developer('direct', { needId: nextNeed })).value.id
  await developer('send', { cid: newChat, text: '第一次联系' })
  await poll()
  assert.deepEqual(home.data.messageNotice, { cid: newChat, messageId: 1, sender: resume.name, preview: '第一次联系', count: 1 })
  await developer('recallText', { cid: newChat, msgId: 1 })
  await poll()
  assert.equal(home.data.messageNotice, null)
})

test('实际客户端响应丢失后重试不重复发布，成功后有意再次发布不合并', async context => {
  const { device, data } = fixture()
  const member = device('lost-reply')
  let dropped = false
  const { warnings } = miniProgram(context, async (...args) => {
    const result = await member(...args)
    if (args[0] === 'addNeed' && !dropped) { dropped = true; throw new Error('响应丢失') }
    return result
  })
  await join(member, 'client', business.name)
  await member('updateCompany', business)
  const store = require('../aimatch/utils/store.js')
  await store.sync()
  assert.equal(await store.execute('addNeed', small), null)
  assert.equal(warnings.pop(), '响应丢失')
  assert.equal((await store.execute('addNeed', small)).repeated, true)
  assert.equal(data.get('beta_v1').room.needs.length, 1)
  assert.ok((await store.execute('addNeed', small)).id)
  assert.equal(data.get('beta_v1').room.needs.length, 2)
})

test('实际我的、欢迎、发布与简历页：首次开通、取消切换、来回切换、缺项跳转及保留预览', async context => {
  const { device, data } = fixture(true)
  const member = device('switch-page')
  const peer = device('nearby-maker')
  const { open, visited, launched, warnings, application, clientRoot, setConfirm } = miniProgram(context, member)
  application.matchNeed = 'old'
  application.focusNeed = 'old'
  await join(member, 'client', business.name)
  const store = require('../aimatch/utils/store.js')
  const publish = await open('needs/publish')
  publish.setData({ preview: { proposal: small } })
  await publish.onSubmit()
  assert.equal(visited.pop(), '/pages/me/company/index')
  assert.equal(store.myNeeds().length, 0)
  const trust = await open('me/trust')
  const edit = { currentTarget: { dataset: { type: 'company' } } }
  assert.equal(trust.data.enabled, true)
  trust.onEdit(edit)
  assert.equal(visited.pop(), '/pages/me/company/index')
  trust.onHide()
  await store.execute('updateCompany', business)
  await publish.onShow()
  assert.equal(publish.data.missingBasics, '')
  assert.equal(publish.data.preview.proposal.title, small.title)
  await trust.onShow()
  trust.onEdit(edit)
  assert.deepEqual(trust.data.documents.map(item => item.label), ['企业资料模拟图', '发布授权模拟图'])
  trust.files = materials().images
  trust.onSubmit()
  assert.equal(data.get('beta_v1').room.verifications.length, 0)
  setConfirm(true)
  let saved
  const save = trust.save.bind(trust)
  trust.save = (...args) => { saved = save(...args) }
  trust.onSubmit()
  await saved
  setConfirm(false)
  assert.equal(warnings.pop(), '已更新')
  const pendingReview = trust.data.rows[0].entry
  assert.equal(pendingReview.status, 'pending')
  const reviewer = desk(data, pendingReview.id)
  const { receipt } = await reviewer.inspect(pendingReview.id)
  await reviewer.submit('approved', { betaSimulation: true, receipt, sourceChecked: true, ownerChecked: true })
  await trust.onShow()
  assert.equal(trust.data.rows[0].entry.statusText, '内测模拟通过')
  trust.onHide()
  await publish.onShow()
  assert.equal(publish.data.verified, true)
  await reviewer.submit('revoked')
  await publish.onShow()
  assert.equal(publish.data.verified, false)
  const location = { latitude: 28.68, longitude: 115.89 }
  const place = { city: business.city, location, visible: true, travelKm: 10 }
  await store.execute('setLocation', place)
  const posted = await store.execute('addNeed', small)
  const maker = await join(peer, 'provider', resume.name)
  await peer('setLocation', place)
  const conversation = (await peer('direct', { needId: posted.id })).value.id
  await peer('send', { cid: conversation, text: '先了解需求' })
  const home = await open('needs/list')
  const nearby = await open('nearby')
  assert.equal(store.getConvs().length, 1)
  assert.equal(store.getProvider(maker.view.me.id).name, resume.name)
  assert.equal(home.data.list.length, 0)
  assert.equal(nearby.data.list.length, 0)
  await peer('updateResume', resume)
  await home.onShow()
  await nearby.onShow()
  assert.equal(home.data.list[0].id, maker.view.me.id)
  assert.equal(nearby.data.list[0].id, maker.view.me.id)
  await peer('updateResume', { ...resume, city: '' })
  await home.onShow()
  await nearby.onShow()
  assert.equal(home.data.list.length, 0)
  assert.equal(nearby.data.list.length, 0)
  assert.equal(store.getConvs().length, 1)
  home.onHide()
  nearby.onHide()
  const enterprise = await open('me')
  assert.equal(enterprise.data.me.betaVersion, resolveModule('./package.json').version)
  await enterprise.onSwitchIdentity()
  assert.equal(visited.pop(), '/pages/welcome/index?create=provider')
  enterprise.onHide()
  const create = await open('welcome', { create: 'provider' })
  assert.equal(create.data.role, 'provider')
  create.onCancel()
  assert.equal(visited.pop(), 'back')
  assert.equal(store.getMe().role, 'client')
  create.setData({ nickname: resume.name, direction: resume.role })
  await create.onRegister()
  assert.match(warnings.pop(), /协议/)
  create.onAccept({ detail: { value: ['public'] } })
  await create.onRegister()
  assert.equal(launched.pop(), '/pages/needs/list/index')
  assert.equal(store.getMe().role, 'provider')
  assert.equal(application.focusNeed + application.matchNeed, '')
  const personal = await open('me')
  assert.match(personal.data.missingBasics, /所在城市、至少一项专业技能/)
  const personalTrust = await open('me/trust')
  assert.equal(personalTrust.data.enabled, false)
  assert.equal(personalTrust.data.rows.length, 0)
  personalTrust.onHide()
  const editor = await open('me/resume')
  assert.equal(editor.data.nextSection, 'basic')
  await store.execute('updateResume', { ...resume, techs: [] })
  await editor.onShow()
  assert.equal(editor.data.nextSection, 'skills')
  await store.execute('updateResume', resume)
  await personal.onShow()
  assert.equal(personal.data.missingBasics, '')
  await personal.onSwitchIdentity()
  assert.equal(store.getMe().role, 'provider')
  setConfirm(true)
  await personal.onSwitchIdentity()
  assert.equal(store.getMe().role, 'client')
  assert.equal(launched.pop(), '/pages/needs/list/index')
  assert.deepEqual(warnings, [])
  const template = file => fs.readFileSync(path.join(clientRoot, 'pages', file, 'index.wxml'), 'utf8')
  assert.doesNotMatch(template('me') + template('pipeline'), /人才跟进|候选人对比|加入对比/)
  assert.match(template('me'), /wx:if="\{\{!isClient\}\}"[^>]+url="\/pages\/pipeline\/index"/)
  assert.match(template('needs/list'), /让更多企业看见你/)
})
