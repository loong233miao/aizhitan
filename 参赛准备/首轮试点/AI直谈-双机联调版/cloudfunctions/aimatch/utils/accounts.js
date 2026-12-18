const crypto = require('crypto')
const room = require('./room.js')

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
  state.accounts[key] = { id, role, favorites: [], createdAt: Date.now() }
  return state.accounts[key]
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

module.exports = { accountKey, resolve, register, snapshot, apply }
