const trust = require('./trust.js')

const reportLabels = { handling: '核实中', resolved: '已处理', dismissed: '未采纳' }
const reviewLabels = { approved: '模拟通过', rejected: '退回补交', revoked: '已撤销' }

function detail (state, owner, log) {
  const { action, recordId } = log
  if (Object.hasOwn(reportLabels, action)) {
    const report = state.reports?.find(item => item.id === recordId && item.reporter === owner)
    if (!report || report.status !== action) return
    const privacy = report.kind === 'privacy'
    const label = privacy ? '隐私申请' : report.trialId ? '履约申诉' : '举报反馈'
    return { title: label + ' · ' + reportLabels[action], subject: report.title, reply: report.note || '',
      hint: privacy ? '处理回复不代表资料已删除。' : '', page: privacy ? 'privacy' : 'trust' }
  }
  if (Object.hasOwn(reviewLabels, action)) {
    const review = state.verifications?.find(item => item.id === recordId && item.owner === owner)
    if (!review?.betaSimulation || review.type !== 'company' || trust.statusOf(review) !== action) return
    return { title: '企业模拟审核 · ' + reviewLabels[action], subject: review.subject, reply: review.note || '',
      hint: '仅供内测，不代表真实企业资质。', page: 'trust' }
  }
  if (action === 'hide' || action === 'restore') {
    const need = state.needs.find(item => item.id === recordId && item.company_id === owner)
    if (!need || !!need.moderated !== (action === 'hide')) return
    const hint = need.moderated ? '已暂停展示，历史沟通保留。可联系邀请人复核。'
      : need.status === 'closed' ? '已主动撤销，暂不招募。' : trust.paused(state, need) ? '仍需通过模拟审核才能招募。' : '需求正在招募。'
    return { title: need.moderated ? '需求已下架' : '需求已解除下架', subject: need.title, hint, page: 'need', needId: need.id }
  }
  if (recordId === owner && ['restrict', 'release'].includes(action)) {
    const restricted = state.restrictedUsers?.includes(owner)
    if (!!restricted !== (action === 'restrict')) return
    return { title: restricted ? '当前身份已受限' : '当前身份已解除限制', page: 'trust',
      hint: restricted ? '暂不能发布、发信或切换身份。历史记录保留，请联系邀请人复核。' : '当前身份已恢复操作权限。' }
  }
}

function list (state, account) {
  const latest = new Set()
  const seen = new Set(account.noticeSeen || [])
  const entries = []
  for (const log of (state.opsLog || []).slice(0, 50)) {
    if (latest.has(log.recordId)) continue
    latest.add(log.recordId)
    const content = detail(state, account.id, log)
    if (content) entries.push({ ...content, id: log.id, time: log.createdAt, unread: !seen.has(log.id) })
  }
  return entries
}

function attach (state, account, me) {
  me.notices = list(state, account)
  me.noticeUnread = me.notices.filter(entry => entry.unread).length
  me.otherUnread = 0
  if (!account.otherId) return
  const other = Object.values(state.accounts).find(item => item.id === account.otherId)
  if (!other) return
  const owned = new Set(state.needs.filter(need => need.company_id === other.id).map(need => need.id))
  for (const thread of state.convs) {
    if (other.role === 'client' ? owned.has(thread.need_id) : thread.provider_id === other.id) {
      me.otherUnread += thread.unread[other.role] || 0
    }
  }
  me.otherUnread += list(state, other).filter(entry => entry.unread).length
}

function acknowledge (state, key, input) {
  const account = state.accounts[key]
  if (!account || input.owner !== account.id || !Array.isArray(input.ids) || !input.ids.length || input.ids.length > 50) {
    throw new Error('请重新查看平台通知')
  }
  const visible = list(state, account)
  const ids = new Set(input.ids)
  if (input.ids.some(id => !visible.some(entry => entry.id === id))) throw new Error('通知已更新，请刷新后查看')
  account.noticeSeen = visible.filter(entry => !entry.unread || ids.has(entry.id)).map(entry => entry.id)
  return { acknowledged: true }
}

module.exports = { attach, acknowledge }
