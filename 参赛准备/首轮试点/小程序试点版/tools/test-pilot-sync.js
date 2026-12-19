const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const room = require('../cloudfunctions/aimatch/utils/room')
const { verified, materials } = require('./verification-fixture')

function mockCloud (storage = {}) {
  const record = storage.verified ? { room: verified(room.fresh(true)) } : {}
  const uploads = new Map()
  const db = {
    runTransaction: callback => callback(db),
    collection (name) {
      assert.equal(name, 'aimatch_rooms')
      return { doc: id => {
        if (id !== 'pilot_v1') {
          assert.match(id, /^(av|att|vrp)_[a-f0-9]{24}(_\d+)?$/)
          return {
            get: async () => ({ data: structuredClone(uploads.get(id)) }),
            set: async ({ data }) => {
              if (storage.failUpload) throw new Error('storage unavailable')
              uploads.set(id, structuredClone(data))
            },
            remove: async () => uploads.delete(id)
          }
        }
        return {
          get: async () => ({ data: structuredClone(record) }),
          set: async ({ data }) => Object.assign(record, structuredClone(data))
        }
      } }
    }
  }
  const source = fs.readFileSync(path.join(__dirname, '../cloudfunctions/aimatch/index.js'), 'utf8')
  function device (identity) {
    const sdk = {
      init () {}, database: () => db, getWXContext: () => ({ OPENID: identity })
    }
    const sandbox = {
      Buffer, console, exports: {}, process: { env: { CLIENT_OPENID: 'mock-A', PROVIDER_OPENID: 'mock-B', AIMATCH_REVIEWERS: storage.reviewers, AIMATCH_DESK_REVIEW: storage.deskReview, ...storage.asrEnv } },
      require: moduleName => moduleName === 'wx-server-sdk' ? sdk : moduleName === 'crypto' ? require('crypto')
        : require('../cloudfunctions/aimatch/' + moduleName)
    }
    vm.runInNewContext(source, sandbox)
    return (action, data, revision, viewer) => sandbox.exports.main({ action, data, revision, viewer })
  }
  return { device, record, uploads }
}

test('电脑端审核开关只开放申请，不赋予小程序审核和管理权限', async () => {
  const { device, record } = mockCloud({ deskReview: '1' })
  const company = device('new-company')
  const user = device('new-user')
  const initial = await company('register', { role: 'client', name: '测试工坊', accepted: true })
  assert.equal(initial.view.me.reviewEnabled, true)
  assert.equal(initial.view.me.reviewer, false)
  assert.equal(record.room.deskVersion, 2)
  const application = { ...materials(), evidence: '已提供公开查询方式和必要授权信息' }
  record.room.companies.at(-1).intro = '测试简介'
  const request = await company('applyVerification', application)
  const id = request.view.me.verifications[0].id
  await user('register', { role: 'provider', name: '应聘方', direction: 'AI', accepted: true })
  const forged = { id, status: 'approved', note: '尝试处理申请', reviewer: true }
  assert.match((await user('reviewVerification', forged)).error, /无审核权限/)
  for (const action of ['restrict', 'resolved', 'hide', 'moderate']) assert.ok((await user(action, forged)).error)
  assert.equal(record.room.verifications[0].status, 'pending')
  assert.equal(record.room.restrictedUsers, undefined)
})

test('企业发布必须核对两份独立凭证，小型免认证；旧文字认证、客户端自报状态不得放行', async () => {
  const { device, record, uploads } = mockCloud({ reviewers: 'auditor' })
  const company = device('applicant')
  const provider = device('talent')
  const auditor = device('auditor')
  await company('register', { accepted: true, role: 'client', name: '虚构测试企业' })
  await company('updateCompany', { name: '虚构测试企业', intro: '模拟审核用' })
  await provider('register', { accepted: true, role: 'provider', name: '测试人才', direction: '网页开发' })
  await auditor('register', { accepted: true, role: 'client', name: '测试审核员' })
  const proposal = { category: 'enterprise', title: '工厂质检项目测试', desc: '按虚构样本验证识别结果，统计模拟样本误检和漏检情况。', negotiable: true, verified: true, demoListing: true }
  const owner = (await company('sync')).view.me.company_id
  record.room.verifications = [{ id: 'legacy', type: 'company', owner, status: 'approved', subject: '虚构测试企业' }]
  assert.equal((await company('sync')).view.me.verifications[0].status, 'outdated')
  assert.match((await company('addNeed', proposal)).error, /认证/)
  assert.match((await company('addNeed', { ...proposal, category: undefined, scenes: ['support'] })).error, /认证/)
  const small = await company('addNeed', { ...proposal, category: 'small', title: '制作网页演示页面' })
  assert.ok(small.value.id)
  const data = materials()
  for (const patch of [{ images: undefined, proofRef: 'vrp_' + 'a'.repeat(24) }, { images: data.images.slice(0, 1) },
    { images: [data.images[0], data.images[0]] }, { creditCode: '91000000A000000006' }, { images: ['not an image', 'invalid'] }]) {
    assert.ok((await company('applyVerification', { ...data, ...patch })).error)
  }
  assert.equal(uploads.size, 0)
  const request = await company('applyVerification', data)
  const id = request.view.me.verifications[0].id
  assert.equal(uploads.size, 1)
  assert.match((await company('addNeed', proposal)).error, /认证/)
  assert.equal(JSON.stringify(record.room).includes(data.creditCode), false)
  for (const person of [company, provider, auditor]) assert.doesNotMatch(JSON.stringify((await person('sync')).view), /91000000A000000005|vrp_|\/9j\//)
  for (const person of [company, provider]) assert.ok((await person('reviewProof', { id })).error)
  const review = { id, status: 'approved', note: '已核对主体及发布权限', proofVerified: true, sourceChecked: true, ownerChecked: true }
  assert.ok((await auditor('reviewVerification', review)).error)
  const file = (await auditor('reviewProof', { id })).value
  assert.equal(file.creditCode, data.creditCode)
  assert.equal(file.images.length, 2)
  assert.ok((await auditor('reviewVerification', { ...review, receipt: file.receipt, ownerChecked: false })).error)
  assert.ok((await auditor('reviewVerification', { ...review, receipt: file.receipt })).value)
  assert.equal(uploads.size, 0)
  assert.ok((await auditor('reviewProof', { id })).error)
  const needId = (await company('addNeed', proposal)).value.id
  const cid = (await provider('direct', { needId })).value.id
  await provider('send', { cid, text: '项目沟通' })
  assert.ok((await auditor('reviewVerification', { ...review, status: 'revoked' })).value)
  const after = (await provider('sync')).view
  assert.equal(after.needs.find(item => item.id === needId).verificationPaused, true)
  assert.equal(after.needs.find(item => item.id === small.value.id).status, 'open')
  assert.equal(after.convs[0].messages.length, 1)
  assert.ok((await company('setNeedStatus', { needId, status: 'closed' })).value)
  assert.match((await company('setNeedStatus', { needId, status: 'open' })).error, /认证/)
  assert.ok((await company('setNeedStatus', { needId: small.value.id, status: 'open' })).value)
  const next = await company('applyVerification', data)
  assert.equal(uploads.size, 1)
  await company('withdrawVerification', { id: next.view.me.verifications[0].id })
  assert.equal(uploads.size, 0)
  await company('applyVerification', data)
  await company('updateCompany', { name: '更新测试公司', intro: '重新认证' })
  assert.equal(uploads.size, 0)
})

test('云函数入口模拟：两个虚构微信身份独立同步、重试与读回', async () => {
  const { device } = mockCloud({ verified: true })
  const client = device('mock-A')
  const provider = device('mock-B')
  assert.equal((await client('sync')).view.me.role, 'client')
  assert.equal((await provider('sync')).view.me.role, 'provider')
  const request = await client('addNeed', {
    category: 'enterprise', title: '模拟客服试答任务', scenes: [], techs: ['rag'], provisions: ['remote'],
    desc: '仅供验证的虚构客服试答流程，按公开的十题标准复核输出与拒答情况。'.repeat(32), budgetMin: '233', budgetMax: '1820'
  })
  const needId = request.value.id
  assert.equal((await provider('sync')).view.needs[0].budget, '233–1820 元')
  assert.equal((await provider('sync')).view.needs[0].category, 'enterprise')
  assert.ok((await provider('setNeedStatus', { needId, status: 'closed' })).error)
  await client('setNeedStatus', { needId, status: 'closed' })
  assert.equal((await client('sync')).view.needs[0].status, 'closed')
  assert.equal((await provider('sync')).view.needs.length, 0)
  assert.ok((await provider('direct', { needId })).error)
  await client('setNeedStatus', { needId, status: 'open' })
  const contact = await provider('direct', { needId })
  const cid = contact.value.id
  assert.equal((await client('sync')).view.convs.length, 0)
  const greeting = await provider('send', { cid, text: '我想了解一下需求' })
  const resume = { name: '测试求职者', role: '应用开发', years: '在校生', school: '示例大学', degree: '本科',
    techs: ['web_dev', 'rag'], remote: true, quote: '800', exp: '开发知识库应用' }
  assert.match((await client('updateResume', resume)).error, /求职者/)
  assert.ok((await provider('updateResume', resume)).value.ok)
  const refreshed = (await client('sync', {}, greeting.view.revision)).view
  assert.equal(refreshed.convs[0].id, cid)
  assert.equal(refreshed.convs[0].counterpart.name, resume.name)
  assert.deepEqual(refreshed.providers[0].techs, resume.techs)
  assert.deepEqual(refreshed.providers[0].provisions, ['remote'])
  assert.deepEqual(refreshed.providers[0].scenes, [])
  assert.equal(refreshed.providers[0].price, '800 元起')
  assert.equal((await device('mock-B')('sync')).view.providers[0].school, resume.school)
  const invitation = await client('trial', { cid, samples: '十题', criteria: '逐条确认出处和转人工' })
  const versionBeforeAnswer = invitation.view.revision
  const msgId = invitation.view.convs[0].messages.at(-1).id
  await provider('answer', { cid, msgId, accept: true })
  const submit = { cid, msgId, step: 'deliver', note: '按十题记录核对', version: 0 }
  const delivery = await provider('milestone', submit)
  assert.match((await provider('milestone', submit)).error, /进度/)
  const inbox = (await client('sync', {}, versionBeforeAnswer)).view
  assert.equal(inbox.revision, delivery.view.revision)
  assert.equal(inbox.convs[0].messages.at(-1).mine, false)
  await client('milestone', { cid, msgId, step: 'accept', note: '已模拟验收', version: 1 })
  await client('milestone', { cid, msgId, step: 'rate', note: '模拟评价', stars: 4, version: 2 })
  const reconnected = device('mock-B')
  const synced = (await reconnected('sync')).view
  const card = synced.convs[0].messages.find(message => message.id === msgId).payload
  assert.equal(card.phase, 'rated')
  assert.equal(card.stars, 4)
  assert.equal((await reconnected('sync', {}, synced.revision)).unchanged, true)
})

test('四个新微信账号独立注册，重复注册保留原身份，聊天、收藏、位置与需求隔离', async () => {
  const { device, record } = mockCloud()
  const employer = device('company-one')
  const another = device('company-two')
  const maker = device('maker-one')
  const peer = device('maker-two')
  const join = (account, role, name) => account('register', { role, name, accepted: true, direction: '视频剪辑' })
  assert.equal((await employer('sync')).registrationRequired, true)
  assert.equal((await employer('addNeed', {})).registrationRequired, true)
  assert.match((await maker('register', { role: 'provider', name: '小清', direction: '网页设计' })).error, /同意/)
  assert.match((await join(maker, 'invalid', 'test')).error, /企业方或求职者/)
  const first = await join(employer, 'client', '演示甲公司')
  const second = await join(another, 'client', '演示乙公司')
  const third = await join(maker, 'provider', '小清')
  const fourth = await join(peer, 'provider', '小秋')
  const repeated = await join(maker, 'client', '其他公司')
  assert.equal(repeated.value.existing, true)
  assert.equal(repeated.view.me.role, 'provider')
  assert.equal(repeated.view.me.id, third.view.me.id)
  assert.equal(Object.keys(record.room.accounts).length, 4)
  assert.equal(new Set([first, second, third, fourth].map(item => item.view.me.id)).size, 4)
  assert.equal((await device('maker-one')('sync')).view.me.id, third.view.me.id)
  assert.equal(JSON.stringify(record.room).includes('company-one'), false)
  assert.equal(JSON.stringify(repeated.view).includes('accounts'), false)
  assert.equal((await employer('sync')).view.providers.length, 2)
  assert.equal((await peer('sync')).view.providers.length, 1)
  await maker('setLocation', { city: '南昌', location: { latitude: 28, longitude: 115 }, visible: false, travelKm: 30 })
  assert.equal((await employer('sync')).view.providers[0].location, undefined)
  const request = await employer('addNeed', { title: '展示网页开发任务', desc: '搭建一个项目介绍页面，适配手机和电脑，并提供可编辑的源代码。', category: 'small', negotiable: true })
  const needId = request.value.id
  assert.equal((await another('sync')).view.needs.length, 0)
  assert.ok((await another('setNeedStatus', { needId, status: 'closed' })).error)
  assert.equal((await maker('toggleFav', { needId })).view.favorites[0], needId)
  assert.equal((await peer('sync')).view.favorites.length, 0)
  const invitation = await employer('inviteProvider', { needId, providerId: third.view.me.id })
  const cid = invitation.value.id
  await maker('send', { cid, text: '仅双方可见的模拟消息' })
  for (const outsider of [peer, another]) {
    assert.equal((await outsider('sync')).view.convs.length, 0)
    assert.ok((await outsider('send', { cid, text: '测试' })).error)
  }
  await employer('setNeedStatus', { needId, status: 'closed' })
  assert.equal((await peer('sync')).view.needs.length, 0)
  const previous = (await maker('sync')).view
  assert.equal(previous.needs[0].status, 'closed')
  assert.equal(previous.convs[0].messages.at(-1).text, '仅双方可见的模拟消息')
  assert.equal((await maker('sync', {}, previous.revision, fourth.view.me.id)).view.me.id, third.view.me.id)
})

test('老账号与原项目保留，新人不能直接看到旧试点数据，重新发布才展示', async () => {
  const { device, record } = mockCloud({ verified: true })
  const client = device('mock-A')
  const provider = device('mock-B')
  const newcomer = device('newcomer')
  const needId = (await client('addNeed', { category: 'enterprise', title: '旧版测试项目需求', desc: '只供原来两人测试的需求描述，不应展示给新账号和其他用户。', negotiable: true })).value.id
  delete record.room.needs[0].shared
  const cid = (await provider('direct', { needId })).value.id
  await provider('send', { cid, text: '原来的消息' })
  const joined = await newcomer('register', { name: '小南', role: 'provider', direction: '文案', accepted: true })
  assert.equal(joined.view.needs.length, 0)
  assert.equal(joined.view.convs.length, 0)
  assert.ok((await newcomer('direct', { needId })).error)
  assert.equal((await client('sync')).view.convs[0].messages[0].text, '原来的消息')
  await client('setNeedStatus', { needId, status: 'closed' })
  await client('setNeedStatus', { needId, status: 'open' })
  assert.equal((await newcomer('sync')).view.needs[0].id, needId)
  assert.equal((await newcomer('sync')).view.convs.length, 0)
})

test('联系方式仅本人收到打码摘要，企业、求职者和旧账号各自隔离，支持改删', async () => {
  const { device, record } = mockCloud()
  const maker = device('new-talent')
  const company = device('mock-A')
  const other = device('mock-B')
  const initial = await maker('register', { role: 'provider', name: '小新', direction: '设计', accepted: true })
  const id = initial.view.me.id
  const contact = { phone: '13800000001', wechat: 'fiction_user', email: 'fiction@example.com' }
  for (const [key, value] of Object.entries(contact)) {
    const response = await maker('setContact', { key, value, id: 'co1' })
    assert.ok(response.value.ok)
    assert.equal(JSON.stringify(response).includes(value), false)
    assert.equal(record.room.privateContacts[id][key], value)
  }
  const own = (await maker('sync')).view
  assert.equal(own.me.contactSummary.phone, '138 **** 0001')
  assert.equal(own.me.contactSummary.wechat, 'fi****er')
  assert.equal(own.me.contactSummary.email, 'f***@example.com')
  assert.equal(JSON.stringify(own.providers).includes('example.com'), false)
  for (const account of [company, other]) {
    const snapshot = (await account('sync')).view
    assert.equal(snapshot.me.contactSummary.phone, '')
    assert.doesNotMatch(JSON.stringify(snapshot), /example\.com|fiction_user|13800000001|138 \*\*\*\* 0001|privateContacts/)
  }
  await company('setContact', { key: 'phone', value: '13900000002', id })
  assert.equal((await company('sync')).view.me.contactSummary.phone, '139 **** 0002')
  for (const [key, value] of [['phone', '1234'], ['email', 'no@tld'], ['wechat', 'a#'], ['__proto__', 'x'], ['phone', null]]) {
    assert.ok((await maker('setContact', { key, value })).error)
  }
  assert.equal((await maker('sync')).view.me.contactSummary.phone, '138 **** 0001')
  await maker('setContact', { key: 'phone', value: '15700000003' })
  assert.equal((await maker('sync')).view.me.contactSummary.phone, '157 **** 0003')
  await maker('setContact', { key: 'phone', value: '' })
  assert.equal((await maker('sync')).view.me.contactSummary.phone, '')
  assert.equal(record.room.privateContacts[id].phone, undefined)
  assert.equal((await device('outsider')('setContact', { key: 'phone', value: contact.phone })).registrationRequired, true)
})

async function exchangeRoom (storage) {
  const { device, record, uploads } = mockCloud(storage)
  const company = device('mock-A')
  const talent = device('new-talent')
  await talent('register', { role: 'provider', name: '林晓', accepted: true, direction: '网页设计' })
  const need = await company('addNeed', { category: 'small', title: '企业展示网页制作', negotiable: true,
    desc: '制作一个手机和电脑均可访问的企业展示网站，交付源码和说明。' })
  const cid = (await talent('direct', { needId: need.value.id })).value.id
  const save = async (user, key, value) => (await user('setContact', { key, value })).view.me.contactVersions[key]
  return { company, talent, cid, save, record, uploads, outsider: device('mock-B') }
}

test('屏蔽覆盖同一双方所有项目，撤销交换和简历授权，互相屏蔽时不能单方面恢复', async () => {
  const { company, talent, outsider, cid, save, record } = await exchangeRoom()
  await talent('send', { cid, text: '开始沟通' })
  const need = await company('addNeed', { category: 'small', title: '第二条网页需求', negotiable: true, desc: '制作一份适配两种设备的产品首页预览与交付说明。' })
  const needId = need.value.id
  const second = (await talent('direct', { needId })).value.id
  await talent('resumePrivacy', { restricted: true })
  await talent('shareResume', { cid, allow: true })
  const firstVersion = await save(company, 'wechat', 'mock-company')
  const secondVersion = await save(talent, 'wechat', 'mock-talent')
  const card = await company('requestContact', { cid, key: 'wechat', version: firstVersion })
  const msgId = card.view.convs[0].messages.at(-1).id
  const exchange = { cid, msgId, key: 'wechat' }
  await talent('respondContact', { ...exchange, decision: 'accept', version: secondVersion })
  assert.equal((await talent('revealContact', exchange)).value.contact, 'mock-company')
  assert.ok((await outsider('blockPeer', { cid, block: true })).error)
  const blocked = await company('blockPeer', { cid, block: true })
  assert.equal(blocked.view.convs[0].blockedByMe, true)
  assert.equal(blocked.view.companies[0].blocks, undefined)
  const view = (await talent('sync')).view
  assert.equal(view.me.resumeGrants.length, 0)
  assert.ok(view.convs.every(item => item.blocked && !item.blockedByMe))
  assert.ok(view.companies.every(item => !item.blocks))
  const revision = record.room.revision
  for (const [action, input] of [['send', { cid, text: '拒收' }], ['replyText', { cid, msgId: 1, text: '拒收' }],
    ['send', { cid: second, text: '拒收' }], ['direct', { needId }], ['revealContact', exchange], ['shareResume', { cid, allow: true }],
    ['startPdf', { cid, name: '附件.pdf', bytes: 800000 }]]) assert.ok((await talent(action, input)).error, action)
  assert.equal(record.room.revision, revision)
  await talent('blockPeer', { cid, block: true })
  await company('blockPeer', { cid, block: false })
  assert.ok((await company('send', { cid, text: '拒收' })).error)
  await talent('blockPeer', { cid, block: false })
  assert.ok((await talent('revealContact', exchange)).error)
  assert.ok((await company('send', { cid, text: '恢复' })).value)
})

test('回复只保存消息编号，撤回同步移除原文，不允许撤回系统进度、越权或超时撤回', async () => {
  const { company, talent, cid, record } = await exchangeRoom()
  await talent('send', { cid, text: '临时原文' })
  const sent = await company('replyText', { cid, msgId: 1, text: '收到' })
  assert.equal(sent.view.convs[0].messages.at(-1).payload.replyTo, 1)
  assert.ok((await company('recallText', { cid, msgId: 1 })).error)
  assert.ok((await talent('recallText', { cid, msgId: 1 })).value)
  assert.doesNotMatch(JSON.stringify(record.room.convs), /临时原文/)
  assert.equal((await company('sync')).view.convs[0].unread, 0)
  assert.ok((await company('replyText', { cid, msgId: 1, text: '过期' })).error)
  record.room.convs[0].messages[1].ts -= 121000
  assert.match((await company('recallText', { cid, msgId: 2 })).error, /两分钟/)
  await company('trial', { cid, samples: '试做演示', criteria: '独立核对' })
  await talent('answer', { cid, msgId: 3, accept: true })
  assert.ok((await talent('recallText', { cid, msgId: 4 })).error)
})

test('延期只由另一方批准，申请、撤销、拒绝及交付不擅改日期，旧版本不可重放', async () => {
  const { company, talent, cid } = await exchangeRoom()
  const { collectProjects } = require('../aimatch/utils/projects')
  await company('trial', { cid, samples: '试做演示', date: '2099-01-01', criteria: '独立核对' })
  await talent('answer', { cid, msgId: 1, accept: true })
  const change = (user, decision, version, date = '2099-01-03') => user('reschedule', { cid, msgId: 1, decision, version, date })
  assert.ok((await change(talent, 'propose', 0, '2099-02-30')).error)
  assert.ok((await change(talent, 'propose', 0, '2098-12-31')).error)
  const pending = await change(talent, 'propose', 0)
  assert.equal(pending.view.convs[0].messages[0].payload.date, '2099-01-01')
  assert.equal(collectProjects((await company('sync')).view.convs, true)[0].action, '处理延期')
  assert.ok((await change(talent, 'approve', 1)).error)
  assert.ok((await change(company, 'approve', 0)).error)
  await change(company, 'reject', 1)
  await change(company, 'propose', 2)
  await change(company, 'cancel', 3)
  await change(talent, 'propose', 4)
  const approved = await change(company, 'approve', 5, '2099-10-10')
  assert.equal(approved.view.convs[0].messages[0].payload.date, '2099-01-03')
  assert.equal(collectProjects(approved.view.convs, true)[0].history.length, 6)
  await change(talent, 'propose', 6, '2099-05-01')
  const submitted = await talent('milestone', { cid, msgId: 1, step: 'deliver', version: 7, note: '按原日期交付' })
  assert.equal(submitted.view.convs[0].messages[0].payload.extension, undefined)
  assert.ok((await change(company, 'approve', 8)).error)
})

test('频率限制跨会话计数，十秒后自动恢复且不影响对方', () => {
  const state = room.fresh(true)
  const open = title => {
    const need = room.apply(state, 'client', 'addNeed', { category: 'small', title, negotiable: true, desc: '完成首页设计、手机和电脑端测试和交付说明。' }, state.revision++)
    return room.apply(state, 'provider', 'direct', { needId: need.id }, state.revision++).id
  }
  const ids = [open('第一个网页需求'), open('第二个网页需求')]
  for (let index = 0; index < 15; index++) room.apply(state, 'provider', 'send', { cid: ids[index % 2], text: '测试' }, 10000)
  const data = { cid: ids[1], text: '重新发送' }
  assert.throws(() => room.apply(state, 'provider', 'send', data, 19999), /频繁/)
  assert.ok(room.apply(state, 'client', 'send', data, 19999))
  assert.ok(room.apply(state, 'provider', 'send', data, 20000))
})

test('转文字默认关闭，开启后仅双方能读取已发送的语音，不接受客户端替换音频', async context => {
  const asr = require('../cloudfunctions/aimatch/utils/asr')
  const disabled = await exchangeRoom()
  assert.match((await disabled.company('transcribeVoice', {})).error, /未启用/)
  const asrEnv = { AIMATCH_ASR: '1', TENCENTCLOUD_SECRETID: 'test', TENCENTCLOUD_SECRETKEY: 'test', TENCENTCLOUD_SESSIONTOKEN: 'test' }
  const { company, talent, outsider, cid, record } = await exchangeRoom({ asrEnv })
  const content = Buffer.concat([Buffer.from('fff360', 'hex'), Buffer.alloc(4096)]).toString('base64')
  const sent = await talent('sendAttachment', { cid, name: '语音.mp3', type: 'voice', content, duration: 2 })
  const msgId = sent.view.convs[0].messages.at(-1).id
  const data = { cid, msgId, content: '不可用的客户端音频' }
  const recognize = context.mock.method(asr, 'recognize', async () => '只在当前页面展示')
  assert.ok((await outsider('transcribeVoice', data)).error)
  assert.ok((await company('transcribeVoice', { ...data, cid: 'other' })).error)
  assert.equal(recognize.mock.callCount(), 0)
  const revision = record.room.revision
  for (const user of [company, talent]) {
    assert.equal((await user('transcribeVoice', data)).text, '只在当前页面展示')
    assert.match((await user('transcribeVoice', data)).error, /稍后/)
  }
  assert.equal(recognize.mock.callCount(), 2)
  assert.deepEqual(recognize.mock.calls[0].arguments.slice(1), [content, 4099])
  assert.equal(record.room.revision, revision)
  assert.equal(record.room.convs[0].messages.length, 1)
  assert.doesNotMatch(JSON.stringify(record.room), /只在当前页面展示/)
  assert.doesNotMatch(JSON.stringify((await talent('sync')).view), /asrUsage/)
  record.room.asrUsage.total = 50
  assert.match((await company('transcribeVoice', data)).error, /次数已用完/)
  assert.equal(recognize.mock.callCount(), 2)
})

test('10 MB PDF：分段不生成消息，全部到齐后只发一次，收件方按段读回且字节一致', async () => {
  const { company, talent, outsider, cid, record, uploads } = await exchangeRoom()
  const { pdfLimit, partBytes } = require('../aimatch/utils/attachment')
  const source = Buffer.alloc(10 * 1024 * 1024, 32)
  assert.equal(pdfLimit, source.length)
  source.write('%PDF-1.7\n')
  source.write('%%EOF', source.length - 5)
  const file = { cid, name: '方案.PDF', bytes: source.length }
  assert.ok((await outsider('startPdf', file)).error)
  assert.ok((await talent('startPdf', { ...file, bytes: file.bytes + 1 })).error)
  assert.ok((await talent('startPdf', { ...file, name: '测试.txt' })).error)
  assert.equal(uploads.size, 0)
  const revision = record.room.revision
  const ref = (await talent('startPdf', file)).value.ref
  const handle = { cid, ref }
  assert.ok((await talent('finishPdf', handle)).error)
  assert.ok((await company('cancelPdf', handle)).error)
  assert.ok((await talent('uploadPdfPart', { ...handle, index: 1, content: 'abc' })).error)
  assert.ok((await talent('uploadPdfPart', { ...handle, index: 0, content: Buffer.alloc(partBytes).toString('base64') })).error)
  const count = Math.ceil(file.bytes / partBytes)
  for (let index = 0; index < count; index++) {
    const content = source.subarray(index * partBytes, (index + 1) * partBytes).toString('base64')
    const saved = await talent('uploadPdfPart', { ...handle, index, content })
    assert.equal(saved.value?.next, index + 1, saved.error)
  }
  assert.equal(record.room.revision, revision)
  assert.equal(record.room.convs[0].messages.length, 0)
  assert.ok((await company('finishPdf', handle)).error)
  const sent = await talent('finishPdf', { ...handle, name: '伪造.exe', bytes: 123 })
  const message = sent.view.convs[0].messages.at(-1)
  assert.equal(message.payload.bytes, file.bytes)
  assert.equal(message.payload.name, file.name)
  assert.equal(message.payload.segmented, true)
  assert.equal(record.room.revision, revision + 1)
  assert.ok((await talent('finishPdf', handle)).error)
  assert.ok((await talent('cancelPdf', handle)).error)
  assert.equal(record.room.convs[0].messages.length, 1)
  assert.ok(JSON.stringify(record.room).length < 300000)
  const request = { cid, msgId: message.id, index: 0 }
  assert.ok((await outsider('getAttachment', request)).error)
  assert.ok((await company('getAttachment', { ...request, index: count })).error)
  const received = []
  for (let index = 0; index < count; index++) {
    const answer = await company('getAttachment', { ...request, index })
    received.push(Buffer.from(answer.value.content, 'base64'))
  }
  assert.ok(Buffer.concat(received).equals(source))
})

test('未发送的分段可清理，不能跨会话提交，限制账号不能继续投递', async () => {
  const { talent, cid, record, uploads } = await exchangeRoom()
  const content = Buffer.from('%PDF-1.4\n模拟内容\n%%EOF')
  const file = { cid, name: '说明.pdf', bytes: content.length }
  const ref = (await talent('startPdf', file)).value.ref
  const handle = { cid, ref }
  assert.equal((await talent('uploadPdfPart', { ...handle, index: 0, content: content.toString('base64') })).value.next, 1)
  assert.equal(uploads.size, 2)
  assert.ok((await talent('finishPdf', { cid: 'other', ref })).error)
  record.room.restrictedUsers = [record.room.convs[0].provider_id]
  assert.ok((await talent('finishPdf', handle)).error)
  assert.ok((await talent('cancelPdf', handle)).value.cancelled)
  assert.equal(uploads.size, 0)
  assert.equal(record.room.convs[0].messages.length, 0)
})

test('断线清理只移除本人过期且未提交的 PDF，未过期、已发布及他人的文件不受影响', async () => {
  const { talent, company, cid, uploads } = await exchangeRoom()
  const content = Buffer.from('%PDF-1.4\n模拟未完成文件\n%%EOF')
  const start = async () => {
    const ref = (await talent('startPdf', { cid, name: '模拟.pdf', bytes: content.length })).value.ref
    await talent('uploadPdfPart', { cid, ref, index: 0, content: content.toString('base64') })
    return { cid, ref }
  }
  const unfinished = await start()
  assert.equal((await talent('cleanExpiredPdf', unfinished)).value.finished, false)
  const sent = await start()
  const result = await talent('finishPdf', sent)
  const msgId = result.view.convs[0].messages.at(-1).id
  uploads.get(unfinished.ref).created -= 1900000
  await company('cleanExpiredPdf', unfinished)
  await talent('cleanExpiredPdf', { ...unfinished, cid: 'wrong' })
  assert.equal(uploads.size, 4)
  assert.ok((await talent('cleanExpiredPdf', unfinished)).value.finished)
  assert.ok((await talent('cleanExpiredPdf', sent)).value.finished)
  assert.equal(uploads.size, 2)
  assert.equal((await company('getAttachment', { cid, msgId, index: 0 })).value.content, content.toString('base64'))
})

test('容量按 UTF-8 字节预警，超限写入保留原状态', async () => {
  const { record, talent, cid } = await exchangeRoom()
  const size = () => Buffer.byteLength(JSON.stringify(record.room))
  record.room.filler = '字'.repeat(80000)
  assert.equal((await talent('sync')).view.me.capacity, 'warning')
  record.room.filler += '字'.repeat(15000)
  assert.equal((await talent('sync')).view.me.capacity, 'critical')
  record.room.filler += 'a'.repeat(299999 - size())
  const before = structuredClone(record.room)
  const rejected = await talent('send', { cid, text: '超过容量不应保留' })
  assert.match(rejected.error, /已满/)
  assert.deepEqual(record.room, before)
  assert.equal((await talent('sync')).view.me.capacity, 'critical')
})

test('企业公开选址独立于附近定位，仅企业本人可选址、公开和撤下', async () => {
  const { company, talent, record } = await exchangeRoom()
  const form = { name: '测试包装厂', city: '南昌', industry: 'print', verified: true }
  const site = { name: '模拟厂区东门', address: '测试园区一号', latitude: 28.6, longitude: 115.7 }
  const view = async () => (await talent('sync')).view.companies.find(item => item.id === 'co1')
  await company('setLocation', { city: form.city, location: { latitude: 28.1234, longitude: 115.4321 }, visible: true, onsiteMeeting: true })
  assert.equal((await view()).location, undefined)
  assert.equal((await view()).publicSite, undefined)
  assert.ok((await talent('updateCompany', { ...form, publicSite: site, publishSite: true })).error)
  assert.ok((await company('updateCompany', { ...form, publicSite: site })).error)
  assert.ok((await company('updateCompany', { ...form, publishSite: true, publicSite: { ...site, latitude: 91 } })).error)
  assert.ok((await company('updateCompany', { ...form, publishSite: true, publicSite: { ...site, extra: '不保存' } })).value)
  const published = await view()
  assert.deepEqual(published.publicSite, site)
  assert.equal(published.location, undefined)
  assert.equal(published.industry, 'print')
  assert.equal(published.onsiteMeeting, true)
  assert.equal(published.verified, false)
  verified(record.room, 'co1')
  assert.equal((await view()).verified, true)
  record.room.verifications[0].subject = '旧企业名称'
  assert.equal((await view()).verified, false)
  assert.ok((await company('updateCompany', { ...form, publicSite: null })).value)
  assert.equal((await view()).publicSite, undefined)
  assert.equal(record.room.companies[0].location.latitude, 28.1234)
  await company('updateCompany', { ...form, publishSite: true, publicSite: site })
  await company('updateCompany', { ...form, name: '测试新企业' })
  assert.equal((await view()).publicSite, undefined)
})

test('收藏人才按企业隔离，详细简历授权仅覆盖指定企业且可撤回', async () => {
  const { device } = mockCloud()
  const company = device('first-company')
  const other = device('other-company')
  const maker = device('maker')
  await company('register', { name: '企业甲', role: 'client', accepted: true })
  await other('register', { name: '企业乙', role: 'client', accepted: true })
  const registration = await maker('register', { name: '测试人才', role: 'provider', accepted: true, direction: '开发' })
  const providerId = registration.view.me.id
  const fields = { name: '测试人才', role: '开发', techs: ['ocr'], degree: '本科', graduation: '2029', school: '非公开学校', major: '非公开专业', honors: '非公开奖项', work: '非公开实习', certificates: '非公开证书' }
  await maker('updateResume', fields)
  await maker('resumePrivacy', { restricted: true })
  const saved = await company('toggleTalent', { providerId })
  assert.equal(saved.value.saved, true)
  assert.deepEqual((await device('first-company')('sync')).view.me.savedTalents, [providerId])
  assert.deepEqual((await other('sync')).view.me.savedTalents, [])
  assert.ok((await maker('toggleTalent', { providerId })).error)
  assert.ok((await other('toggleTalent', { providerId: 'p1' })).error)
  assert.ok((await company('resumePrivacy', { restricted: false })).error)
  assert.doesNotMatch(JSON.stringify(saved.view), /非公开/)
  assert.equal(saved.view.providers[0].degree, '本科')
  assert.equal(saved.view.providers[0].detailsHidden, true)
  assert.equal(saved.view.providers[0].graduation, undefined)
  const need = await company('addNeed', { title: '开发企业产品主页', desc: '制作支持桌面和移动设备访问的企业产品网站，交付完整源码。', category: 'small', negotiable: true })
  const cid = (await company('inviteProvider', { providerId, needId: need.value.id })).value.id
  assert.ok((await company('shareResume', { cid, allow: true })).error)
  assert.ok((await maker('shareResume', { cid, allow: true, companyId: 'other-company' })).value)
  const authorized = (await company('sync')).view.providers[0]
  for (const key of ['school', 'major', 'degree', 'graduation', 'work', 'honors', 'certificates']) assert.equal(authorized[key], fields[key])
  assert.doesNotMatch(JSON.stringify((await other('sync')).view), /非公开/)
  assert.ok((await maker('shareResume', { cid, allow: false })).value)
  assert.doesNotMatch(JSON.stringify((await company('sync')).view), /非公开/)
  assert.equal((await maker('sync')).view.providers[0].honors, fields.honors)
  assert.equal((await company('toggleTalent', { providerId })).value.saved, false)
})

test('版本交付只能引用本次试做中自己发的图片或 PDF，旧版材料不串版、不对外展示', async () => {
  const { company, talent, outsider, cid, record } = await exchangeRoom()
  const send = async (user, type, name, header) => {
    const content = Buffer.concat([Buffer.from(header, 'hex'), Buffer.alloc(40)]).toString('base64')
    const result = await user('sendAttachment', { cid, type, name, content, duration: 2 })
    const message = result.view.convs[0].messages.at(-1)
    return { id: message.id, ref: message.payload.ref }
  }
  const before = await send(talent, 'image', '旧图片.jpg', 'ffd8ff')
  const trial = await company('trial', { cid, samples: '官网首屏', criteria: '核对两种屏幕宽度' })
  const msgId = trial.view.convs[0].messages.at(-1).id
  await talent('answer', { cid, msgId, accept: true })
  const other = await send(company, 'file', '需求.pdf', '255044462d')
  const voice = await send(talent, 'voice', '录音.mp3', 'fff360')
  const image = await send(talent, 'image', '首屏.jpg', 'ffd8ff')
  const pdf = await send(talent, 'file', '验收说明.pdf', '255044462d')
  const url = 'https://preview.example.com/mobile/v1'
  const deliver = { cid, msgId, version: 0, step: 'deliver', note: '首版', files: [image, pdf], url }
  const revision = record.room.revision
  for (const files of [[before], [other], [voice], [image, image], [{ ...image, ref: pdf.ref }], [null], Array(6).fill(image)]) {
    assert.ok((await talent('deliverResult', { ...deliver, files })).error)
  }
  for (const link of ['http://example.com', 'https://user:pass@example.com', 'https://example.com\n.invalid', 'https://localhost', 'javascript:void(0)', 'https://example.com/' + 'a'.repeat(500)]) {
    assert.ok((await talent('deliverResult', { ...deliver, url: link })).error)
  }
  assert.ok((await outsider('deliverResult', deliver)).error)
  assert.ok((await company('deliverResult', deliver)).error)
  assert.ok((await talent('milestone', deliver)).error)
  assert.equal(record.room.revision, revision)
  const submitted = await talent('deliverResult', deliver)
  assert.ok(submitted.value, submitted.error)
  assert.ok((await talent('deliverResult', deliver)).error)
  const first = (await company('sync')).view.convs[0].messages.at(-1).payload
  assert.deepEqual(first.delivery, { ids: [image.id, pdf.id], url })
  assert.doesNotMatch(JSON.stringify(first.delivery), /att_|content|首屏/)
  assert.doesNotMatch(JSON.stringify((await outsider('sync')).view), /preview\.example|验收说明/)
  assert.ok((await outsider('getAttachment', { cid, msgId: image.id })).error)
  assert.ok((await company('getAttachment', { cid, msgId: pdf.id })).value.content)
  assert.ok((await company('deliverResult', { ...deliver, step: 'accept', version: 1 })).error)
  await company('milestone', { cid, msgId, step: 'revise', note: '修改导航', version: 1 })
  const second = await talent('milestone', { cid, msgId, step: 'deliver', version: 2, note: '仅说明修改' })
  const versions = second.view.convs[0].messages.filter(message => message.payload?.phase === 'submitted' && message.kind === 'text')
  assert.equal(versions.length, 2)
  assert.equal(versions[0].payload.delivery.url, url)
  assert.equal(versions[1].payload.delivery, undefined)
  await company('milestone', { cid, msgId, step: 'revise', note: '补充预览', version: 3 })
  assert.ok((await talent('deliverResult', { ...deliver, files: [], url: '  ', version: 4 })).error)
  const linked = await talent('deliverResult', { ...deliver, files: [], version: 4 })
  assert.deepEqual(linked.view.convs[0].messages.at(-1).payload.delivery, { ids: [], url })
  await company('milestone', { cid, msgId, step: 'revise', note: '补充文件', version: 5 })
  const files = [image, pdf]
  while (files.length < 5) files.push(await send(talent, 'image', '示意.jpg', 'ffd8ff'))
  const full = await talent('deliverResult', { ...deliver, files, url: '', version: 6 })
  assert.deepEqual(full.view.convs[0].messages.at(-1).payload.delivery, { ids: files.map(file => file.id), url: '' })
})

test('图片、PDF、语音与位置只有会话双方可访问，消息快照不携带附件内容', async () => {
  const { company, talent, outsider, cid, record } = await exchangeRoom()
  const payload = header => Buffer.concat([Buffer.from(header, 'hex'), Buffer.alloc(48, 3)]).toString('base64')
  for (const [type, name, header] of [['image', '图片.jpg', 'ffd8ff'], ['file', '样稿.pdf', '255044462d'], ['voice', '录音.mp3', 'fff360']]) {
    const content = payload(header)
    const sent = await talent('sendAttachment', { cid, name, type, content, duration: 12, ref: 'ignored' })
    assert.ok(sent.value, sent.error)
    const message = sent.view.convs[0].messages.at(-1)
    const request = { cid, msgId: message.id }
    assert.match(message.payload.ref, /^att_[a-f0-9]{24}$/)
    assert.equal(JSON.stringify(record.room).includes(content), false)
    assert.equal(JSON.stringify((await company('sync')).view).includes(content), false)
    const revision = record.room.revision
    assert.equal((await company('getAttachment', request)).value.content, content)
    assert.equal((await talent('getAttachment', request)).value.content, content)
    assert.ok((await outsider('getAttachment', { ...request, ref: message.payload.ref })).error)
    assert.equal(record.room.revision, revision)
  }
  const place = { cid, name: '模拟会面地点', address: '模拟园区一层', latitude: 28.68, longitude: 115.9 }
  assert.ok((await company('sendPlace', place)).value)
  assert.equal((await talent('sync')).view.convs[0].messages.at(-1).payload.latitude, place.latitude)
  assert.doesNotMatch(JSON.stringify((await outsider('sync')).view), /模拟会面地点/)
  assert.ok((await outsider('sendPlace', place)).error)
  assert.ok((await talent('sendPlace', { ...place, latitude: 92 })).error)
  const invalid = { cid, type: 'file', name: '伪造.pdf', content: payload('ffd8ff') }
  assert.ok((await talent('sendAttachment', invalid)).error)
  assert.ok((await talent('sendAttachment', { ...invalid, content: 'a'.repeat(699056) })).error)
  assert.ok((await talent('sendAttachment', { ...invalid, type: 'image', name: '../x.jpg' })).error)
  assert.ok((await talent('sendAttachment', { ...invalid, type: 'voice', name: '录音.mp3', content: payload('494433'), duration: 61 })).error)
  assert.equal(record.room.convs[0].messages.length, 4)
})

test('企业、学生和技能申请仅由配置的审核员复核，不能自审，证明不公开，关键资料变化撤销标识', async () => {
  const { device, record } = mockCloud({ reviewers: 'inspector,mock-A' })
  const inspector = device('inspector')
  const company = device('mock-A')
  const talent = device('mock-B')
  const outsider = device('observer')
  await inspector('register', { accepted: true, role: 'client', name: '复核人员' })
  await outsider('register', { accepted: true, role: 'client', name: '普通帐号' })
  const resume = { name: '演示学生', role: '开发', years: '在校生', school: '模拟大学', techs: ['ocr'], remote: true }
  await talent('updateResume', resume)
  await company('updateCompany', { name: '演示甲公司', intro: '测试介绍' })
  const application = { consent: true, evidence: '非公开核验说明仅供管理员复核', status: 'approved', reviewer: true }
  assert.ok((await company('applyVerification', { ...application, type: 'student' })).error)
  assert.ok((await talent('applyVerification', { ...application, type: 'skill', skill: 'rag' })).error)
  for (const [person, type] of [[company, 'company'], [talent, 'student'], [talent, 'skill']]) {
    const input = { ...application, ...materials(type), skill: 'ocr' }
    const sent = await person('applyVerification', input)
    const card = sent.view.me.verifications.find(row => row.type === type)
    assert.equal(card.status, 'pending')
    assert.ok((await person('applyVerification', input)).error)
    assert.equal((await inspector('sync')).view.me.reviewQueue.find(row => row.id === card.id).evidence, input.evidence)
    const file = await inspector('reviewProof', { id: card.id })
    const decision = { id: card.id, status: 'approved', note: '已核实模拟材料', reviewer: true,
      receipt: file.value.receipt, sourceChecked: true, ownerChecked: true }
    assert.ok((await person('reviewVerification', decision)).error)
    assert.ok((await outsider('reviewVerification', decision)).error)
    assert.ok((await outsider('withdrawVerification', decision)).error)
    assert.doesNotMatch(JSON.stringify((await outsider('sync')).view), /非公开核验说明/)
    assert.ok((await inspector('reviewVerification', decision)).value)
    assert.ok((await inspector('reviewVerification', decision)).error)
  }
  assert.equal((await company('sync')).view.companies[0].verified, true)
  assert.deepEqual((await company('sync')).view.providers[0].badges, ['学生认证通过', 'OCR已核验'])
  assert.doesNotMatch(JSON.stringify(record.room), /非公开核验说明/)
  await talent('updateResume', { ...resume, school: '另一所学校' })
  assert.deepEqual((await company('sync')).view.providers[0].badges, ['OCR已核验'])
  await talent('updateResume', { ...resume, techs: [] })
  assert.deepEqual((await company('sync')).view.providers[0].badges, [])
  await company('updateCompany', { name: '演示乙公司', intro: '变更企业' })
  assert.equal((await company('sync')).view.companies[0].verified, false)
})

test('未配置审核员禁止收集材料；退回、重提、取消和撤销均受限', async () => {
  const application = { ...materials(), evidence: '这是一份演示用的企业公开查询说明' }
  assert.ok((await mockCloud().device('mock-A')('applyVerification', application)).error)
  const { device } = mockCloud({ reviewers: 'mock-B' })
  const applicant = device('mock-A')
  const inspector = device('mock-B')
  await applicant('updateCompany', { name: '模拟公司', intro: '模拟公司介绍' })
  const apply = async () => (await applicant('applyVerification', application)).view.me.verifications[0].id
  const review = async (id, status) => inspector('reviewVerification', { id, status, note: '模拟人工复核意见',
    receipt: status === 'approved' && (await inspector('reviewProof', { id })).value?.receipt, sourceChecked: true, ownerChecked: true })
  const first = await apply()
  assert.ok((await review(first, 'rejected')).value)
  const second = await apply()
  assert.notEqual(second, first)
  assert.ok((await review(second, 'approved')).value)
  assert.ok((await review(second, 'revoked')).value)
  const last = await apply()
  assert.ok((await applicant('withdrawVerification', { id: last })).value)
  assert.ok((await review(last, 'approved')).error)
})

const agreement = {
  fee: '免费试用', rights: '内部评估专用', changes: '每阶段修改一次',
  stages: [
    { samples: '交付界面草图', criteria: '核对信息层级', date: '2099-01-03' },
    { samples: '交付可操作页面', criteria: '手机浏览', date: '2099-01-05' },
    { samples: '交付操作说明', criteria: '逐步复现', date: '2099-01-06' }
  ]
}

test('合作约定只可由企业发起，校验条款和日期，接收人须明确确认，撤回后不能重放', async () => {
  const { company, talent, outsider, cid } = await exchangeRoom()
  const draft = { cid, ...agreement }
  const [first, second] = draft.stages
  for (const invalid of [{ fee: '' }, { rights: {} }, { changes: ' ' }, { stages: [] }, { stages: [null] },
    { stages: [second, first] }, { stages: [{ ...first, date: '2099-02-29' }] }, { stages: [...draft.stages, second] },
    { stages: [{ ...first, criteria: '' }] }, { stages: [{ ...first, date: '2001-01-01' }] }]) {
    assert.ok((await company('proposeAgreement', { ...draft, ...invalid })).error)
  }
  assert.ok((await talent('proposeAgreement', draft)).error)
  const proposal = await company('proposeAgreement', draft)
  const msgId = proposal.view.convs[0].messages.at(-1).id
  const response = { cid, msgId, accept: true, confirmAgreement: true }
  assert.ok((await talent('answer', { cid, msgId, accept: true })).error)
  assert.ok((await outsider('answer', response)).error)
  assert.ok((await talent('withdrawAgreement', response)).error)
  assert.ok((await company('withdrawAgreement', response)).view)
  assert.ok((await talent('answer', response)).error)
  const next = await company('proposeAgreement', draft)
  const confirm = { ...response, msgId: next.view.convs[0].messages.at(-1).id }
  assert.ok((await talent('answer', confirm)).view)
  assert.ok((await company('withdrawAgreement', confirm)).error)
  assert.doesNotMatch(JSON.stringify((await outsider('sync')).view), /内部评估专用|核对信息层级/)
})

test('分阶段交付支持修改、延期，禁止跳阶段及抢先评价，末阶段才累计一次信用', async () => {
  const { company, talent, cid } = await exchangeRoom()
  const proposal = await company('proposeAgreement', { cid, ...agreement })
  const msgId = proposal.view.convs[0].messages.at(-1).id
  const input = { cid, msgId, stageIndex: 0, note: '按本阶段复核' }
  await talent('answer', { ...input, accept: true, confirmAgreement: true })
  const schedule = { ...input, decision: 'propose', date: '2099-01-04', version: 0 }
  assert.ok((await talent('reschedule', { ...schedule, date: '2099-01-06' })).error)
  await talent('reschedule', schedule)
  await company('reschedule', { ...schedule, version: 1, decision: 'approve' })
  const deliver = { ...input, step: 'deliver', version: 2 }
  assert.ok((await talent('milestone', { ...deliver, stageIndex: 1 })).error)
  assert.ok((await talent('milestone', deliver)).view)
  await company('milestone', { ...input, step: 'revise', version: 3 })
  await talent('milestone', { ...deliver, version: 4 })
  const accepted = await company('milestone', { ...input, step: 'accept', version: 5 })
  const job = accepted.view.convs[0].messages.find(message => message.id === msgId).payload
  assert.equal(job.agreement.stages[0].date, '2099-01-03')
  assert.equal(job.samples, '交付可操作页面')
  assert.equal(job.date, '2099-01-05')
  assert.equal(job.phase, 'working')
  assert.equal(accepted.view.companies[0].completed, 0)
  assert.ok((await company('reviewTrial', { ...input, step: 'rate', stars: 5, version: 6 })).error)
  assert.ok((await talent('milestone', { ...deliver, version: 6 })).error)
  assert.ok((await company('milestone', { ...input, step: 'accept', version: 5 })).error)
  for (const stageIndex of [1, 2]) {
    const version = 4 + stageIndex * 2
    await talent('milestone', { ...deliver, stageIndex, version })
    const done = await company('milestone', { ...input, step: 'accept', stageIndex, version: version + 1 })
    assert.equal(done.view.companies[0].completed, stageIndex === 2 ? 1 : 0)
  }
  const { collectProjects } = require('../aimatch/utils/projects')
  const view = (await talent('sync')).view
  const row = collectProjects(view.convs, false)[0]
  assert.equal(row.pendingReview, true)
  assert.deepEqual(row.history.filter(record => record.state === 'stageAccepted').map(record => record.stage), ['阶段 1/3', '阶段 2/3'])
  assert.equal(row.history.at(-1).round, 4)
  assert.equal(view.providers[0].completed, 1)
})

test('验收后双方各记一次，评价不重复累计，也不对第三人泄露评价内容', async () => {
  const { company, talent, cid, outsider } = await exchangeRoom()
  const trial = await company('trial', { cid, samples: '页面预览', criteria: '打开页面' })
  const msgId = trial.view.convs[0].messages.at(-1).id
  await talent('answer', { cid, msgId, accept: true })
  await talent('milestone', { cid, msgId, step: 'deliver', version: 0, note: '页面完成' })
  assert.equal((await company('sync')).view.companies[0].completed, 0)
  await company('milestone', { cid, msgId, step: 'accept', version: 1, note: '核对完毕' })
  await company('milestone', { cid, msgId, step: 'rate', version: 2, stars: 5, note: '只给对方的评价说明' })
  const view = (await talent('sync')).view
  assert.equal(view.companies[0].completed, 1)
  assert.equal(view.providers[0].completed, 1)
  assert.doesNotMatch(JSON.stringify((await outsider('sync')).view), /只给对方的评价说明/)
})

test('双方独立评价只允许验收后各一次，分项与评语不公开，合作方按账号去重', async () => {
  const { company, talent, outsider, cid, record } = await exchangeRoom()
  const { collectProjects } = require('../aimatch/utils/projects')
  const accept = async () => {
    const trial = await company('trial', { cid, samples: '网页样稿', criteria: '独立核对' })
    const msgId = trial.view.convs[0].messages.at(-1).id
    await talent('answer', { cid, msgId, accept: true })
    await talent('milestone', { cid, msgId, step: 'deliver', version: 0, note: '模拟交付' })
    assert.ok((await talent('reviewTrial', { cid, msgId, step: 'rate', version: 1, stars: 4, note: '未验收' })).error)
    await company('milestone', { cid, msgId, step: 'accept', version: 1, note: '已复核' })
    return msgId
  }
  const msgId = await accept()
  const input = { cid, msgId, step: 'rate', version: 2, stars: 4, scores: [4, 5, 3], note: '仅供双方核对的说明' }
  const revision = record.room.revision
  for (const scores of [[5], [1, 2, 0], [1, 2, 6], [1, 2.5, 3], [1, '2', 4], { stars: 5 }]) {
    assert.ok((await talent('reviewTrial', { ...input, scores })).error)
  }
  assert.ok((await outsider('reviewTrial', input)).error)
  assert.ok((await talent('milestone', input)).error)
  assert.equal(record.room.revision, revision)
  const first = await talent('reviewTrial', { ...input, role: 'client' })
  const thread = first.view.convs[0]
  assert.equal(thread.messages.at(-1).payload.review.role, 'provider')
  assert.equal(thread.messages[0].payload.phase, 'accepted')
  assert.equal(thread.messages[0].payload.lastNote, '已复核')
  assert.equal(collectProjects([thread], false)[0].group, 'done')
  assert.equal(collectProjects([thread], true)[0].action, '去评价')
  assert.ok((await talent('reviewTrial', { ...input, version: 3 })).error)
  assert.ok((await company('reviewTrial', input)).error)
  const second = await company('reviewTrial', { ...input, version: 3, stars: 5, scores: [5, 5, 4] })
  const row = collectProjects(second.view.convs, true)[0]
  assert.equal(row.stars, 5)
  assert.equal(row.providerStars, 4)
  assert.match(row.history.at(-2).detail, /需求清晰度 4 星/)
  assert.match(row.history.at(-1).detail, /交付质量 5 星/)
  assert.ok((await company('reviewTrial', { ...input, version: 4 })).error)
  const nextId = await accept()
  await company('milestone', { cid, msgId: nextId, step: 'rate', version: 2, stars: 3, note: '旧端评价' })
  const reverse = await talent('reviewTrial', { ...input, msgId: nextId, version: 3 })
  assert.ok(reverse.value, reverse.error)
  for (const profile of [reverse.view.companies[0], reverse.view.providers[0]]) {
    assert.equal(profile.completed, 2)
    assert.equal(profile.partnerCount, 1)
    assert.doesNotMatch(JSON.stringify(profile), /仅供双方|providerStars|"scores"|"stars"/)
  }
  assert.doesNotMatch(JSON.stringify((await outsider('sync')).view), /仅供双方|旧端评价|providerStars|"scores"/)
})

test('交换仅限会话双方及指定字段；双方同意后按需读取，不将明文写入消息或同步结果', async () => {
  const { company, talent, outsider, cid, save, record } = await exchangeRoom()
  const key = 'wechat'
  const own = await save(talent, key, 'fiction_maker')
  await save(talent, 'phone', '13800000001')
  const request = { cid, key, version: own }
  assert.ok((await talent('requestContact', { ...request, key: 'email' })).error)
  const sent = await talent('requestContact', request)
  const msgId = sent.view.convs[0].messages.at(-1).id
  const card = { cid, key, msgId }
  assert.equal(sent.view.convs[0].messages.at(-1).payload.status, 'pending')
  assert.ok((await talent('requestContact', request)).error)
  assert.ok((await talent('respondContact', { ...card, version: own, decision: 'accept' })).error)
  assert.ok((await company('respondContact', { ...card, version: 0, decision: 'accept' })).error)
  assert.ok((await company('revealContact', card)).error)
  const version = await save(company, key, 'fiction_company')
  assert.ok((await company('requestContact', { cid, key, version })).error)
  const response = { ...card, version, decision: 'accept' }
  assert.ok((await outsider('respondContact', response)).error)
  const accepted = await company('respondContact', response)
  assert.equal(accepted.view.convs[0].messages[0].payload.status, 'accepted')
  assert.ok((await company('respondContact', response)).error)
  const revision = record.room.revision
  assert.equal((await company('revealContact', card)).value.contact, 'fiction_maker')
  assert.equal((await talent('revealContact', card)).value.contact, 'fiction_company')
  assert.equal(record.room.revision, revision)
  assert.ok((await company('revealContact', { ...card, key: 'phone' })).error)
  assert.ok((await outsider('revealContact', card)).error)
  assert.ok((await talent('revealContact', { ...card, msgId: msgId + 1 })).error)
  const syncs = await Promise.all([company('sync'), talent('sync'), outsider('sync')])
  assert.doesNotMatch(JSON.stringify([sent, accepted, syncs, record.room.convs]), /fiction_maker|fiction_company|13800000001/)
  assert.ok((await talent('respondContact', { ...card, decision: 'revoke' })).value)
  assert.ok((await company('revealContact', card)).error)
  assert.ok((await talent('revealContact', card)).error)
})

test('手机号支持拒绝、撤回和重新申请；改号、删除或过期确认均不会泄露新号码', async () => {
  const { company, talent, cid, save } = await exchangeRoom()
  const key = 'phone'
  const version = await save(company, key, '13800000001')
  let peerVersion = await save(talent, key, '13900000002')
  const ask = async () => {
    const result = await company('requestContact', { cid, key, version })
    return { cid, key, msgId: result.view.convs[0].messages.at(-1).id }
  }
  const first = await ask()
  assert.ok((await talent('respondContact', { ...first, decision: 'cancel' })).error)
  assert.ok((await company('respondContact', { ...first, decision: 'cancel' })).value)
  assert.ok((await talent('respondContact', { ...first, decision: 'accept', version: peerVersion })).error)
  const second = await ask()
  assert.ok((await company('respondContact', { ...second, decision: 'decline' })).error)
  assert.ok((await talent('respondContact', { ...second, decision: 'decline' })).value)
  const third = await ask()
  const changed = await save(talent, key, '13911110002')
  assert.ok((await talent('respondContact', { ...third, decision: 'accept', version: peerVersion })).error)
  peerVersion = changed
  assert.ok((await talent('respondContact', { ...third, decision: 'accept', version: peerVersion })).value)
  await save(company, 'wechat', 'company_demo')
  assert.equal((await company('revealContact', third)).value.contact, '13911110002')
  await save(talent, key, '')
  await save(talent, key, '13922220002')
  assert.ok((await company('revealContact', third)).error)
  const last = await ask()
  await save(company, key, '13822220001')
  assert.ok((await company('requestContact', { cid, key, version })).error)
  assert.equal((await talent('sync')).view.convs[0].messages.find(item => item.id === last.msgId).payload.status, 'expired')
})

test('线下面谈不强制定位，更新简历不丢上门、毕业年份、工作与荣誉', async () => {
  const { device } = mockCloud()
  const company = device('mock-A')
  const maker = device('mock-B')
  const visit = { city: '南昌', visible: false, onsite: true, travelKm: 30, location: null }
  assert.ok((await maker('setLocation', { ...visit, visible: true })).error)
  assert.ok((await maker('setLocation', visit)).value.ok)
  const employer = await company('setLocation', { ...visit, onsiteMeeting: true })
  assert.equal(employer.view.companies[0].onsiteMeeting, true)
  const basic = { name: '联调测试', role: '网页开发', city: '南昌', remote: true, years: '在校生' }
  const extra = { school: '示例理工大学', major: '物联网工程', degree: '本科', graduation: '2029', work: '实习项目', honors: '示例荣誉', certificates: '示例证书' }
  assert.ok((await maker('updateResume', { ...basic, ...extra })).value.ok)
  assert.ok((await maker('updateResume', basic)).value.ok)
  const profile = (await company('sync')).view.providers[0]
  for (const [key, value] of Object.entries(extra)) assert.equal(profile[key], value)
  assert.deepEqual(Array.from(profile.provisions), ['remote', 'onsite'])
  assert.equal(profile.canVisit, true)
  assert.equal(profile.location, undefined)
  assert.equal(profile.locationVisible, false)
  assert.ok((await maker('updateResume', { ...basic, graduation: '9999' })).error)
  assert.ok((await maker('updateResume', { ...basic, honors: '奖'.repeat(601) })).error)
  assert.equal((await maker('updateResume', { ...basic, honors: '' })).view.providers[0].honors, '')
  assert.equal((await maker('updateResume', { ...basic, degree: '' })).view.providers[0].degree, '')
})

test('新版登记真实协议版本与服务端时间，旧账号不代签，重新确认只作用于自己', async () => {
  const { device } = mockCloud()
  const { PRIVACY_VERSION: policy } = require('../aimatch/config/constants')
  const member = device('consent-test')
  const registration = { role: 'provider', name: '试用档案', direction: '设计', accepted: true }
  assert.match((await member('register', { ...registration, policy: 'unknown' })).error, /协议已更新/)
  const joined = (await member('register', { ...registration, policy, at: 1 })).view
  assert.equal(joined.me.consent.version, policy)
  assert.ok(joined.me.consent.at > 1)
  const legacy = device('mock-A')
  const previous = (await legacy('sync')).view
  assert.equal(previous.me.consent, null)
  const input = { owner: previous.me.id, confirm: true, revision: previous.revision, policy }
  assert.ok((await member('acceptPolicy', input)).error)
  assert.ok((await legacy('acceptPolicy', { ...input, policy: 'wrong' })).error)
  assert.equal((await legacy('acceptPolicy', input)).view.me.consent.version, policy)
  assert.equal((await device('mock-B')('sync')).view.me.consent, null)
  assert.equal((await member('sync')).view.me.consent.at, joined.me.consent.at)
})

test('注销仅限本人无关联普通账号，必须二次确认，清除档案、联系方式、头像和账号映射', async () => {
  const { device, uploads, record } = mockCloud()
  const person = device('empty-profile')
  const registration = { role: 'provider', name: '待退出测试者', direction: '设计', accepted: true }
  const joined = (await person('register', registration)).view
  const image = fs.readFileSync(path.join(__dirname, '../aimatch/assets/tab-me.png')).toString('base64')
  await person('setAvatar', { image })
  const view = (await person('setContact', { key: 'wechat', value: 'sample_test' })).view
  const input = { owner: view.me.id, revision: view.revision, confirm: true, phrase: '确认注销' }
  assert.equal(view.me.closeReason, '')
  assert.equal(uploads.size, 1)
  for (const patch of [{ owner: 'other' }, { revision: joined.revision }, { confirm: false }, { phrase: '' }]) {
    assert.ok((await person('closeAccount', { ...input, ...patch })).error)
  }
  assert.equal(uploads.size, 1)
  const result = await person('closeAccount', input)
  assert.equal(result.value.closed, true)
  assert.equal(result.registrationRequired, true)
  assert.equal(uploads.size, 0)
  assert.ok(!JSON.stringify(record.room).includes(view.me.id))
  assert.ok(!JSON.stringify(record.room).includes('sample_test'))
  assert.ok((await person('sync')).registrationRequired)
  assert.notEqual((await person('register', registration)).view.me.id, view.me.id)
})

test('固定或有业务的账号不得直接注销，隐私申请与举报隔离，重复操作和越权失败', async () => {
  const { company, talent, outsider, cid } = await exchangeRoom()
  await talent('send', { cid, text: '需保留的会话' })
  for (const member of [company, talent]) {
    const current = (await member('sync')).view
    const input = { owner: current.me.id, revision: current.revision, confirm: true, phrase: '确认注销' }
    assert.ok(current.me.closeReason)
    assert.ok((await member('closeAccount', input)).error)
    assert.ok((await outsider('requestExit', { ...input, reason: '删除个人资料' })).error)
    const apply = await member('requestExit', { ...input, reason: '退出内测并注销' })
    assert.equal(apply.view.me.reports.length, 1)
    assert.equal(apply.view.me.reports[0].privacy, true)
    assert.equal(apply.view.convs[0].messages.at(-1).text, '需保留的会话')
    assert.match((await member('requestExit', { ...input, revision: apply.view.revision, reason: '更正资料' })).error, /已有申请/)
  }
  assert.equal((await outsider('sync')).view.me.reports.length, 0)
})

test('一键清除私密资料撤销已有交换、简历授权及坐标，保留对方资料和项目', async () => {
  const { company, talent, cid, save, record } = await exchangeRoom()
  const key = 'wechat'
  const version = await save(talent, key, 'fiction_maker')
  const peer = await save(company, key, 'fiction_peer')
  const sent = await talent('requestContact', { cid, key, version })
  const msgId = sent.view.convs[0].messages.at(-1).id
  const accepted = await company('respondContact', { cid, key, msgId, decision: 'accept', version: peer })
  assert.ok(accepted.view)
  await talent('resumePrivacy', { restricted: true })
  await talent('shareResume', { cid, allow: true })
  const state = (await talent('setLocation', { city: '南昌', visible: true, travelKm: 30, onsite: true, location: { latitude: 28, longitude: 116 } })).view
  const input = { owner: state.me.id, revision: state.revision, confirm: true }
  assert.ok((await company('clearPrivate', input)).error)
  const cleared = (await talent('clearPrivate', input)).view
  assert.equal(cleared.me.resumeGrants.length, 0)
  assert.equal(cleared.providers[0].location, null)
  assert.ok(!record.room.privateContacts[input.owner])
  assert.ok((await company('revealContact', { key, cid, msgId })).error)
  assert.ok((await company('sync')).view.me.contactSummary.wechat)
  assert.equal(cleared.convs.length, 1)
  assert.ok((await talent('clearPrivate', input)).error)
})

test('头像只由当前账号上传、更新和移除，资料和列表读回一致', async () => {
  const { device, uploads, record } = mockCloud()
  const person = device('new-provider')
  const client = device('mock-A')
  const display = require('../aimatch/utils/identities')
  const image = fs.readFileSync(path.join(__dirname, '../aimatch/assets/tab-me.png')).toString('base64')
  assert.equal((await person('setAvatar', { image })).registrationRequired, true)
  const joined = await person('register', { role: 'provider', name: '小陈', direction: '开发', accepted: true })
  assert.equal(display(joined.view).me.name, '小陈')
  assert.ok((await person('setAvatar', { image: 'invalid' })).error)
  const url = display((await person('setAvatar', { image })).view).me.avatar
  assert.match(url, /^av_[a-f0-9]{24}$/)
  const stored = record.room.providers.find(profile => profile.id === joined.view.me.id).avatar
  assert.equal(stored, url)
  assert.equal(JSON.stringify(record.room).includes(image), false)
  assert.equal((await person('getAvatar', { id: url })).image, image)
  assert.equal((await client('getAvatar', { id: url })).mime, 'image/png')
  assert.ok((await device('mock-B')('getAvatar', { id: url })).error)
  assert.ok((await person('getAvatar', { id: 'pilot_v1' })).error)
  assert.ok(uploads.has(stored))
  assert.equal(display((await person('sync')).view).me.avatar, url)
  assert.equal(display((await client('sync')).view).providers.find(profile => profile.id === joined.view.me.id).avatar, url)
  assert.equal(display((await person('setAvatar', { remove: true })).view).me.avatar, '')
  assert.equal(uploads.size, 0)
})

test('企业换图失败保留原头像，换图成功删除旧图片，不允许跨账号读取不可见头像', async () => {
  const storage = {}
  const { device, uploads } = mockCloud(storage)
  const company = device('mock-A')
  const display = require('../aimatch/utils/identities')
  const image = fs.readFileSync(path.join(__dirname, '../aimatch/assets/tab-me.png')).toString('base64')
  const first = await company('setAvatar', { image })
  const original = display(first.view).me.avatar
  const [fileID] = uploads.keys()
  assert.ok(original)
  assert.equal((await company('getAvatar', { id: original })).image, image)
  assert.ok((await device('mock-B')('getAvatar', { id: original })).error)
  storage.failUpload = true
  assert.match((await company('setAvatar', { image })).error, /保存失败/)
  storage.failUpload = false
  assert.deepEqual([...uploads.keys()], [fileID])
  assert.equal(display((await company('sync')).view).me.avatar, original)
  const second = await company('setAvatar', { image })
  assert.notEqual(display(second.view).me.avatar, original)
  assert.equal(uploads.has(fileID), false)
  assert.ok((await company('getAvatar', { id: original })).error)
  assert.equal(uploads.size, 1)
})
