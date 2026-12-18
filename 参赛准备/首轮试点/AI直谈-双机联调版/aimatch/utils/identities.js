const companyExamples = {
  co1: '湖南金彩印刷',
  co2: '深圳精一电子',
  co3: '成都味源食品',
  co4: '东莞永盛彩印',
  co5: '苏州恒驰精密'
}

function companyIdentity (company) {
  const original = (company.name || '').trim()
  const pilot = company.id === 'co1' && original === '演示印刷厂'
  const example = companyExamples[company.id] === original
  const name = pilot ? '南昌云印包装公司' : example ? original + '有限公司' : original || '未命名企业'
  const initial = Array.from(name)[0]
  const publisher = { name, initial, title: '企业方', color: 'green', active: company.active, reply: company.reply, avatar: company.avatar || '' }
  return { ...company, name, initial, publisher, example: pilot || example }
}

function talentIdentity (provider, cases) {
  const pilot = provider.id === 'p1' && provider.years === '演示账号'
  const name = pilot ? '联调开发者' : provider.id === 'p2' && provider.name === '陈工' ? '恒曦智能' : provider.name
  const team = !!provider.org && !pilot && provider.org !== '个人' && provider.org !== '模拟服务方'
  const identity = { ...provider, name, initial: Array.from(name)[0], team }
  if (!pilot) return identity
  const projects = cases.filter(item => item.provider_id === provider.id)
  const labels = field => Array.from(new Set(projects.reduce((values, item) => values.concat(item[field] || []), [])))
  return {
    ...identity, role: 'AI 项目开发', org: '个人', city: provider.location || provider.locationVisible || provider.meetingConfigured ? provider.city : '',
    years: '', exp: '', techs: labels('techs'), scenes: labels('scenes'),
    provisions: provider.provisions.filter(value => value === 'onsite' && (provider.location || provider.meetingConfigured)),
    canVisit: !!((provider.location || provider.meetingConfigured) && provider.canVisit),
    visible: false, pilot: true
  }
}

function displayView (view) {
  const companies = view.companies.map(companyIdentity)
  const providers = view.providers.map(provider => talentIdentity(provider, view.cases))
  const byCompany = new Map(companies.map(company => [company.id, company]))
  const byProvider = new Map(providers.map(provider => [provider.id, provider]))
  const needs = view.needs.map(need => {
    const company = byCompany.get(need.company_id) || companyIdentity({ name: need.company })
    return { ...need, company: company.name, publisher: company.publisher, example: company.example }
  })
  const byNeed = new Map(needs.map(need => [need.id, need]))
  const client = view.me.role === 'client'
  const company = byCompany.get(view.me.company_id)
  const identity = client ? company.publisher : byProvider.get(view.me.provider_id)
  const me = { ...view.me, company: company ? company.name : '', name: identity.name, initial: identity.initial, avatar: identity.avatar || '',
    color: identity.color, title: client ? '企业方' : identity.role }
  const convs = view.convs.map(conv => {
    const need = byNeed.get(conv.need_id)
    const peer = client ? byProvider.get(conv.provider_id) : need && need.publisher
    if (!peer) return conv
    return { ...conv, counterpart: { name: peer.name, initial: peer.initial, avatar: peer.avatar || '', color: peer.color, role: peer.role || peer.title } }
  })
  return { ...view, companies, providers, needs, me, convs }
}

module.exports = displayView
