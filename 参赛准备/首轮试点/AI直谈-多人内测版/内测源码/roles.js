const { missing, ready } = require('./basics.js')

const otherKey = key => key + '_other'

function resolve (state, key) {
  const active = state.accounts[key]
  if (!active) return
  const other = state.accounts[otherKey(key)]
  return { ...active, otherId: other?.id || '' }
}

function full (state) {
  // 两份档案共用一个微信名额，切换身份时两条记录会交换位置。
  return Object.keys(state.accounts).filter(key => !key.endsWith('_other')).length >= 20
}

function checkViewer (account, viewer) {
  return account && (account.otherId || viewer) && account.id !== viewer
}

function switchRole (state, key, input, register) {
  const current = state.accounts[key]
  const alternate = otherKey(key)
  const previous = state.accounts[alternate]
  if (!current || input.owner !== current.id || input.confirm !== true || input.role !== (current.role === 'client' ? 'provider' : 'client')) {
    throw new Error('身份已变化，请刷新后重试')
  }
  if ([current, previous].some(item => item && state.restrictedUsers?.includes(item.id))) throw new Error('账号受限，请联系平台复核')
  if (previous) {
    if (previous.role !== input.role || !input.existing) throw new Error('请重新确认要切换的身份')
    state.accounts[key] = previous
  } else {
    if (input.existing) throw new Error('请先创建另一身份')
    register(state, key, input)
  }
  state.accounts[alternate] = current
  return resolve(state, key)
}

function restoreOther (state, key) {
  const alternate = otherKey(key)
  if (!state.accounts[alternate]) return
  state.accounts[key] = state.accounts[alternate]
  delete state.accounts[alternate]
}

function eligible (state, profile) {
  return profile?.shared === true && !state.restrictedUsers?.includes(profile.id) && ready('provider', profile)
}

function describe (state, account, view) {
  const client = account.role === 'client'
  const profile = (client ? state.companies : state.providers).find(item => item.id === account.id)
  view.me.hasOtherRole = !!account.otherId
  view.me.missingBasics = missing(account.role, profile)
  view.me.canSwitch = !state.restrictedUsers?.some(id => id === account.id || id === account.otherId)
  require('./notices.js').attach(state, account, view.me)
  if (client) {
    const contacts = new Set(view.convs.map(thread => thread.provider_id))
    view.providers = view.providers.filter(person => {
      if (person.id === account.otherId) return false
      person.recommendable = eligible(state, person)
      return person.recommendable || contacts.has(person.id)
    })
  } else if (account.otherId) {
    view.needs = view.needs.filter(need => need.company_id !== account.otherId)
  }
}

function validate (state, account, action, input) {
  if (account.role === 'client') {
    const company = state.companies.find(item => item.id === account.id)
    if (action === 'addNeed' || (action === 'setNeedStatus' && input.status === 'open')) {
      const gaps = missing('client', company)
      if (gaps.length) throw new Error('发布前请完善' + gaps.join('、'))
    }
    if (action === 'updateCompany' && ready('client', company) && !ready('client', input) &&
      state.needs.some(need => need.company_id === account.id && need.status === 'open' && !need.moderated)) {
      throw new Error('有在招需求，请保留名称、城市和简介')
    }
    if (action === 'inviteProvider' && !eligible(state, state.providers.find(item => item.id === input.providerId))) {
      throw new Error('对方暂未开放推荐，请刷新列表')
    }
  }
}

module.exports = { resolve, full, checkViewer, switchRole, restoreOther, describe, validate }
