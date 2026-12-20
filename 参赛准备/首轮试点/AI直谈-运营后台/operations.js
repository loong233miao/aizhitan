const trust = require('../小程序试点版/aimatch/utils/trust.js')
const constants = require('../小程序试点版/aimatch/config/constants.js')

class OperationError extends Error {}

function requireState (valid, message) {
  if (!valid) throw new OperationError(message)
}

function mask (value) {
  return String(value || '').replace(/[\w.+-]+@[\w.-]+|(?:微信号?|vx|wx|qq)\s*[:：]?\s*[\w-]{5,}|(?:\+?86[ -]?)?1[3-9]\d[ -]?\d{4}[ -]?\d{4}|\d{10,}X?|\b\d{1,3}\.\d{4,}\s*[,， ]\s*\d{1,3}\.\d{4,}|\bo_[\w-]{20,}/gi, '［已隐藏］')
}

function day (timestamp) {
  return new Date(timestamp + 8 * 3600000).toISOString().slice(0, 10)
}

function project (room, now = Date.now(), beta = false) {
  const registrations = new Map(Object.values(room.accounts || {}).map(account => [account.id, account]))
  const checks = (room.verifications || []).map(item => beta && (item.betaSimulation !== true || item.type !== 'company')
    ? { ...item, proofVersion: 0, checked: false } : item)
  const visibleRoom = { ...room, verifications: checks }
  const restricted = new Set(room.restrictedUsers || [])
  const users = [...room.companies, ...room.providers].map(profile => {
    const account = registrations.get(profile.id)
    const company = room.companies.includes(profile)
    return { id: profile.id, name: mask(profile.name), role: company ? 'client' : 'provider',
      source: account ? 'registered' : 'legacy', createdAt: account?.createdAt || 0,
      status: restricted.has(profile.id) ? 'restricted' : 'normal',
      badges: checks.filter(item => item.owner === profile.id && trust.approved(item) && (!company || item.subject === profile.name))
        .map(item => (beta ? '内测 · ' : '') + mask(item.skill || trust.labels[item.type])) }
  })
  const profiles = new Map(users.map(user => [user.id, user]))
  const name = id => profiles.get(id)?.name || '档案不可用'
  const needs = room.needs.map(need => ({ id: need.id, title: mask(need.title), company: name(need.company_id), owner: need.company_id,
    source: registrations.has(need.company_id) ? 'registered' : profiles.get(need.company_id)?.source,
    code: mask(need.code), category: constants.categoryOf(need), description: mask(need.desc), budget: mask(need.budget),
    status: need.moderated ? 'moderated' : trust.paused(visibleRoom, need) ? 'paused' : need.status,
    original: trust.paused(visibleRoom, need) ? 'paused' : need.status, createdAt: need.created_at || 0 }))
  const reports = (room.reports || []).map(item => ({ id: item.id, subject: item.subject, name: name(item.subject),
    kind: item.kind, category: mask(item.category), detail: mask(item.detail), title: mask(item.title), needId: item.needId,
    channel: item.kind === 'privacy' ? 'privacy' : item.kind === 'chat' && item.category?.startsWith('履约申诉 · ') ? 'dispute' : 'complaint',
    ...(item.kind === 'chat' && item.category?.startsWith('履约申诉 · ') ? { evidence: mask(item.evidence) } : {}),
    createdAt: item.createdAt, status: item.status, note: mask(item.note) }))
  const reviews = checks.map(item => ({ id: item.id, owner: item.owner, type: item.type, category: trust.labels[item.type],
    name: mask(item.subject), evidence: mask(item.evidence), status: trust.statusOf(item), createdAt: item.createdAt, note: mask(item.note) }))
  const audit = (room.opsLog || []).map(item => ({ id: item.id, action: item.action, target: mask(item.target), recordId: item.recordId,
    operator: mask(item.operator), note: mask(item.note), createdAt: item.createdAt, before: item.before, after: item.after }))
  const accounts = [...registrations.values()]
  const participants = new Map()
  for (const [key, account] of Object.entries(room.accounts || {})) {
    const owner = beta ? key.replace(/_other$/, '') : account.id
    if (!participants.has(owner) || account.createdAt < participants.get(owner).createdAt) participants.set(owner, account)
  }
  const members = [...participants.values()]
  const recorded = needs.filter(need => need.source === 'registered')
  const needSources = new Map(needs.map(need => [need.id, need.source]))
  const pilot = { profiles: users.filter(user => user.source === 'legacy').length,
    needs: needs.filter(need => need.source === 'legacy').length, chats: 0 }
  const threads = []
  for (const thread of room.convs) {
    const owner = needSources.get(thread.need_id)
    const provider = profiles.get(thread.provider_id)
    if (!owner || provider?.role !== 'provider' || !thread.messages.length) continue
    if (owner === 'legacy' || provider.source === 'legacy') pilot.chats++
    else threads.push(thread)
  }
  const active = row => ['pending', 'handling'].includes(row.status)
  const totals = { users: members.length, profiles: accounts.length, companies: accounts.filter(account => account.role === 'client').length,
    providers: accounts.filter(account => account.role === 'provider').length, needs: recorded.length,
    open: recorded.filter(need => need.status === 'open').length, small: recorded.filter(need => need.category === 'small').length,
    chats: threads.length, projects: new Set(threads.map(thread => thread.need_id)).size,
    accepted: threads.reduce((sum, thread) => sum + thread.messages.filter(message => message.kind === 'trial' &&
      ['accepted', 'rated'].includes(message.payload?.phase)).length, 0),
    reviews: reviews.filter(item => item.status === 'pending').length,
    reports: reports.filter(active).length,
    privacy: reports.filter(item => active(item) && item.channel === 'privacy').length,
    disputes: reports.filter(item => active(item) && item.channel === 'dispute').length,
    restricted: users.filter(item => item.status === 'restricted').length,
    moderated: needs.filter(item => item.status === 'moderated').length }
  if (beta) {
    for (const row of [...reviews, ...reports]) {
      if (!Number.isSafeInteger(row.createdAt) || row.createdAt <= 0 || row.createdAt > now || !active(row)) continue
      row.waitHours = Math.floor((now - row.createdAt) / 3600000)
    }
    totals.agedReviews = reviews.filter(row => row.waitHours >= 24).length
    totals.agedReports = reports.filter(row => row.waitHours >= 24).length
  }
  const trend = Array.from({ length: 14 }, (_, index) => {
    const date = day(now - (13 - index) * 86400000)
    const count = rows => rows.filter(item => Number.isFinite(item.createdAt) && day(item.createdAt) === date).length
    return { date, users: count(members), needs: count(recorded) }
  })
  const recent = (first, second) => second.createdAt - first.createdAt
  return { revision: room.revision, deskReady: room.deskVersion === 2, beta, updated: now, totals, pilot, trend, users: users.sort(recent), needs: needs.sort(recent),
    reviews: reviews.sort(recent), reports: reports.sort(recent), audit }
}

function moderate (room, input, actor, now = Date.now(), inspected = null, beta = false) {
  requireState(actor?.writable && actor.id && actor.name, '当前工作台只读')
  requireState(input?.revision === room.revision && Number.isSafeInteger(room.revision), '数据已更新，请刷新后重新确认')
  const { action, id, confirmed } = input
  requireState(confirmed === true && typeof id === 'string' && id.length > 0, '请确认处理对象')
  const note = typeof input.note === 'string' ? input.note.trim() : ''
  requireState(note.length >= 4 && note.length <= 100 && mask(note) === note, '请填写 4–100 字的理由，不要包含私人信息')
  const view = project(room, now, beta)
  const find = rows => {
    const row = rows.find(item => item.id === id)
    requireState(row, '记录已失效，请刷新列表')
    return row
  }
  let field, target, before, after
  if (['approved', 'rejected', 'revoked'].includes(action)) {
    const row = find(view.reviews)
    requireState(row.owner !== actor.id, '不能审核本人的申请')
    field = 'verifications'
    target = row.name + ' · ' + row.category
    before = row.status
    after = action
    try {
      const proofVerified = !!inspected && inspected.receipt === input.receipt && inspected.application === id
      trust.change({ verifications: room.verifications, me: { reviewer: true } }, actor, '', 'reviewVerification',
        { id, status: action, note, proofVerified, sourceChecked: input.sourceChecked, ownerChecked: input.ownerChecked }, '', now)
    } catch (error) { throw new OperationError(error.message) }
  } else if (['handling', 'resolved', 'dismissed'].includes(action)) {
    const row = find(room.reports || [])
    requireState(row.subject !== actor.id && row.reporter !== actor.id, '请交由其他管理员处理本人相关举报')
    requireState(row.status === 'pending' || (row.status === 'handling' && action !== 'handling'), '举报状态已变化')
    field = 'reports'
    target = mask(row.title) + ' · ' + mask(row.category)
    before = row.status
    after = action
    Object.assign(row, { status: action, note, handledAt: now })
  } else if (['restrict', 'release'].includes(action)) {
    const row = find(view.users)
    requireState(row.id !== actor.id, '不可管理自己的账号')
    field = 'restrictedUsers'
    target = row.name
    before = row.status
    after = action === 'restrict' ? 'restricted' : 'normal'
    requireState(before !== after, '账号状态已变化')
    room.restrictedUsers = action === 'restrict' ? [...(room.restrictedUsers || []), id] : room.restrictedUsers.filter(item => item !== id)
  } else if (['hide', 'restore'].includes(action)) {
    const row = find(view.needs)
    requireState(row.owner !== actor.id, '不可管理自己发布的需求')
    requireState(action === 'hide' ? ['open', 'paused'].includes(row.status) : row.status === 'moderated', '需求状态已变化')
    field = 'needs'
    target = row.title
    before = row.status
    after = action === 'hide' ? 'moderated' : row.original
    find(room.needs).moderated = action === 'hide'
  } else throw new OperationError('不支持此操作')
  room.revision++
  const log = { id: 'ops_' + room.revision, recordId: id, action, target, before, after, note, operator: actor.name, createdAt: now }
  room.opsLog = [log, ...(room.opsLog || [])].slice(0, 50)
  requireState(Buffer.byteLength(JSON.stringify(room)) <= 300000, '试点数据容量不足，操作未保存，请先归档')
  return { field, log }
}

module.exports = { project, moderate, OperationError }
