const { project, moderate, OperationError } = require('./operations.js')
const { fresh } = require('../小程序试点版/aimatch/utils/room.js')
const trust = require('../小程序试点版/aimatch/utils/trust.js')
const proof = require('../小程序试点版/cloudfunctions/aimatch/utils/proof.js')
const crypto = require('node:crypto')

function examples (now = Date.now()) {
  const room = fresh(false)
  const ago = hours => now - hours * 3600000
  room.accounts = {}
  const days = [12, 11, 10, 7, 6, 11, 8, 5, 5, 3, 2]
  for (const [index, profile] of [...room.companies, ...room.providers].entries()) {
    room.accounts['demo_' + index] = { id: profile.id, role: index < room.companies.length ? 'client' : 'provider',
      createdAt: ago(days[index] * 24), favorites: [] }
  }
  const tasks = [
    ['co1', '印刷车间新品介绍短片', '用企业授权的产品照片与脚本，制作一条 30 秒的视频，先看分镜和样片。'],
    ['co5', '零部件选型展示网页', '把公开目录整理为能按尺寸筛选的网页，先交付可操作首页。']
  ]
  for (const [index, [owner, title, desc]] of tasks.entries()) {
    const company = room.companies.find(item => item.id === owner)
    room.needs.unshift({ id: 'demo' + index, code: 'AI-S0' + (index + 1), title, desc, company: company.name,
      company_id: owner, publisher: company.publisher, category: 'small', status: 'open', budget: '面议', created_at: ago(24 * index) })
  }
  room.needs.find(item => item.id === 'n3').status = 'closed'
  const trial = room.convs[0].messages.find(item => item.kind === 'trial')
  Object.assign(trial.payload, { phase: 'accepted', status: 'confirmed' })
  room.verifications = [
    ['co2', 'company', '深圳精一电子', '已提供企业公开登记查询途径，请复核主体名称及代表权限。'],
    ['p3', 'student', '李静 · 示例大学', '申请核实在校身份，已说明学校公开核验渠道及院系。'],
    ['p6', 'skill', '星禾视觉实验室 · 机器视觉', '申请人负责缺陷检测模型训练与部署，请核对演示作品及本人分工。'],
    ['co5', 'company', '苏州恒驰精密', '已复核公开登记信息及代表权限。']
  ].map(([owner, type, subject, evidence], index) => ({ id: 'vr_' + index, owner, type, subject,
    skill: type === 'skill' ? '机器视觉' : '', createdAt: ago([0.4, 2, 5, 24][index]),
    proofVersion: 2, ...(index === 3 ? { status: 'approved', note: evidence, reviewer: 'demo-desk', checked: true }
      : { status: 'pending', evidence, proofRef: 'vrp_' + crypto.randomBytes(12).toString('hex') }) }))
  room.reports = [
    { id: 'rp_a', subject: 'co1', reporter: 'p3', kind: 'need', target: 'demo0', needId: 'demo0', title: tasks[0][1],
      category: '虚假信息', detail: '对方描述的交付范围与实际要求不同，希望平台核实。', status: 'pending', createdAt: ago(1) },
    { id: 'rp_b', subject: 'p5', reporter: 'co1', kind: 'chat', target: 'c3', needId: 'n4',
      title: room.needs.find(item => item.id === 'n4').title, category: '骚扰或广告', detail: '多次收到与该需求无关的课程推销。',
      status: 'handling', note: '已收到反馈，正在核实。', createdAt: ago(4) }
  ]
  return room
}

function demoSource (initial = examples()) {
  let room = initial
  const actor = { id: 'demo-desk', name: '演示管理员', writable: true }
  const inspect = id => {
    const row = proof.pending(room, id, actor.id)
    return { application: id, demo: true, type: row.type, receipt: row.proofRef, binding: trust.binding(row.owner),
      labels: trust.proofLabels[row.type], creditCode: row.type === 'company' ? '演示占位 · 非真实信用代码' : '' }
  }
  return { mode: 'demo', actor,
    async read () { return project(room) },
    async inspect (id) { return inspect(id) },
    async write (input) {
      const next = structuredClone(room)
      moderate(next, input, actor, Date.now(), input?.action === 'approved' && input.revision === room.revision ? inspect(input.id) : null)
      room = next
      return project(room)
    } }
}

function pilotRoom (data) {
  const room = (Array.isArray(data) ? data[0] : data)?.room
  if (!room || !Number.isSafeInteger(room.revision) || !['companies', 'providers', 'needs', 'convs'].every(key => Array.isArray(room[key]))) {
    throw new OperationError('未找到有效的试点数据，未新建或覆盖数据库')
  }
  return room
}

function cloudSource (database, actor) {
  const doc = connection => connection.collection('aimatch_rooms').doc('pilot_v1')
  async function get (ref) {
    return pilotRoom((await ref.get()).data)
  }
  async function inspect (connection, room, id) {
    if (!actor.writable || room.deskVersion !== 2) throw new OperationError('当前工作台不可查看凭证')
    try {
      const row = proof.pending(room, id, actor.id)
      const { data } = await connection.collection('aimatch_rooms').doc(row.proofRef).get()
      const file = Array.isArray(data) ? data[0] : data
      return { ...proof.inspect(row, file, actor.id), application: id, labels: trust.proofLabels[row.type] }
    } catch { throw new OperationError('凭证不可用或无查看权限，请刷新后重试') }
  }
  return { mode: 'test', actor,
    async read () { return project(await get(doc(database))) },
    async inspect (id) { return inspect(database, await get(doc(database)), id) },
    async write (input) {
      if (!actor.writable) throw new OperationError('当前工作台只读')
      return database.runTransaction(async transaction => {
        const ref = doc(transaction)
        const room = await get(ref)
        if (room.deskVersion !== 2) throw new OperationError('请先部署配套云函数，并在小程序完成一次写入后再操作')
        if (input?.revision !== room.revision) throw new OperationError('数据已更新，请刷新后重新确认')
        const row = (room.verifications || []).find(item => item.id === input?.id)
        const proofRef = row?.proofRef
        const inspected = input?.action === 'approved' ? await inspect(transaction, room, input.id) : null
        const { field, log } = moderate(room, input, actor, Date.now(), inspected)
        const result = await ref.update({ ['room.' + field]: room[field], 'room.revision': room.revision, 'room.opsLog': room.opsLog })
        if (result.updated !== 1) throw new OperationError('本次更新未完成，请刷新重试')
        if (field === 'verifications' && trust.proofPattern.test(proofRef || '') && !row.proofRef) {
          const removed = await transaction.collection('aimatch_rooms').doc(proofRef).remove()
          if (removed.code || removed.deleted !== 1) throw new OperationError('凭证清理失败，操作已取消')
        }
        const saved = await transaction.collection('aimatch_rooms').doc('ops_v1_' + room.revision).create(log)
        if (saved.inserted !== 1) throw new OperationError('日志未保存，操作已取消')
        return project(room)
      })
    } }
}

function connect (env) {
  if (env.AIMATCH_MODE === 'demo' || !env.AIMATCH_MODE) return demoSource()
  const { env: testEnvironment } = require('../AI直谈-双机联调版/aimatch/config/cloud.js')
  if (!['test-read', 'test-write'].includes(env.AIMATCH_MODE) || !testEnvironment || !testEnvironment.startsWith('aizhitan-test-') ||
    env.AIMATCH_ENV !== testEnvironment) throw new OperationError('仅允许明确指定双机联调测试环境')
  const name = env.AIMATCH_OPERATOR?.trim()
  if (!name || !/^[\u4e00-\u9fa5a-zA-Z0-9_-]{2,16}$/.test(name)) throw new OperationError('请配置 2–16 字的操作员代号')
  const writable = env.AIMATCH_MODE === 'test-write'
  if (writable && !/^(?:co_|p_)[a-f0-9]{24}$|^(?:co1|p1|desk-only)$/.test(env.AIMATCH_OPERATOR_PROFILE || '')) {
    throw new OperationError('写入模式需指定操作员对应的档案编号或专职后台身份')
  }
  const { TENCENTCLOUD_SECRETID: secretId, TENCENTCLOUD_SECRETKEY: secretKey, TENCENTCLOUD_SESSIONTOKEN: sessionToken } = env
  if (!secretId || !secretKey || !sessionToken) throw new OperationError('未配置测试环境的临时授权，无法连接')
  let sdk
  try { sdk = require('@cloudbase/node-sdk') } catch { throw new OperationError('请先安装后台的 CloudBase 依赖') }
  const app = sdk.init({ env: testEnvironment, secretId, secretKey, sessionToken, throwOnCode: true })
  return cloudSource(app.database(), { name, writable, id: env.AIMATCH_OPERATOR_PROFILE || 'viewer' })
}

module.exports = { demoSource, cloudSource, examples, connect, pilotRoom }
