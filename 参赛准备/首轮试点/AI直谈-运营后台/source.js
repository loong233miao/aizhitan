const { project, moderate, OperationError } = require('./operations.js')
const { fresh } = require('../小程序试点版/aimatch/utils/room.js')
const trust = require('../小程序试点版/aimatch/utils/trust.js')
const proof = require('../小程序试点版/cloudfunctions/aimatch/utils/proof.js')
const crypto = require('node:crypto')
const { reviewerName, hasTemporaryConfig } = require('./reviewer.js')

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

function writeScope (env) {
  const target = env.AIMATCH_TARGET || ''
  const revision = Number(env.AIMATCH_BACKUP_REVISION)
  if (!/^(?:(?:vr_|rp_|n)\d+_\d{13}|(?:co_|p_)[a-f0-9]{24})$/.test(target)) {
    throw new OperationError('请指定一条新建的测试记录 ID，不可选择固定联调账号')
  }
  if (!/^[1-9]\d*$/.test(env.AIMATCH_BACKUP_REVISION || '') || !Number.isSafeInteger(revision)) {
    throw new OperationError('请先备份并确认对应的试点版本号')
  }
  return { target, revision }
}

function checkScope (room, actor, scope, id, beta = false) {
  if (!scope) return
  if (id !== scope.target) throw new OperationError('不是本次授权的测试记录')
  if (room.revision !== scope.revision) throw new OperationError('数据已更新，请停止写入并重新核对备份版本')
  const profiles = [...room.companies, ...room.providers]
  if (actor.id !== 'desk-only' && (!profiles.some(profile => profile.id === actor.id) || (room.restrictedUsers || []).includes(actor.id))) {
    throw new OperationError('操作员档案不存在或已受限')
  }
  const groups = [room.needs, room.verifications || [], room.reports || [], profiles]
  const matches = groups.map(rows => rows.filter(item => item.id === id))
  if (matches.flat().length !== 1) throw new OperationError('测试记录不存在或编号重复')
  const [[need], [review], [report], [user]] = matches
  if (beta) {
    const accounts = Object.values(room.accounts)
    const owners = report ? [report.subject, report.reporter] : [need?.company_id || review?.owner || user?.id]
    if (!owners.every(owner => profiles.some(profile => profile.id === owner) && accounts.filter(account => account.id === owner).length === 1)) {
      throw new OperationError('仅允许处理多人内测已注册身份的记录')
    }
    if (review && (review.betaSimulation !== true || review.type !== 'company')) throw new OperationError('仅允许处理明确标记的内测企业模拟申请')
  }
  if (!beta && need && !need.title?.startsWith('【B2测试】')) throw new OperationError('仅允许处理标题以【B2测试】开头的需求')
  if (!beta && report && !report.detail?.startsWith('【B2测试】')) throw new OperationError('仅允许处理说明以【B2测试】开头的举报')
  if (!beta && user && !user.name?.startsWith('【B2测试】')) throw new OperationError('仅允许处理名称以【B2测试】开头的独立账号')
  if (!beta && review && (!review.subject?.startsWith('【B2测试】') || !profiles.some(profile => profile.id === review.owner &&
    /^(?:co_|p_)[a-f0-9]{24}$/.test(profile.id) && profile.name?.startsWith('【B2测试】')))) {
    throw new OperationError('仅允许处理独立测试档案的认证申请')
  }
  if (review?.proofRef && room.verifications.some(row => row !== review && row.proofRef === review.proofRef)) {
    throw new OperationError('凭证关联异常，请先核对申请')
  }
  if ([need?.company_id, review?.owner, report?.subject, report?.reporter, user?.id].includes(actor.id)) {
    throw new OperationError('不能处理本人相关记录，请由独立操作员核对')
  }
}

function cloudSource (database, actor, scope, checkReviewer, beta = false) {
  if (beta && (!scope?.target || !actor.writable || actor.id !== 'desk-only' || typeof checkReviewer !== 'function')) {
    throw new OperationError('多人内测写入需要独立审核员和单条授权')
  }
  function verifyOperator () {
    if (checkReviewer && checkReviewer() !== actor.name) throw new OperationError('独立审核员身份已变更，请关闭工作台。')
  }
  const prefix = beta ? 'beta_' : ''
  const doc = connection => connection.collection('aimatch_rooms').doc(beta ? 'beta_v1' : 'pilot_v1')
  async function get (ref) {
    const { data } = await ref.get()
    const record = Array.isArray(data) ? data[0] : data
    if (beta && ((Array.isArray(data) && data.length !== 1) || record?.schema !== 'aizhitan-beta-v1' ||
      !record.room?.accounts || record.room.deskVersion !== 2 || !Array.isArray(record.room.cases))) {
      throw new OperationError('多人内测记录不存在或版本不匹配，未写入数据')
    }
    return pilotRoom(record)
  }
  async function inspect (connection, room, id) {
    if (!actor.writable || room.deskVersion !== 2) throw new OperationError('当前工作台不可查看凭证')
    try {
      const row = proof.pending(room, id, actor.id)
      const { data } = await connection.collection('aimatch_rooms').doc(prefix + row.proofRef).get()
      const file = Array.isArray(data) ? data[0] : data
      if (beta && (file?.creditCode !== '91000000A000000005' || row.type !== 'company')) throw new OperationError('请核对模拟材料')
      const inspected = proof.inspect(row, file, actor.id)
      if (beta) delete inspected.creditCode
      return { ...inspected, application: id, labels: beta ? ['企业资料模拟图', '发布授权模拟图'] : trust.proofLabels[row.type] }
    } catch { throw new OperationError('凭证不可用或无查看权限，请刷新后重试') }
  }
  return { mode: 'test', beta, actor, target: scope?.target,
    async read () {
      verifyOperator()
      const room = await get(doc(database))
      if (scope && room.deskVersion === 2) checkScope(room, actor, scope, scope.target, beta)
      return project(room, Date.now(), beta)
    },
    async inspect (id) {
      verifyOperator()
      const room = await get(doc(database))
      checkScope(room, actor, scope, id, beta)
      return inspect(database, room, id)
    },
    async write (input) {
      if (!actor.writable) throw new OperationError('当前工作台只读')
      verifyOperator()
      const committed = await database.runTransaction(async transaction => {
        const ref = doc(transaction)
        const room = await get(ref)
        if (room.deskVersion !== 2) throw new OperationError('请先部署配套云函数，并在小程序完成一次写入后再操作')
        if (input?.revision !== room.revision) throw new OperationError('数据已更新，请刷新后重新确认')
        checkScope(room, actor, scope, input.id, beta)
        const row = (room.verifications || []).find(item => item.id === input?.id)
        if (beta && input.action === 'approved') {
          const owner = room.companies.find(company => company.id === row?.owner)
          if (input.betaSimulation !== true || row?.type !== 'company' || !owner?.name?.trim() || owner.name !== row.subject ||
            !owner.city?.trim() || !owner.intro?.trim() || room.restrictedUsers?.includes(owner.id)) {
            throw new OperationError('仅可对资料完整且未受限的企业进行内测模拟核验')
          }
        }
        const proofRef = row?.proofRef
        const inspected = input?.action === 'approved' ? await inspect(transaction, room, input.id) : null
        const { field, log } = moderate(room, input, actor, Date.now(), inspected, beta)
        const result = await ref.update({ ['room.' + field]: room[field], 'room.revision': room.revision, 'room.opsLog': room.opsLog })
        if (result.updated !== 1) throw new OperationError('本次更新未完成，请刷新重试')
        if (field === 'verifications' && trust.proofPattern.test(proofRef || '') && !row.proofRef) {
          const removed = await transaction.collection('aimatch_rooms').doc(prefix + proofRef).remove()
          if (removed.code || removed.deleted !== 1) throw new OperationError('凭证清理失败，操作已取消')
        }
        const saved = await transaction.collection('aimatch_rooms').doc(prefix + 'ops_v1_' + room.revision).create({ ...log })
        if (saved.inserted !== 1) throw new OperationError('日志未保存，操作已取消')
        return project(room, Date.now(), beta)
      })
      if (scope) scope.revision = committed.revision
      return committed
    } }
}

function connect (env) {
  if (env.AIMATCH_MODE === 'demo' || !env.AIMATCH_MODE) return demoSource()
  const { env: testEnvironment } = require('../AI直谈-双机联调版/aimatch/config/cloud.js')
  const beta = env.AIMATCH_MODE === 'beta-write'
  if (!['test-read', 'test-write', 'beta-write'].includes(env.AIMATCH_MODE) || !/^aizhitan-test-[a-z0-9]+$/.test(testEnvironment || '') ||
    env.AIMATCH_ENV !== testEnvironment) throw new OperationError('仅允许明确指定双机联调测试环境')
  if (beta && (env.AIMATCH_BETA_ROOM !== 'beta_v1' || require('../AI直谈-多人内测版/aimatch/config/cloud.js').env !== testEnvironment)) {
    throw new OperationError('请核对多人内测环境与 beta_v1 授权，不允许复用双机版配置')
  }
  const writable = beta || env.AIMATCH_MODE === 'test-write'
  if (writable && env.AIMATCH_OPERATOR_PROFILE !== 'desk-only') {
    throw new OperationError('B2 仅允许独立电脑审核员，不使用小程序档案。')
  }
  const name = writable ? reviewerName() : env.AIMATCH_OPERATOR?.trim()
  if (!name || !/^[\u4e00-\u9fa5a-zA-Z0-9_-]{2,16}$/.test(name)) throw new OperationError('请配置 2–16 字的操作员代号')
  const scope = writable ? writeScope(env) : null
  const { TENCENTCLOUD_SECRETID: secretId, TENCENTCLOUD_SECRETKEY: secretKey, TENCENTCLOUD_SESSIONTOKEN: sessionToken } = env
  if (!hasTemporaryConfig(env)) throw new OperationError('未配置测试环境的临时授权，无法连接')
  let sdk
  try { sdk = require('@cloudbase/node-sdk') } catch { throw new OperationError('请先安装后台的 CloudBase 依赖') }
  const app = sdk.init({ env: testEnvironment, secretId, secretKey, sessionToken, throwOnCode: true })
  return cloudSource(app.database(), { name, writable, id: writable ? 'desk-only' : 'viewer' }, scope, writable ? reviewerName : null, beta)
}

module.exports = { demoSource, cloudSource, examples, connect, pilotRoom, writeScope }
