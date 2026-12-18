const { test } = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { examples, cloudSource, demoSource, connect } = require('./source.js')
const { createDesk } = require('./server.js')
const { moderate, project } = require('./operations.js')
const accounts = require('../小程序试点版/cloudfunctions/aimatch/utils/accounts.js')
const { fresh } = require('../小程序试点版/cloudfunctions/aimatch/utils/room.js')
const { verified, materials } = require('../小程序试点版/tools/verification-fixture.js')

const agent = { id: 'desk-only', name: '审核员A', writable: true }
const command = (room, action, id) => ({ revision: room.revision, action, id, note: '材料已复查确认', confirmed: true })
const change = (room, action, id) => moderate(room, command(room, action, id), agent)

function fixture () {
  const room = fresh(true)
  const register = (name, role) => accounts.register(room, name, { name, role, direction: 'AI 开发', accepted: true })
  const company = register('测试企业', 'client')
  verified(room, company.id)
  const talent = register('测试开发者', 'provider')
  const stranger = register('另一开发者', 'provider')
  const { id: needId } = accounts.apply(room, company, 'addNeed', { title: '订单信息自动提取任务', desc: '从公开模拟材料中提取订单编号与发货日期，给出汇总表格。', category: 'enterprise', negotiable: true })
  const { id: cid } = accounts.apply(room, talent, 'direct', { needId })
  accounts.apply(room, talent, 'send', { cid, text: '仅沟通者可见的内容' })
  return { room, company, talent, stranger, needId, cid }
}

test('看板不计联调档案、空会话或联调试做，不将验收和评价重复计数', () => {
  const room = examples()
  const before = project(room).totals
  assert.equal(before.accepted, 1)
  room.convs[0].messages.find(item => item.kind === 'trial').payload.phase = 'rated'
  room.convs.push({ need_id: 'n1', provider_id: 'p2', messages: [] })
  assert.deepEqual(project(room).totals, before)
  room.accounts = {}
  const empty = project(room)
  for (const key of ['users', 'companies', 'providers', 'chats', 'accepted', 'needs']) assert.equal(empty.totals[key], 0)
  assert.equal(empty.users[0].source, 'legacy')
  assert.equal(empty.trend.length, 14)
  assert.equal(empty.totals.reviews, 3)
})

test('后台响应只包含必要字段，不带联系人、定位、聊天内容、附件或注册映射', () => {
  const { room, talent } = fixture()
  room.privateContacts = { [talent.id]: { phone: '13812345678' } }
  room.providers.at(-1).location = { latitude: 54.12345, longitude: 131.34312 }
  room.accounts.internalOnly = room.accounts['测试开发者']
  room.convs[0].messages.push({ kind: 'file', payload: { ref: 'att_private_data' } })
  room.needs[0].desc += '邮箱 abc@example.org，手机号 135 0000 1222'
  const result = JSON.stringify(project(room))
  assert.doesNotMatch(result, /13812345678|54\.12345|privateContacts|internalOnly|仅沟通者可见|att_private_data|abc@example|135 0000/)
})

test('举报限本人可见对象，不得重复提交；仅举报人能查看平台处理进度', () => {
  const { room, company, talent, stranger, needId, cid } = fixture()
  const chat = { kind: 'chat', target: cid, category: '骚扰或广告', detail: '收到多次无关的课程广告' }
  assert.throws(() => accounts.apply(room, stranger, 'report', chat), /不可用/)
  assert.throws(() => accounts.apply(room, talent, 'report', { ...chat, detail: '手机号 137 1234 5678' }), /隐私|私人/)
  accounts.apply(room, company, 'report', chat)
  assert.throws(() => accounts.apply(room, company, 'report', chat), /重复/)
  const id = room.reports[0].id
  assert.equal(room.reports[0].subject, talent.id)
  change(room, 'handling', id)
  assert.equal(accounts.snapshot(room, company).me.reports[0].status, 'handling')
  assert.equal(accounts.snapshot(room, talent).me.reports.length, 0)
  assert.equal(accounts.snapshot(room, stranger).me.reports.length, 0)
  change(room, 'resolved', id)
  assert.equal(accounts.snapshot(room, company).me.reports[0].note, '材料已复查确认')
  assert.throws(() => change(room, 'dismissed', id), /已变化/)
  accounts.apply(room, stranger, 'report', { ...chat, kind: 'need', target: needId })
  assert.equal(room.reports[0].subject, company.id)
  change(room, 'dismissed', room.reports[0].id)
  assert.equal(room.opsLog.length, 3)
  assert.doesNotMatch(JSON.stringify(accounts.snapshot(room, talent)), /opsLog|课程广告|审核员A/)
})

test('限制账号阻止发信、发布，保留举报与隐私撤回，恢复后可以发信', () => {
  const { room, company, talent, cid } = fixture()
  change(room, 'restrict', talent.id)
  assert.equal(accounts.snapshot(room, talent).me.restricted, true)
  assert.throws(() => accounts.apply(room, talent, 'send', { cid, text: '发送测试' }), /限制/)
  accounts.apply(room, talent, 'report', { kind: 'chat', target: cid, category: '虚假信息', detail: '请帮忙核实描述' })
  accounts.apply(room, talent, 'resumePrivacy', { restricted: true })
  change(room, 'release', talent.id)
  accounts.apply(room, talent, 'send', { cid, text: '恢复正常' })
  change(room, 'restrict', company.id)
  assert.throws(() => accounts.apply(room, company, 'addNeed', {}), /限制/)
})

test('下架后大厅不可见，保留原会话，不允许企业自行重发；解禁尊重原撤销状态', () => {
  const { room, company, talent, stranger, needId } = fixture()
  change(room, 'hide', needId)
  assert.equal(accounts.snapshot(room, stranger).needs.length, 0)
  const view = accounts.snapshot(room, talent)
  assert.equal(view.needs[0].moderated, true)
  assert.equal(view.needs[0].desc, '')
  assert.equal(view.convs.length, 1)
  assert.throws(() => accounts.apply(room, talent, 'direct', { needId }), /下架/)
  assert.throws(() => accounts.apply(room, company, 'setNeedStatus', { needId, status: 'open' }), /下架/)
  change(room, 'restore', needId)
  assert.equal(accounts.snapshot(room, stranger).needs[0].status, 'open')
  change(room, 'hide', needId)
  accounts.apply(room, company, 'setNeedStatus', { needId, status: 'closed' })
  change(room, 'restore', needId)
  assert.equal(room.needs[0].status, 'closed')
})

test('认证通过、撤销、退回使用小程序同一状态机，材料不在审核后保留', () => {
  const room = examples()
  const check = room.verifications[0]
  assert.throws(() => moderate(room, command(room, 'approved', check.id), { ...agent, id: check.owner }), /本人/)
  const cmd = { ...command(room, 'approved', check.id), sourceChecked: true, ownerChecked: true, receipt: 'mock' }
  assert.throws(() => moderate(room, cmd, agent), /凭证/)
  moderate(room, cmd, agent, Date.now(), { application: check.id, receipt: 'mock' })
  assert.equal(check.evidence, undefined)
  assert.equal(project(room).totals.reviews, 2)
  assert.ok(project(room).users.find(item => item.id === check.owner).badges.length)
  assert.throws(() => change(room, 'rejected', check.id), /状态/)
  change(room, 'revoked', check.id)
  change(room, 'rejected', 'vr_1')
  assert.equal(project(room).users.find(item => item.id === check.owner).badges.length, 0)
})

test('拒绝无授权、无理由、缺少确认、过期或重复的请求', async () => {
  const source = demoSource()
  const view = await source.read()
  const action = command(view, 'approved', 'vr_0')
  assert.throws(() => moderate(examples(), action, { ...agent, writable: false }), /只读/)
  await assert.rejects(source.write({ ...action, note: '通过' }), /理由/)
  await assert.rejects(source.write({ ...action, confirmed: false }), /确认/)
  await assert.rejects(source.write(action), /凭证/)
  const { receipt } = await source.inspect(action.id)
  await assert.rejects(source.write({ ...action, receipt }), /分别核实/)
  await source.write({ ...action, receipt, sourceChecked: true, ownerChecked: true })
  await assert.rejects(source.write(action), /刷新/)
  assert.equal((await source.read()).audit.length, 1)
  assert.throws(() => connect({ AIMATCH_MODE: 'prod' }), /测试环境/)
  assert.throws(() => connect({ AIMATCH_MODE: 'test-write', AIMATCH_ENV: 'unknown' }), /测试环境/)
})

test('模拟 CloudBase：只读不发起事务，拒绝旧版本，单事务仅更新指定字段并另存日志', async () => {
  const room = examples()
  const changes = []
  const logs = []
  let transactions = 0
  const db = {
    collection: () => ({ doc: () => ({ get: async () => ({ data: [{ room }] }) }) }),
    runTransaction: async callback => {
      transactions++
      return callback({ collection: name => {
        assert.equal(name, 'aimatch_rooms')
        return { doc: id => id === 'pilot_v1' ? { get: async () => ({ data: { room: structuredClone(room) } }),
          update: async patch => ({ updated: changes.push(patch) }) } : { create: async log => ({ inserted: logs.push(log) }) } }
      } })
    }
  }
  const ro = cloudSource(db, { ...agent, writable: false })
  const action = command(await ro.read(), 'hide', 'n1')
  await assert.rejects(ro.write(action), /只读/)
  assert.equal(transactions, 0)
  const writer = cloudSource(db, agent)
  await assert.rejects(writer.write(action), /部署/)
  room.deskVersion = 2
  const result = await writer.write(action)
  assert.equal(result.revision, room.revision + 1)
  assert.deepEqual(Object.keys(changes[0]), ['room.needs', 'room.revision', 'room.opsLog'])
  assert.equal(logs[0].action, 'hide')
})

test('云端凭证按申请和审核员隔离，后台审核后删图并解除企业招募暂停', async () => {
  const room = examples()
  room.deskVersion = 2
  const row = room.verifications[0]
  const related = room.needs.find(item => item.company_id === row.owner)
  delete related.demoListing
  const proofRef = row.proofRef
  const documents = new Map([[proofRef, { ...materials(), application: row.id, owner: row.owner }]])
  const database = {
    runTransaction: async apply => apply(database),
    collection: () => ({ doc: id => ({
      get: async () => ({ data: [structuredClone(id === 'pilot_v1' ? { room } : documents.get(id))] }),
      update: async patch => {
        for (const [key, value] of Object.entries(patch)) room[key.slice(5)] = value
        return { updated: 1 }
      },
      remove: async () => ({ deleted: Number(documents.delete(id)) }),
      create: async () => ({ inserted: 1 })
    }) })
  }
  const desk = cloudSource(database, agent)
  const view = await desk.read()
  assert.equal(view.needs.find(item => item.id === related.id).status, 'paused')
  assert.doesNotMatch(JSON.stringify(view), /vrp_|91000000A000000005|\/9j\//)
  await assert.rejects(cloudSource(database, { ...agent, writable: false }).inspect(row.id), /不可/)
  await assert.rejects(cloudSource(database, { ...agent, id: row.owner }).inspect(row.id), /权限/)
  const file = await desk.inspect(row.id)
  assert.equal(file.images.length, 2)
  const input = { ...command(view, 'approved', row.id), receipt: file.receipt, sourceChecked: true, ownerChecked: true }
  await assert.rejects(cloudSource(database, { ...agent, id: 'another' }).write(input), /凭证/)
  const after = await desk.write(input)
  assert.equal(documents.size, 0)
  assert.equal(after.needs.find(item => item.id === related.id).status, 'open')
  assert.doesNotMatch(JSON.stringify(after), /91000000A000000005|\/9j\//)
  await assert.rejects(desk.inspect(row.id), /不可用/)
})

test('本机接口校验工作台授权和操作来源，静态资源限制为页面所需文件', async context => {
  const { server, key } = createDesk({ ...demoSource(), mode: 'test' })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  context.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const headers = { 'x-desk-key': key }
  assert.equal((await fetch(origin + '/api/overview')).status, 403)
  assert.equal((await fetch(origin + '/source.js', { headers })).status, 404)
  const read = await fetch(origin + '/api/overview', { headers })
  assert.equal(read.status, 200)
  assert.equal(read.headers.get('cache-control'), 'no-store')
  const view = await read.json()
  assert.equal(view.writable, false)
  const body = JSON.stringify(command(view, 'restrict', 'p1'))
  assert.equal((await fetch(origin + '/api/moderate', { method: 'POST', headers, body })).status, 403)
})
