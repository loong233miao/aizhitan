const crypto = require('crypto')
const room = require('./room.js')
const { PRIVACY_VERSION } = require('../config/constants.js')

function accountKey (openid) {
  return crypto.createHash('sha256').update(openid).digest('hex')
}

function resolve (state, key, legacyRole) {
  if (!legacyRole) return state.accounts && state.accounts[key]
  const client = legacyRole === 'client'
  return { role: legacyRole, id: client ? state.me.company_id : state.me.provider_id, legacy: true,
    favorites: state.favorites[legacyRole] }
}

function register (state, key, input) {
  const { role } = input
  if (!['client', 'provider'].includes(role)) throw new Error('请选择企业方或求职者')
  const client = role === 'client'
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  const direction = typeof input.direction === 'string' ? input.direction.trim() : ''
  if (!name || name.length > (client ? 24 : 16)) throw new Error(client ? '请填写企业名称' : '请填写展示名称')
  if (!client && (!direction || direction.length > 30)) throw new Error('请填写期望方向')
  if (input.accepted !== true) throw new Error('请先阅读并同意资料展示说明')
  if (input.policy !== undefined && input.policy !== PRIVACY_VERSION) throw new Error('协议已更新，请重新阅读并确认')
  const id = (client ? 'co_' : 'p_') + crypto.randomBytes(12).toString('hex')
  const initial = Array.from(name)[0]
  const base = { id, name, initial, city: '', active: '已加入', location: null, locationVisible: false, shared: true }
  if (client) {
    state.companies.push({ ...base, size: '', industry: '', intro: '', verified: false, onsiteMeeting: false,
      reply: '', publisher: { name, initial, title: '企业方', color: 'green' } })
  } else {
    state.providers.push({ ...base, role: direction, org: '个人', years: '', exp: '', color: 'blue',
      price: '面议', visible: false, travelKm: 0, cases: [], tags: [], techs: [], scenes: [], provisions: [] })
  }
  if (!state.accounts) state.accounts = {}
  const createdAt = Date.now()
  state.accounts[key] = { id, role, favorites: [], createdAt }
  if (input.policy === PRIVACY_VERSION) state.accounts[key].consent = { version: PRIVACY_VERSION, at: createdAt }
  return state.accounts[key]
}

function closureReason (state, account) {
  const { id } = account
  if (account.legacy || account.reviewer) return '固定联调档案或审核员需联系负责人退出'
  if (state.restrictedUsers?.includes(id) || state.reports?.some(item => item.reporter === id || item.subject === id) ||
    state.verifications?.some(item => item.owner === id || item.reviewer === id) || state.opsLog?.some(item => item.recordId === id)) return '有审核、安全或申诉记录，需人工核对'
  if (state.needs.some(item => item.company_id === id) || state.cases.some(item => item.provider_id === id) ||
    state.convs.some(item => item.provider_id === id)) return '存在项目、案例或会话记录，需人工核对'
  if ([...state.providers, ...state.companies].some(item => item.blocks?.includes(id) || item.resumeGrants?.includes(id)) ||
    Object.values(state.shortlists || {}).some(items => items.includes(id))) return '存在关联记录，需人工核对'
  return ''
}

function manage (state, key, account, action, input) {
  if (!account || input.owner !== account.id || input.confirm !== true || input.revision !== state.revision) throw new Error('身份或数据已变化，请刷新后重新确认')
  const { id, role } = account
  const profileList = role === 'client' ? state.companies : state.providers
  const profile = profileList.find(item => item.id === id)
  if (!profile) throw new Error('档案不存在')
  if (action === 'acceptPolicy') {
    if (input.policy !== PRIVACY_VERSION) throw new Error('协议已更新，请重新阅读并确认')
    const receipt = { at: Date.now(), version: PRIVACY_VERSION }
    if (account.legacy) {
      if (!state.legacyConsents) state.legacyConsents = {}
      state.legacyConsents[id] = receipt
    } else state.accounts[key].consent = receipt
    return { confirmed: true }
  }
  if (action === 'requestExit') {
    if (!state.reports) state.reports = []
    if (state.reports.some(item => item.kind === 'privacy' && item.reporter === id && ['pending', 'handling'].includes(item.status))) throw new Error('已有申请，请查看处理进度')
    const requested = ['更正资料', '删除个人资料', '退出内测并注销']
    if (!requested.includes(input.reason)) throw new Error('请选择申请事项')
    const now = Date.now()
    state.reports.unshift({ id: `rp_${state.revision + 1}_${now}`, kind: 'privacy', title: '个人资料申请', category: input.reason,
      reporter: id, subject: id, status: 'pending', detail: '本人发起，请按内测流程核对。回复不代表数据已删除。', createdAt: now })
    return { requested: true }
  }
  if (action === 'closeAccount') {
    const reason = closureReason(state, account)
    if (reason) throw new Error(reason)
    if (state.accounts?.[key]?.id !== id || input.phrase !== '确认注销') throw new Error('请重新核对账号及注销确认文字')
    profileList.splice(profileList.indexOf(profile), 1)
    delete state.accounts[key]
    if (state.shortlists) delete state.shortlists[id]
    if (state.privateContacts) delete state.privateContacts[id]
    return { closed: true }
  }
  throw new Error('不支持的资料操作')
}

function scope (state, account) {
  const { id, role, favorites } = account
  const me = role === 'client' ? { id, role, company_id: id } : { id, role, provider_id: id }
  me.reviewer = account.reviewer === true
  me.reviewEnabled = account.reviewEnabled === true
  return { ...state, me, favorites: { [role]: favorites } }
}

function snapshot (state, account, origin) {
  const view = room.snapshot(scope(state, account), account.role, origin)
  view.me.consent = (account.legacy ? state.legacyConsents?.[account.id] : account.consent) || null
  view.me.closeReason = closureReason(state, account)
  const client = account.role === 'client'
  const contacts = new Set(view.convs.map(thread => thread.provider_id))
  const related = new Set(view.convs.map(thread => thread.need_id))
  view.needs = view.needs.filter(need => client ? need.is_mine : related.has(need.id) || account.favorites.includes(need.id) ||
    (need.status !== 'closed' && (need.shared || account.legacy)))
  const owners = new Set(view.needs.map(need => need.company_id))
  view.companies = view.companies.filter(company => client ? company.id === account.id : owners.has(company.id))
  view.providers = view.providers.filter(profile => client ? profile.shared || account.legacy || contacts.has(profile.id) : profile.id === account.id)
  const visibleProfiles = new Set(view.providers.map(profile => profile.id))
  view.cases = view.cases.filter(item => visibleProfiles.has(item.provider_id))
  const visibleNeeds = new Set(view.needs.map(need => need.id))
  for (const id of Object.keys(view.counts)) {
    if (!visibleNeeds.has(id)) delete view.counts[id]
  }
  return view
}

function apply (state, account, action, input) {
  if (action === 'report') {
    const visible = snapshot(state, account)
    const targets = input.kind === 'chat' ? visible.convs : visible.needs
    if (!targets.some(item => item.id === input.target)) throw new Error('举报对象不可用')
    if (!state.reports) state.reports = []
  }
  if (action === 'applyVerification' && !account.reviewEnabled) throw new Error('测试环境尚未配置审核员')
  if (action === 'applyVerification' && !state.verifications) state.verifications = []
  if (action === 'toggleTalent') {
    if (account.role !== 'client' || !snapshot(state, account).providers.some(item => item.id === input.providerId)) throw new Error('人才不可用')
    if (!state.shortlists) state.shortlists = {}
  }
  if (action === 'setContact' && !state.privateContacts) state.privateContacts = {}
  if (['direct', 'withCase', 'toggleFav', 'inviteProvider'].includes(action)) {
    const visible = snapshot(state, account)
    if (!visible.needs.some(need => need.id === input.needId)) throw new Error('项目不可用')
    if (action === 'inviteProvider' && !visible.providers.some(profile => profile.id === input.providerId)) throw new Error('人才不可用')
    if (action === 'inviteProvider' && input.providerId !== state.me.provider_id && !visible.needs.find(need => need.id === input.needId).shared) {
      throw new Error('请先重新发布旧需求，再邀请新用户')
    }
  }
  return room.apply(scope(state, account), account.role, action, input)
}

module.exports = { accountKey, resolve, register, snapshot, apply, manage }
