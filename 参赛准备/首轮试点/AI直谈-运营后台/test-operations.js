const { test } = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { examples, cloudSource, demoSource, connect, writeScope } = require('./source.js')
const { createDesk, deskMode } = require('./server.js')
const { moderate, project } = require('./operations.js')
const accounts = require('../小程序试点版/cloudfunctions/aimatch/utils/accounts.js')
const { fresh } = require('../小程序试点版/cloudfunctions/aimatch/utils/room.js')
const { verified, materials } = require('../小程序试点版/tools/verification-fixture.js')

const agent = { id: 'desk-only', name: '审核员A', writable: true }
const command = (room, action, id) => ({ revision: room.revision, action, id, note: '材料已复查确认', confirmed: true })
const change = (room, action, id) => moderate(room, command(room, action, id), agent)

test('多人审核必须使用专用参数、明确写入模式与独立身份，默认入口不写入', () => {
  assert.equal(deskMode(['--beta-read', '--login'], undefined).readOnly, true)
  assert.equal(deskMode(['--beta-review'], 'beta-write').readOnly, false)
  for (const [args, mode] of [
    [[], 'beta-write'], [['--beta-read'], 'beta-write'], [['--beta-review'], 'test-write'], [['--b2'], 'beta-write'],
    [['--beta-review', '--beta-read'], 'beta-write'], [['--beta-review', '--login'], 'beta-write'], [['--beta-review'], undefined]
  ]) assert.throws(() => deskMode(args, mode), /混用|不匹配/)
  assert.throws(() => cloudSource({}, agent, null, () => agent.name, true), /单条授权/)
  assert.throws(() => cloudSource({}, { ...agent, id: 'viewer' }, { target: 'n1' }, () => agent.name, true), /独立审核员/)
})

test('多人积压提醒只计有有效提交时间且满 24 小时的未结项，结案立即消除提醒', () => {
  const room = examples()
  const now = Date.UTC(2026, 11, 20, 6)
  const threshold = now - 86400000
  room.reports = [
    { id: 'early', status: 'pending', createdAt: threshold + 1 },
    { id: 'due', status: 'handling', createdAt: threshold },
    { id: 'done', status: 'resolved', createdAt: threshold - 1 },
    { id: 'missing', status: 'pending' },
    { id: 'future', status: 'pending', createdAt: now + 1 }
  ]
  room.verifications = [{ id: 'review', type: 'company', betaSimulation: true, proofVersion: 2, status: 'pending', createdAt: threshold - 3600000 }]
  const snapshot = project(room, now, true)
  assert.equal(snapshot.totals.agedReviews, 1)
  assert.equal(snapshot.totals.agedReports, 1)
  assert.equal(snapshot.reviews[0].waitHours, 25)
  assert.equal(snapshot.reports.find(row => row.id === 'due').waitHours, 24)
  assert.equal(snapshot.reports.find(row => row.id === 'early').waitHours, 23)
  assert.equal(project(room, now).totals.agedReports, undefined)
  room.reports[1].status = 'dismissed'
  room.verifications[0].status = 'rejected'
  assert.equal(project(room, now, true).totals.agedReports, 0)
  assert.equal(project(room, now, true).totals.agedReviews, 0)
})

test('多人看板微信去重、按最早注册时间统计，隐私、申诉、普通举报分别计数', () => {
  const room = examples()
  const now = Date.UTC(2026, 11, 19, 4)
  room.accounts = { member: { id: 'p1', role: 'provider', createdAt: now }, member_other: { id: 'co1', role: 'client', createdAt: now - 86400000 } }
  room.reports.push({ id: 'rp_private', kind: 'privacy', status: 'pending', category: '更正资料' },
    { id: 'rp_dispute', kind: 'chat', status: 'handling', category: '履约申诉 · 验收' },
    { id: 'rp_done', kind: 'privacy', status: 'resolved' })
  const view = project(room, now, true)
  assert.equal(view.totals.users, 1)
  assert.equal(view.totals.profiles, 2)
  assert.equal(view.totals.companies, 1)
  assert.equal(view.totals.providers, 1)
  assert.equal(view.trend.at(-2).users, 1)
  assert.equal(view.trend.at(-1).users, 0)
  assert.equal(view.totals.privacy, 1)
  assert.equal(view.totals.disputes, 1)
  assert.equal(view.totals.reports, 4)
  assert.equal(view.reports.find(row => row.id === 'rp_private').channel, 'privacy')
  assert.doesNotMatch(JSON.stringify(view), /member_other|privateContacts|proofRef/)
})

test('多人看板和恢复招募只认可明确标记的企业模拟申请，不采信旧记录或字符串标记', () => {
  const room = examples()
  const company = room.companies[0]
  const need = room.needs[0]
  Object.assign(need, { category: 'enterprise', company_id: company.id, moderated: true, status: 'open' })
  const row = { ...verified(room, company.id).verifications[0], betaSimulation: 'true' }
  room.verifications = [row]
  for (const flag of [undefined, 'true', false]) {
    row.betaSimulation = flag
    const view = project(room, Date.now(), true)
    assert.equal(view.reviews[0].status, 'outdated')
    assert.equal(view.users.find(item => item.id === company.id).badges.length, 0)
    assert.equal(view.needs.find(item => item.id === need.id).original, 'paused')
  }
  const { log } = moderate(room, command(room, 'restore', need.id), agent, Date.now(), null, true)
  assert.equal(log.after, 'paused')
  row.betaSimulation = true
  assert.equal(project(room, Date.now(), true).needs.find(item => item.id === need.id).status, 'open')
})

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

test('B1 双机固定身份单独核对：预置档案、已撤销需求和有消息的会话不混入注册统计', async () => {
  const { cliReader } = require('./read-only.js')
  const room = fresh(true)
  const company = accounts.resolve(room, '', 'client')
  const talent = accounts.resolve(room, '', 'provider')
  const source = cliReader('aizhitan-test-fixture', async () => JSON.stringify({ data: { results: [[{ room }]] } }))
  const initial = await source.read()
  assert.deepEqual(initial.pilot, { profiles: 2, needs: 0, chats: 0 })
  const { id: needId } = accounts.apply(room, company, 'addNeed', { category: 'small', title: '工作室介绍网页制作',
    desc: '用模拟图片和说明制作一页工作室简介，提供可操作的首页。', negotiable: true })
  const { id: cid } = accounts.apply(room, talent, 'direct', { needId })
  assert.deepEqual((await source.read()).pilot, { profiles: 2, needs: 1, chats: 0 })
  accounts.apply(room, talent, 'send', { cid, text: '联调消息正文不可见' })
  accounts.apply(room, company, 'send', { cid, text: '回复仍属于同一会话' })
  accounts.apply(room, company, 'setNeedStatus', { needId, status: 'closed' })
  const after = await source.read()
  assert.deepEqual(after.pilot, { profiles: 2, needs: 1, chats: 1 })
  assert.deepEqual(after.totals, initial.totals)
  assert.deepEqual(after.trend, initial.trend)
  assert.equal(after.needs[0].source, 'legacy')
  assert.equal(after.needs[0].status, 'closed')
  assert.doesNotMatch(JSON.stringify(after), /联调消息正文不可见|回复仍属于同一会话/)
})

test('B1 混合身份会话只归联调，注册双方的会话仍计入概览，缺失档案不冒充联调', () => {
  const { room, needId } = fixture()
  const tester = accounts.resolve(room, '', 'provider')
  room.revision++
  const { id: cid } = accounts.apply(room, tester, 'direct', { needId })
  accounts.apply(room, tester, 'send', { cid, text: '我想了解这个测试项目' })
  room.convs.push({ need_id: needId, provider_id: 'missing', messages: [{ kind: 'text' }] })
  const view = project(room)
  assert.deepEqual(view.pilot, { profiles: 2, needs: 0, chats: 1 })
  assert.equal(view.needs[0].source, 'registered')
  assert.equal(view.totals.chats, 1)
  assert.equal(view.totals.needs, 1)
  assert.equal(view.totals.users, 3)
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

test('申诉须本人明确同意，进度快照由服务端核验，已屏蔽仍可提交且不会公开私密材料', () => {
  const { evidence } = require('../小程序试点版/aimatch/utils/cooperation')
  const { room, company, talent, stranger, cid } = fixture()
  const thread = room.convs.find(item => item.id === cid)
  accounts.apply(room, company, 'trial', { cid, samples: '私密交付内容', criteria: '私密验收细则' })
  const msgId = thread.messages.at(-1).id
  assert.equal(evidence(thread, msgId), null)
  accounts.apply(room, talent, 'answer', { cid, msgId, accept: true })
  const claim = { kind: 'chat', target: cid, msgId, category: '履约申诉', issue: '验收分歧', detail: '申请重新复核试做结果', consent: true, evidence: evidence(thread, msgId) }
  accounts.apply(room, talent, 'deliverResult', { cid, msgId, version: 0, step: 'deliver', note: '绝密交付说明', url: 'https://example.org/secret' })
  const report = (patch, who = talent) => accounts.apply(room, who, 'report', { ...claim, ...patch })
  assert.throws(() => report({}), /记录已变化/)
  claim.evidence = evidence(thread, msgId)
  for (const patch of [{ consent: false }, { msgId: 1 }, { issue: '未知问题' }, { evidence: '伪造记录' }, { detail: '外链 https://example.org' }]) {
    assert.throws(() => report(patch))
  }
  assert.throws(() => report({}, stranger))
  accounts.apply(room, company, 'blockPeer', { cid, block: true })
  report({})
  assert.throws(() => report({}), /重复/)
  const entry = project(room).reports[0]
  assert.match(entry.evidence, /待验收.*累计交付 1 版/)
  assert.doesNotMatch(JSON.stringify(entry), /私密|绝密|example.org|仅沟通者可见/)
  accounts.apply(room, talent, 'milestone', { cid, msgId, step: 'stop', version: 1 })
  assert.equal(project(room).reports[0].evidence, claim.evidence)
  assert.notEqual(evidence(thread, msgId), claim.evidence)
  change(room, 'handling', entry.id)
  change(room, 'resolved', entry.id)
  const own = accounts.snapshot(room, talent).me.reports[0]
  assert.equal(own.note, '材料已复查确认')
  assert.equal(own.detail, claim.detail)
  assert.equal(own.evidence, claim.evidence)
  for (const other of [company, stranger]) assert.deepEqual(accounts.snapshot(room, other).me.reports, [])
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

test('B2 模拟事务：过期审核不取图，凭证删除或日志保存失败时不提交，退回与账号操作可追溯', async () => {
  let room = examples()
  room.deskVersion = 2
  const proofId = room.verifications[0].proofRef
  let proofReads = 0
  let failure = 'remove'
  const audit = []
  const database = { runTransaction: async work => {
    const draft = structuredClone(room)
    let pendingLog
    const result = await work({ collection: () => ({ doc: id => ({
      get: async () => {
        if (id !== 'pilot_v1') proofReads++
        return { data: { room: draft } }
      },
      update: async () => ({ updated: 1 }),
      remove: async () => { assert.equal(id, proofId); return { deleted: failure === 'remove' ? 0 : 1 } },
      create: async log => { pendingLog = log; return { inserted: failure === 'log' ? 0 : 1 } }
    }) }) })
    room = draft
    audit.push(pendingLog)
    return result
  } }
  const writer = cloudSource(database, agent)
  const action = (name, id) => writer.write(command(room, name, id))
  await assert.rejects(writer.write({ ...command(room, 'approved', 'vr_0'), revision: room.revision - 1 }), /刷新/)
  assert.equal(proofReads, 0)
  await assert.rejects(action('rejected', 'vr_0'), /凭证清理失败/)
  assert.equal(room.verifications[0].status, 'pending')
  failure = 'log'
  await assert.rejects(action('handling', 'rp_a'), /日志未保存/)
  assert.equal(room.reports[0].status, 'pending')
  assert.deepEqual(audit, [])
  failure = ''
  await action('rejected', 'vr_0')
  assert.equal(room.verifications[0].proofRef, undefined)
  await action('handling', 'rp_a')
  await action('resolved', 'rp_a')
  await action('restrict', 'p1')
  assert.deepEqual(room.restrictedUsers, ['p1'])
  await action('release', 'p1')
  assert.deepEqual(room.restrictedUsers, [])
  assert.deepEqual(audit.map(log => log.action), ['rejected', 'handling', 'resolved', 'restrict', 'release'])
  assert.doesNotMatch(JSON.stringify(audit), /vrp_|proofRef/)
})

test('B2 隔离演练仅使用随机命名的虚构记录，事务中强制回滚，拒绝错误环境', () => {
  const { rollbackCheck } = require('./check-b2.js')
  for (const env of ['prod', '', undefined, "aizhitan-test-1'", 'aizhitan-test-1;']) assert.throws(() => rollbackCheck(env), /测试环境/)
  const { sql, prefix, actions } = rollbackCheck('aizhitan-test-fixture')
  assert.equal(actions.length, 10)
  assert.equal(new Set(actions).size, actions.length)
  assert.doesNotMatch(sql, /pilot_v1|ops_v1_|privateContacts|TENCENTCLOUD|OPENID|CREATE TABLE|DROP TABLE/i)
  assert.match(sql, /RAISE SQLSTATE 'ZB201' USING MESSAGE = 'B2_ROLLBACK'/)
  assert.equal(sql.match(/B2_NOT_EMPTY/g).length, 2)
  const commands = JSON.parse(sql.match(/jsonb_array_elements\('(.+?)'::jsonb\) LOOP/)[1])
  for (const { command } of commands) {
    assert.equal(command.insert || command.update || command.delete, 'aimatch_rooms')
    for (const row of command.documents || command.updates || command.deletes) assert.ok((row.q || row)._id.startsWith(prefix))
  }
  assert.notEqual(rollbackCheck('aizhitan-test-fixture').prefix, prefix)
})

test('B2 只读检查识别测试标题的常见输入差异，核对同一需求的举报，不放开写入', async () => {
  const { readiness } = require('./check-b2.js')
  const { room, needId } = fixture()
  room.deskVersion = 2
  const need = room.needs[0]
  need.category = 'small'
  for (const title of ['Ｂ２测试　网页制作联调', '[B2测试]网页制作联调', 'b2测试 网页制作联调']) {
    need.title = title
    assert.match(readiness(project(room)), /仅供只读核对.*无需重发/)
  }
  const scope = writeScope({ AIMATCH_TARGET: needId, AIMATCH_BACKUP_REVISION: String(room.revision) })
  const database = { collection: () => ({ doc: () => ({ get: async () => ({ data: { room } }) }) }) }
  await assert.rejects(cloudSource(database, agent, scope).read(), /标题/)
  const view = project(room)
  view.reports = [{ kind: 'need', needId: 'other', detail: '【B2测试】其他需求' }, { kind: 'chat', needId, detail: '【B2测试】会话' }]
  assert.match(readiness(view), /尚未收到/)
  view.reports.push({ kind: 'need', needId, detail: '非测试说明' })
  assert.match(readiness(view), /已有关联举报/)
  view.reports.at(-1).detail = '【B2测试】不展示具体说明'
  assert.match(readiness(view), /已收到一条/)
  assert.doesNotMatch(readiness(view), /不展示具体说明/)
  view.needs[0].title = 'b2测试 网页制作联调之外的需求'
  assert.match(readiness(view), /没找到/)
  view.needs[0].title = '【B2测试】网页制作联调'
  assert.ok(readiness(view).includes(needId))
  view.needs[0].status = 'closed'
  assert.match(readiness(view), /不在招/)
  view.needs.push({ ...view.needs[0], id: 'other', status: 'open' })
  assert.match(readiness(view), /多条/)
})

test('独立审核员预检：拒绝缺组、管理员、非成员和异常结果，不披露账户或临时授权', () => {
  const { reviewerName, reviewerStatus } = require('./reviewer.js')
  for (const result of ['missing', 'admin', 'outside', '', 'desk-only', 'S-1-5-18', 'S-1-5-21-1-2-3-4\nother']) {
    assert.throws(() => reviewerName(() => result), /审核组|标准 Windows/)
  }
  const first = () => 'S-1-5-21-1-2-3-1001'
  const name = reviewerName(first)
  assert.match(name, /^审核员-[0-9a-f]{12}$/)
  assert.equal(reviewerName(first), name)
  assert.notEqual(reviewerName(() => 'S-1-5-21-1-2-3-1002'), name)
  const output = reviewerStatus({ AIMATCH_OPERATOR: '非审核员代号', AIMATCH_BACKUP_REVISION: '34',
    TENCENTCLOUD_SECRETID: 'not-for-display', TENCENTCLOUD_SECRETKEY: 'not-for-display', TENCENTCLOUD_SESSIONTOKEN: 'not-for-display' }, first)
  assert.match(output, /未验证有效性和权限/)
  assert.match(output, /人工核对恢复点/)
  assert.doesNotMatch(output, /S-1-5-|not-for-display|非审核员代号/)
  const unavailable = reviewerStatus({}, () => { throw new Error('private-error') })
  assert.match(unavailable, /无法核对/)
  assert.doesNotMatch(unavailable, /private-error/)
})

test('独立审核员的专用账户失效后停止读取、看凭证和提交，不发起数据库访问', async () => {
  const { room, needId } = fixture()
  room.deskVersion = 2
  room.needs[0].title = '【B2测试】单条授权'
  const scope = writeScope({ AIMATCH_TARGET: needId, AIMATCH_BACKUP_REVISION: String(room.revision) })
  let reads = 0
  let transactions = 0
  const db = { collection: () => ({ doc: () => ({ get: async () => {
    reads++
    return { data: { room } }
  } }) }), runTransaction: async () => { transactions++ } }
  let current = agent.name
  const desk = cloudSource(db, agent, scope, () => current)
  assert.equal((await desk.read()).deskReady, true)
  current = '另一位审核员'
  await assert.rejects(desk.read(), /身份已变更/)
  await assert.rejects(desk.inspect('vr_fixture'), /身份已变更/)
  await assert.rejects(desk.write(command(room, 'hide', needId)), /身份已变更/)
  assert.equal(reads, 1)
  assert.equal(transactions, 0)
})

test('B2 专职审核：企业方和举报方不能自审，独立操作员也不能改未标记的举报', async () => {
  const { room, company, talent, needId } = fixture()
  room.deskVersion = 2
  accounts.apply(room, talent, 'report', { kind: 'need', target: needId, category: '其他问题', detail: '本机模拟反馈' })
  const report = room.reports[0]
  const scope = writeScope({ AIMATCH_TARGET: report.id, AIMATCH_BACKUP_REVISION: String(room.revision) })
  const get = async () => ({ data: { room: structuredClone(room) } })
  const logs = []
  const db = { runTransaction: async apply => {
    let patch, entry
    const result = await apply({ collection: () => ({ doc: id => id === 'pilot_v1'
      ? { get, update: async changes => { patch = changes; return { updated: 1 } } }
      : { create: async log => { entry = log; return { inserted: 1 } } } }) })
    for (const [key, value] of Object.entries(patch)) room[key.slice(5)] = value
    logs.push(entry)
    return result
  } }
  const desk = cloudSource(db, agent, scope, () => agent.name)
  const handle = command(room, 'handling', report.id)
  await assert.rejects(desk.write(handle), /说明以【B2测试】/)
  report.detail = '【B2测试】本机模拟反馈'
  for (const id of [company.id, talent.id]) await assert.rejects(cloudSource(db, { ...agent, id }, scope).write(handle), /本人/)
  assert.equal(logs.length, 0)
  await desk.write(handle)
  await assert.rejects(desk.write(handle), /刷新/)
  const reply = { ...command(room, 'resolved', report.id), note: '已核对模拟反馈，联调完成。' }
  await desk.write(reply)
  assert.deepEqual(logs.map(log => [log.action, log.operator]), [['handling', agent.name], ['resolved', agent.name]])
  assert.equal(accounts.snapshot(room, talent).me.reports[0].note, reply.note)
  assert.deepEqual(accounts.snapshot(room, company).me.reports, [])
  assert.equal(room.needs[0].status, 'open')
})

test('B2 单条授权要求备份版本和指定记录，不允许固定档案、多个编号或简称', () => {
  const config = { AIMATCH_TARGET: 'n33_1800000000000', AIMATCH_BACKUP_REVISION: '33' }
  assert.deepEqual(writeScope(config), { target: config.AIMATCH_TARGET, revision: 33 })
  for (const id of ['co1', 'p1', 'n33', 'pilot_v1', 'n33_1800000000000,co1', '*', '']) {
    assert.throws(() => writeScope({ ...config, AIMATCH_TARGET: id }), /记录 ID/)
  }
  for (const revision of ['0', '1.3', '', '-1', '9007199254740992']) {
    assert.throws(() => writeScope({ ...config, AIMATCH_BACKUP_REVISION: revision }), /版本/)
  }
})

test('B2 对非目标、原有需求、本人、意外变更和日志失败均停止，只有提交成功后才推进版本', async () => {
  const { room, company, talent, needId } = fixture()
  room.deskVersion = 2
  const scope = writeScope({ AIMATCH_TARGET: needId, AIMATCH_BACKUP_REVISION: String(room.revision) })
  const original = structuredClone(room.convs)
  const get = async () => ({ data: { room: structuredClone(room) } })
  let fail = true
  const database = { collection: () => ({ doc: () => ({ get }) }), runTransaction: async apply => {
    let patch
    const value = await apply({ collection: () => ({ doc: () => ({ get, update: async change => { patch = change; return { updated: 1 } },
      create: async () => ({ inserted: fail ? 0 : 1 }) }) }) })
    for (const [key, field] of Object.entries(patch)) room[key.slice(5)] = field
    return value
  } }
  const desk = cloudSource(database, agent, scope)
  const send = () => desk.write(command(room, 'hide', needId))
  await assert.rejects(send(), /标题/)
  room.needs[0].title = '【B2测试】网页版样例'
  await assert.rejects(cloudSource(database, { ...agent, id: company.id }, scope).read(), /本人/)
  await assert.rejects(cloudSource(database, { ...agent, id: 'missing' }, scope).read(), /不存在/)
  await assert.rejects(desk.write(command(room, 'restrict', talent.id)), /授权/)
  await assert.rejects(desk.inspect('vr_fixture'), /授权/)
  await assert.rejects(send(), /日志未保存/)
  assert.equal(scope.revision, room.revision)
  fail = false
  assert.equal((await send()).needs[0].status, 'moderated')
  assert.equal(scope.revision, room.revision)
  assert.equal((await desk.write(command(room, 'restore', needId))).needs[0].status, 'open')
  assert.deepEqual(room.convs, original)
  room.revision++
  await assert.rejects(desk.read(), /备份版本/)
  await assert.rejects(send(), /备份版本/)
  assert.equal(room.opsLog.length, 2)
})

test('B2 指定举报、账号和认证仍要求测试标记，本人相关举报和重复凭证不会放行', async () => {
  const { room, company, talent, needId } = fixture()
  room.deskVersion = 2
  accounts.apply(room, talent, 'report', { kind: 'need', target: needId, category: '其他问题', detail: '演练处理流程' })
  const report = room.reports[0]
  const review = room.verifications[0]
  review.id = 'vr_22_1800000000000'
  const database = { collection: () => ({ doc: () => ({ get: async () => ({ data: { room } }) }) }) }
  const read = (id, actor = agent) => cloudSource(database, actor, writeScope({ AIMATCH_TARGET: id, AIMATCH_BACKUP_REVISION: String(room.revision) })).read()
  for (const id of [report.id, company.id, review.id]) await assert.rejects(read(id), /仅允许/)
  report.detail = '【B2测试】演练处理流程'
  room.companies.find(row => row.id === company.id).name = review.subject = '【B2测试】虚构企业'
  for (const id of [report.id, company.id, review.id]) assert.equal((await read(id)).deskReady, true)
  await assert.rejects(read(report.id, { ...agent, id: talent.id }), /本人/)
  review.proofRef = 'vrp_' + 'a'.repeat(24)
  room.verifications.push({ ...review, id: 'another' })
  await assert.rejects(read(review.id), /凭证关联/)
})

test('B1 只查询测试主文档的看板字段，刷新重读，不取聊天正文、联系人、附件或凭证', async () => {
  const { cliReader } = require('./read-only.js')
  const room = examples()
  const env = 'aizhitan-test-fixture'
  let calls = 0
  const run = async args => {
    calls++
    assert.deepEqual(args.slice(0, 6), ['db', 'nosql', 'execute', '--env-id', env, '--command'])
    assert.deepEqual(args.slice(7), ['--json'])
    const commands = JSON.parse(args[6])
    assert.equal(commands.length, 1)
    assert.equal(commands[0].TableName, 'aimatch_rooms')
    assert.equal(commands[0].CommandType, 'QUERY')
    const query = JSON.parse(commands[0].Command)
    assert.equal(query.find, 'aimatch_rooms')
    assert.deepEqual(query.filter, { _id: 'pilot_v1' })
    assert.equal(query.limit, 1)
    assert.deepEqual(Object.keys(query.projection).filter(field => field.startsWith('room.convs')).sort(), [
      'room.convs.messages.kind', 'room.convs.messages.payload.phase', 'room.convs.need_id', 'room.convs.provider_id'
    ])
    for (const field of ['room', 'room.providers', 'room.companies', 'room.privateContacts', 'room.verifications.proofRef', 'room.needs.desc_private']) {
      assert.equal(query.projection[field], undefined)
    }
    return JSON.stringify({ data: { results: [[{ room: { ...room, revision: { $numberLong: String(room.revision) } } }]] } })
  }
  const source = cliReader(env, run)
  const view = await source.read()
  assert.equal(source.mode, 'test')
  assert.equal(source.actor.writable, false)
  assert.deepEqual(view.totals, project(room).totals)
  assert.doesNotMatch(JSON.stringify(view), /vrp_|privateContacts|"messages"|"accounts"/)
  await assert.rejects(source.inspect('vr_0'), /不可|只读/)
  await assert.rejects(source.write(command(view, 'hide', 'demo0')), /只读/)
  assert.equal(calls, 1)
  room.revision++
  assert.equal((await source.read()).revision, room.revision)
  assert.equal(calls, 2)
})

test('B1 PostgreSQL 文档模式复用原有字段限制，解析腾讯云行格式，刷新时直接重查', async () => {
  const { cliReader } = require('./read-only.js')
  const env = 'aizhitan-test-fixture'
  const room = examples()
  const calls = []
  let find
  const run = async args => {
    calls.push(args[1])
    if (args[1] === 'nosql') {
      find = JSON.parse(JSON.parse(args[6])[0].Command)
      throw Object.assign(new Error(), { code: 3, stdout: JSON.stringify({ error: { code: 'CAPABILITY_UNAVAILABLE', message: 'PostgreSQL enabled' } }) })
    }
    assert.deepEqual(args.slice(0, 5), ['db', 'execute', '--env-id', env, '--sql'])
    assert.deepEqual(args.slice(6), ['--json'])
    assert.match(args[5], /^SELECT pgdoc_core\.bson_to_json_string\(cursorpage\)::text AS result FROM pgdoc\.find_cursor_first_page\(/)
    assert.ok(args[5].includes("collection_name = 'aimatch_rooms'"))
    assert.ok(args[5].includes(`pgdoc_core.bson_json_to_bson('${JSON.stringify(find)}')`))
    assert.doesNotMatch(args[5], /;|\b(?:UPDATE|INSERT|DELETE|CREATE|ALTER|DROP)\b/i)
    const projected = { ...room, revision: { $numberInt: String(room.revision) }, deskVersion: { $numberDouble: '2.0' } }
    const cursor = { firstBatch: [{ room: projected }], ns: env + '.aimatch_rooms' }
    return JSON.stringify({ data: { Columns: ['result'], Rows: [JSON.stringify([JSON.stringify({ cursor, ok: { $numberDouble: '1.0' } })])] } })
  }
  const source = cliReader(env, run)
  const view = await source.read()
  assert.equal(view.deskReady, true)
  assert.deepEqual(view.totals, project(room).totals)
  assert.doesNotMatch(JSON.stringify(view), /vrp_|privateContacts|"messages"|"accounts"/)
  room.revision++
  assert.equal((await source.read()).revision, room.revision)
  await assert.rejects(source.inspect('vr_0'), /只读/)
  await assert.rejects(source.write({}), /只读/)
  assert.deepEqual(calls, ['nosql', 'execute', 'execute'])
})

test('B1 PostgreSQL 查询异常不显示原始响应，权限错误不改用另一种命令', async () => {
  const { cliReader } = require('./read-only.js')
  const env = 'aizhitan-test-fixture'
  for (const code of ['UnauthorizedOperation', 'CAPABILITY_UNAVAILABLE']) {
    for (const result of [null, { ok: 0 }, { ok: 1, cursor: { firstBatch: [] } }, { ok: 1, cursor: { ns: 'another.rooms', firstBatch: [{ room: examples() }] } }]) {
      const calls = []
      const source = cliReader(env, async args => {
        calls.push(args[1])
        if (args[1] === 'nosql') throw Object.assign(new Error(), { code: 3, stdout: JSON.stringify({ error: { code, message: 'PostgreSQL enabled' } }) })
        return JSON.stringify({ data: { Columns: ['result'], Rows: [JSON.stringify([result ? JSON.stringify(result) : 'private-response'])] } })
      })
      await assert.rejects(source.read(), error => /权限|数据|响应/.test(error.message) && !error.message.includes('private-response'))
      assert.deepEqual(calls, code === 'UnauthorizedOperation' ? ['nosql'] : ['nosql', 'execute'])
    }
  }
})

test('B1 拒绝非测试环境、缺少授权、空数据和意外响应，绝不返回演示数据', async () => {
  const { cliReader } = require('./read-only.js')
  for (const env of ['', 'prod-example', 'aizhitan-test-123 --other', undefined]) {
    assert.throws(() => cliReader(env), /测试环境/)
  }
  for (const response of ['不是 JSON', '{"data":{"results":[[]]}}', '{"data":{"results":[[{"room":{}}]]}}']) {
    await assert.rejects(cliReader('aizhitan-test-fixture', async () => response).read(), /数据|响应/)
  }
  const source = cliReader('aizhitan-test-fixture', async () => { throw new Error('private-debug-message') })
  await assert.rejects(source.read(), error => /授权/.test(error.message) && !error.message.includes('private-debug-message'))
})

test('B1 区分未登录、权限不足和超时，不把 CLI 输出或工作台链接传到页面', async () => {
  const { cliReader } = require('./read-only.js')
  for (const [failure, hint] of [
    [{ code: 2 }, /重新.*登录/],
    [{ code: 5, stdout: '{"error":{"code":"UnauthorizedOperation"}}' }, /查询权限/],
    [{ killed: true }, /超时/]
  ]) {
    const source = cliReader('aizhitan-test-fixture', async () => {
      throw Object.assign(new Error('debug-only'), { stderr: 'private-link' }, failure)
    })
    await assert.rejects(source.read(), error => hint.test(error.message) && !/debug-only|private-link/.test(error.message))
  }
})

test('B1 测试云只读服务在读取请求体前拒绝写入和凭证操作', async context => {
  const source = { mode: 'test', actor: { name: '只读测试', writable: false }, read: async () => project(examples()) }
  const { server, key } = createDesk(source)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  context.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const headers = { 'x-desk-key': key, origin, 'content-type': 'application/json' }
  const view = await (await fetch(origin + '/api/overview', { headers })).json()
  assert.equal(view.mode, 'test')
  assert.equal(view.writable, false)
  for (const route of ['/api/moderate', '/api/proof']) {
    const result = await fetch(origin + route, { method: 'POST', headers, body: '{}' })
    assert.equal(result.status, 403)
  }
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
