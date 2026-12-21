// 两端共用一份会话。存储时 mine 表示企业发的消息，生成求职者视图时才取反。
const seed = require('./seed.js')
const C = require('../config/constants.js')
const { distanceKm } = require('./geo.js')
const { resumeFields, contactValue, maskedContacts } = require('./resume.js')
const trust = require('./trust.js')
const media = require('./attachment.js')
const { calendarDate, proposal, stageText, evidence, issues } = require('./cooperation.js')

function check (condition, reason) {
  if (!condition) throw new Error(reason)
}

function fresh (online, previous) {
  const data = previous || seed.build()
  if (previous && !online) {
    const defaults = seed.build()
    for (const key of ['companies', 'providers']) {
      for (const item of data[key]) {
        const example = defaults[key].find(entry => entry.id === item.id)
        if (example && !item.location) item.location = example.location
        if (example && item.locationVisible === undefined && item.location && item.location.source === 'demo') item.locationVisible = true
      }
    }
  }
  if (online) {
    data.needs = []
    data.convs = []
    data.cases = []
    data.companies = data.companies.slice(0, 1)
    data.providers = data.providers.slice(0, 1)
    Object.assign(data.providers[0], { cases: [], exp: '可先沟通试做方案', years: '演示账号', price: '面议', active: '联调中' })
    Object.assign(data.companies[0], { name: '演示印刷厂', city: '南昌', intro: '包装印刷与标签质检', active: '联调中', reply: '可直接沟通', location: null, locationVisible: false, onsiteMeeting: false })
    Object.assign(data.providers[0], { location: null, locationVisible: false })
  }
  if (!online && !previous) data.needs.forEach(need => { need.demoListing = true })
  const threads = []
  for (const c of data.convs) {
    const provider = c.provider_id || data.me.provider_id
    let thread = threads.find(t => t.need_id === c.need_id && t.provider_id === provider)
    if (!thread) {
      thread = { id: c.id, need_id: c.need_id, provider_id: provider, stage: c.stage,
        updated_at: c.updated_at, messages: [], unread: { client: 0, provider: 0 } }
      threads.push(thread)
    }
    thread.unread[c.as_client ? 'client' : 'provider'] += c.unread || 0
    thread.updated_at = Math.max(thread.updated_at, c.updated_at)
    for (const m of c.messages) {
      thread.messages.push(Object.assign({}, m, { id: thread.messages.length + 1, mine: c.as_client ? m.mine : !m.mine }))
    }
  }
  data.convs = threads
  data.favorites = { client: data.favorites || [], provider: [] }
  data.revision = 1
  return data
}

function participants (room, thread) {
  const need = room.needs.find(n => n.id === thread.need_id)
  const provider = room.providers.find(p => p.id === thread.provider_id)
  return { need, provider }
}

function connection (company, provider, client) {
  if (!company || !provider) return { blocked: true, blockedByMe: false }
  const own = client ? company : provider
  const peer = client ? provider : company
  const blockedByMe = (own.blocks || []).includes(peer.id)
  return { blockedByMe, blocked: blockedByMe || (peer.blocks || []).includes(own.id) }
}

function setBlock (room, company, provider, client, block) {
  const own = client ? company : provider
  const peer = client ? provider : company
  check(typeof block === 'boolean', '请选择屏蔽或解除')
  own.blocks = (own.blocks || []).filter(id => id !== peer.id)
  if (!block) return
  own.blocks.push(peer.id)
  provider.resumeGrants = (provider.resumeGrants || []).filter(id => id !== company.id)
  for (const thread of room.convs) {
    if (thread.provider_id !== provider.id || participants(room, thread).need?.company_id !== company.id) continue
    for (const message of thread.messages) {
      if (message.kind === 'contact' && ['pending', 'accepted'].includes(message.payload.status)) message.payload.status = 'revoked'
    }
  }
}

function checkFrequency (room, company, provider, client, now) {
  let count = 0
  for (const thread of room.convs) {
    if (thread.provider_id !== provider.id || participants(room, thread).need?.company_id !== company.id) continue
    for (const message of thread.messages) {
      if (message.mine === client && message.ts > now - 10000 && ['attachment', 'place', 'case', 'contact', 'recalled', 'text'].includes(message.kind)) count++
    }
  }
  check(count < 15, '发送过于频繁，请稍后再试')
}

function expireExchanges (room, owner, key, client) {
  for (const thread of room.convs) {
    const { need, provider } = participants(room, thread)
    if (!need || !provider || (client ? need.company_id : provider.id) !== owner) continue
    for (const message of thread.messages) {
      if (message.kind !== 'contact' || message.payload.key !== key) continue
      if (message.payload.status === 'accepted' || (message.payload.status === 'pending' && message.mine === client)) {
        message.payload.status = 'expired'
      }
    }
  }
}

function exchange (room, thread, pair, client, action, input, push) {
  const { key, msgId, decision } = input
  check(key === 'phone' || key === 'wechat', '请选择手机号或微信号')
  const label = key === 'phone' ? '手机号' : '微信号'
  const contacts = room.privateContacts || {}
  const own = contacts[client ? pair.need.company_id : pair.provider.id] || {}
  const verify = () => {
    check(own[key], '请先填写' + label)
    check(input.version === (own[key + 'Version'] || 0), '联系方式已变更，请刷新确认')
  }
  const cards = thread.messages.filter(message => message.kind === 'contact' && message.payload.key === key)
  if (action === 'requestContact') {
    verify()
    check(!cards.some(card => ['pending', 'accepted'].includes(card.payload.status)), '请查看已有的交换申请')
    push('contact', '申请交换' + label, { key, status: 'pending' })
    return { id: thread.id }
  }
  const card = cards.find(message => message.id === msgId)
  check(card, '找不到交换申请')
  const status = card.payload.status
  if (action === 'revealContact') {
    const peer = contacts[client ? pair.provider.id : pair.need.company_id]
    check(status === 'accepted' && own[key] && peer && peer[key], '双方未同意或授权已失效')
    return { contact: peer[key] }
  }
  if (decision === 'revoke') {
    check(status === 'accepted', '授权已失效')
    card.payload.status = 'revoked'
    push('text', '已停止共享' + label)
  } else if (decision === 'cancel') {
    check(status === 'pending' && card.mine === client, '只能撤回自己的待处理申请')
    card.payload.status = 'cancelled'
    push('text', '已撤回交换' + label + '的申请')
  } else {
    check(status === 'pending' && card.mine !== client, '申请已处理或不可操作')
    check(decision === 'accept' || decision === 'decline', '请选择同意或婉拒')
    if (decision === 'accept') verify()
    card.payload.status = decision === 'accept' ? 'accepted' : 'declined'
    push('text', (decision === 'accept' ? '已同意交换' : '已婉拒交换') + label)
  }
  return { id: thread.id }
}

function snapshot (room, role, currentLocation) {
  const client = role === 'client'
  const company = room.companies.find(co => co.id === room.me.company_id)
  const profile = room.providers.find(p => p.id === room.me.provider_id)
  const origin = currentLocation || (client ? company.location : profile.location)
  const identity = client ? company.publisher : profile
  const me = Object.assign({}, room.me, { role, company: company ? company.name : '', name: identity.name,
    initial: identity.initial, color: identity.color, title: identity.title || identity.role })
  const owner = client ? company.id : profile.id
  me.savedTalents = client && room.shortlists ? room.shortlists[owner] || [] : []
  me.resumePrivate = !client && profile.resumePrivate === true
  me.resumeGrants = !client ? profile.resumeGrants || [] : []
  const reputation = trust.summary(room, owner, me)
  me.canPostEnterprise = client && trust.companyApproved(room, company)
  me.proofVersion = 2
  me.restricted = (room.restrictedUsers || []).includes(owner)
  me.reports = (room.reports || []).filter(item => item.reporter === owner).map(item => ({
    id: item.id, title: item.title, category: item.category, status: item.status, note: item.note || '',
    ...(item.kind === 'privacy' ? { privacy: true, createdAt: item.createdAt } : {}),
    ...(item.trialId ? { trialId: item.trialId, cid: item.target, evidence: item.evidence, detail: item.detail } : {})
  }))
  const contacts = (room.privateContacts && room.privateContacts[owner]) || {}
  me.contactSummary = maskedContacts(contacts)
  me.contactVersions = { phone: contacts.phoneVersion || 0, wechat: contacts.wechatVersion || 0 }
  const counts = {}
  const convs = []
  for (const thread of room.convs) {
    const { need, provider } = participants(room, thread)
    if (!need || !provider) continue
    if (thread.messages.length) counts[need.id] = (counts[need.id] || 0) + 1
    if (client ? need.company_id !== company.id : provider.id !== profile.id) continue
    if (!thread.messages.length && thread.creator !== role) continue
    const peer = client ? provider : need.publisher
    convs.push(Object.assign({}, thread, {
      ...connection(room.companies.find(item => item.id === need.company_id), provider, client),
      as_client: client, unread: thread.unread[role],
      counterpart: { name: peer.name, initial: peer.initial, color: peer.color, role: peer.role || peer.title },
      messages: thread.messages.map(m => Object.assign({}, m, {
        mine: client ? m.mine : !m.mine,
        read: (client ? m.mine : !m.mine) && m.readBy === (client ? 'provider' : 'client')
      }))
    }))
  }
  const needs = room.needs.map(need => {
    const mine = client && need.company_id === company.id
    if (need.moderated && !mine) return { id: need.id, company_id: need.company_id, company: need.company,
      title: '该需求已被平台下架', desc: '', status: 'closed', moderated: true, is_mine: false,
      category: C.categoryOf(need), created_at: need.created_at, publisher: need.publisher, scenes: [], techs: [], provisions: [], provides: [] }
    const verificationPaused = trust.paused(room, need)
    return { ...need, is_mine: mine, moderated: !!need.moderated, verificationPaused,
      status: need.moderated || verificationPaused ? 'closed' : need.status }
  })
  return { revision: room.revision, me, needs, convs, counts, favorites: room.favorites[role],
    companies: room.companies.map(item => {
      const copy = Object.assign({}, item, {
        ...reputation(item.id),
        communicationPaused: !client && connection(item, profile, client).blocked,
        locationVisible: !!item.locationVisible,
        distanceKm: item.locationVisible && origin ? distanceKm(origin, item.location) : null
      })
      delete copy.blocks
      if (!client || item.id !== company.id) delete copy.location
      return copy
    }),
    providers: room.providers.map(item => {
      const copy = Object.assign({}, item, {
        ...reputation(item.id),
        communicationPaused: client && connection(company, item, client).blocked,
        locationVisible: !!item.locationVisible,
        canVisit: (item.provisions || []).indexOf('onsite') >= 0,
        distanceKm: item.locationVisible && origin ? distanceKm(origin, item.location) : null
      })
      if (client || item.id !== profile.id) delete copy.location
      const restricted = item.resumePrivate === true && (client || item.id !== profile.id)
      copy.detailsHidden = restricted && !(client && (item.resumeGrants || []).includes(company.id))
      delete copy.resumeGrants
      delete copy.blocks
      if (copy.detailsHidden) {
        for (const field of ['school', 'major', 'graduation', 'work', 'honors', 'certificates']) delete copy[field]
      }
      return copy
    }), cases: room.cases }
}

function text (value, max, min = 0) {
  const result = typeof value === 'string' ? value.trim() : ''
  check(result.length >= min && result.length <= max, '请检查填写内容和字数')
  return result
}

function tags (values, options) {
  check(Array.isArray(values) && values.length <= options.length, '请检查标签')
  return options.filter(o => values.includes(o.value)).map(o => o.value)
}

function collaborationTerms (input = {}) {
  check(input && typeof input === 'object' && !Array.isArray(input), '请检查合作标签')
  const terms = {}
  for (const key of Object.keys(input)) {
    const group = C.TERM_GROUPS.find(item => item.key === key)
    check(group && C.labelOf(group.list, input[key]), '请检查合作标签')
    terms[key] = input[key]
  }
  return terms
}

const steps = {
  deliver: { role: 'provider', from: ['working', 'revision'], next: 'submitted', label: '提交试做结果' },
  revise: { role: 'client', from: ['submitted'], next: 'revision', label: '要求修改' },
  accept: { role: 'client', from: ['submitted'], next: 'accepted', label: '试做验收通过' },
  stop: { role: 'either', from: ['working', 'revision', 'submitted'], next: 'stopped', label: '终止试做' }
}

function isActive (message) {
  return message.kind === 'trial' && ['working', 'revision', 'submitted'].includes(message.payload.phase)
}

function apply (room, role, action, input, now = Date.now()) {
  const client = role === 'client'
  const company = room.companies.find(co => co.id === room.me.company_id)
  const profile = room.providers.find(p => p.id === room.me.provider_id)
  const need = room.needs.find(n => n.id === input.needId)
  const id = String(room.revision + 1) + '_' + now
  const actor = client ? company.id : profile.id
  if ((room.restrictedUsers || []).includes(actor)) {
    const safe = ['markRead', 'report', 'withdrawVerification', 'toggleFav', 'toggleTalent', 'blockPeer', 'recallText', 'clearPrivate'].includes(action) ||
      (action === 'resumePrivacy' && input.restricted === true) ||
      (action === 'respondContact' && ['cancel', 'revoke', 'decline'].includes(input.decision)) ||
      (action === 'setNeedStatus' && input.status === 'closed') || (action === 'shareResume' && input.allow === false) ||
      (action === 'setContact' && input.value === '') || (action === 'setAvatar' && input.avatar === '') ||
      (action === 'setLocation' && !input.visible && !input.location)
    check(safe, '账号已限制操作，请联系平台复核')
  }
  if (action === 'report') {
    const view = snapshot(room, role)
    const thread = input.kind === 'chat' && view.convs.find(item => item.id === input.target)
    const project = view.needs.find(item => item.id === (thread ? thread.need_id : input.target))
    check(project && (thread || (input.kind === 'need' && !client && project.status === 'open')), '无法举报此对象')
    const dispute = input.category === '履约申诉'
    const record = {}
    if (dispute) {
      check(thread && issues.includes(input.issue) && input.consent === true, '请确认申诉事项及记录范围')
      const summary = evidence(thread, input.msgId)
      check(summary && summary === input.evidence, '履约记录已变化，请刷新后重新核对')
      record.trialId = input.msgId
      record.evidence = summary
    } else check(['虚假信息', '诱导转账', '骚扰或广告', '侵犯隐私', '其他问题'].includes(input.category), '请选择问题类型')
    const category = dispute ? '履约申诉 · ' + input.issue : input.category
    const detail = text(input.detail, 200, 4)
    if (dispute) check(!/(?:https?:\/\/|www\.|cloud:\/\/|att_[a-f0-9]{24})/i.test(detail), '请移除链接或文件标识')
    check(!/\d{11,}|1[3-9]\d[ -]?\d{4}[ -]?\d{4}|\S+@\S+|(?:微信号?|vx|wx|qq)\s*[:：]?\s*[\w-]{5,}/i.test(detail), '请移除私人联系方式')
    if (!room.reports) room.reports = []
    const own = room.reports.filter(item => item.reporter === actor && ['pending', 'handling'].includes(item.status))
    check(own.length < 8 && !own.some(item => item.target === input.target && item.trialId === record.trialId), '已有待处理举报或申诉，请勿重复提交')
    room.reports.unshift({ id: 'rp_' + id, reporter: actor, subject: client ? thread.provider_id : project.company_id,
      kind: input.kind, target: input.target, needId: project.id, title: project.title, category, detail, ...record, status: 'pending', createdAt: now })
    return { ok: true }
  }
  if (action === 'toggleTalent') {
    check(client && room.providers.some(item => item.id === input.providerId), '仅企业可收藏可见人才')
    if (!room.shortlists) room.shortlists = {}
    const list = room.shortlists[company.id] || []
    const index = list.indexOf(input.providerId)
    if (index >= 0) list.splice(index, 1)
    else list.unshift(input.providerId)
    room.shortlists[company.id] = list
    return { saved: index < 0 }
  }
  if (action === 'resumePrivacy') {
    check(!client && typeof input.restricted === 'boolean', '请用求职者身份设置简历')
    profile.resumePrivate = input.restricted
    profile.resumeGrants = []
    return { ok: true }
  }
  if (['applyVerification', 'withdrawVerification', 'reviewVerification'].includes(action)) {
    return trust.change(room, client ? company : profile, role, action, input, id, now)
  }
  if (action === 'clearPrivate') {
    check(input.confirm === true && input.owner === actor && input.revision === room.revision, '身份或数据已变化，请刷新后重新确认')
    const owner = client ? company : profile
    if (room.privateContacts) delete room.privateContacts[actor]
    for (const key of ['phone', 'wechat']) expireExchanges(room, actor, key, client)
    Object.assign(owner, { avatar: '', location: null, locationVisible: false, meetingConfigured: true })
    if (client) {
      delete company.publicSite
      company.onsiteMeeting = false
    } else {
      Object.assign(profile, { resumePrivate: true, resumeGrants: [], visible: false, travelKm: 0,
        provisions: (profile.provisions || []).filter(value => value !== 'onsite') })
    }
    return { cleared: true }
  }
  if (action === 'setContact') {
    const owner = client ? company.id : profile.id
    const value = contactValue(input.key, input.value)
    if (!room.privateContacts) room.privateContacts = {}
    const contacts = room.privateContacts[owner] || {}
    if ((contacts[input.key] || '') === value) return { ok: true }
    if (input.key !== 'email') {
      expireExchanges(room, owner, input.key, client)
      if (value) contacts[input.key + 'Version'] = room.revision + 1
      else delete contacts[input.key + 'Version']
    }
    if (value) contacts[input.key] = value
    else delete contacts[input.key]
    if (Object.keys(contacts).length) room.privateContacts[owner] = contacts
    else delete room.privateContacts[owner]
    return { ok: true }
  }
  if (action === 'setAvatar') {
    const target = client ? company : profile
    check(target && typeof input.avatar === 'string' && (input.avatar === '' || /^av_[a-f0-9]{24}$/.test(input.avatar)), '头像上传失败')
    target.avatar = input.avatar
    return { ok: true }
  }
  if (action === 'toggleFav') {
    check(need, '需求不存在')
    const list = room.favorites[role]
    const index = list.indexOf(need.id)
    if (index < 0) list.push(need.id)
    else list.splice(index, 1)
    return { fav: index < 0 }
  }
  if (action === 'updateResume') {
    check(role === 'provider' && profile, '请用求职者身份编辑简历')
    const fields = resumeFields(input, profile)
    if (profile.name !== fields.name) trust.invalidate(room, profile.id)
    else {
      if (profile.school !== fields.school || profile.graduation !== fields.graduation || profile.years !== fields.years) trust.invalidate(room, profile.id, 'student')
      if ((profile.techs || []).some(key => !fields.techs.includes(key))) trust.invalidate(room, profile.id, 'skill')
    }
    const projects = room.cases.filter(item => item.provider_id === profile.id)
    const provisions = input.remote === true ? ['remote'] : []
    if ((profile.location || profile.meetingConfigured) && (profile.provisions || []).includes('onsite')) provisions.push('onsite')
    const scenes = Array.from(new Set(projects.reduce((list, item) => list.concat(item.scenes || []), [])))
    Object.assign(profile, fields, { scenes, provisions, tags: [], shared: true })
    return { ok: true }
  }
  if (action === 'updateCompany') {
    check(client, '请用企业身份编辑')
    const financing = input.financing === undefined ? company.financing || '' : input.financing
    check(financing === '' || C.FINANCING.includes(financing), '请选择融资阶段')
    const name = text(input.name, 64, 1)
    const renamed = name !== company.name
    const city = text(input.city, 24)
    const industry = input.industry === undefined ? company.industry || '' : input.industry
    check(industry === '' || C.labelOf(C.INDUSTRIES, industry), '请选择所属行业')
    let publicSite = renamed || city !== company.city ? null : company.publicSite
    if (input.publicSite === null) publicSite = null
    else if (input.publicSite !== undefined) {
      check(input.publishSite === true && input.publicSite, '请确认公开企业地址')
      const { latitude, longitude } = input.publicSite
      check(Number.isFinite(latitude) && Math.abs(latitude) <= 90 && Number.isFinite(longitude) && Math.abs(longitude) <= 180, '请重新选择企业地址')
      publicSite = { name: text(input.publicSite.name, 80, 1), address: text(input.publicSite.address, 160, 1), latitude, longitude }
    }
    const size = text(input.size, 20)
    const intro = text(input.intro, 200)
    if (renamed) trust.invalidate(room, company.id)
    Object.assign(company, { name, industry, city, size, financing, intro, shared: true, verified: false })
    if (publicSite) company.publicSite = publicSite
    else delete company.publicSite
    for (const n of room.needs) {
      if (n.company_id !== company.id) continue
      if (renamed) delete n.demoListing
      Object.assign(n, { company: company.name, city: company.city, company_size: company.size })
    }
    return { ok: true }
  }
  if (action === 'setLocation') {
    const target = client ? company : profile
    const latitude = Number(input.location && input.location.latitude)
    const longitude = Number(input.location && input.location.longitude)
    check(target, '请先补全资料')
    check(!input.visible || input.location, '开启附近展示前，请先读取位置')
    if (input.location) check(Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180, '请先读取当前位置')
    const travelKm = Number(input.travelKm)
    if (!client) check(Number.isFinite(travelKm) && travelKm >= 0 && travelKm <= 500, '请选择有效的上门范围')
    target.city = text(input.city, 24, 1)
    target.location = input.location ? { latitude, longitude, source: 'wx' } : null
    target.locationVisible = Boolean(input.visible)
    target.meetingConfigured = true
    if (client) {
      target.onsiteMeeting = Boolean(input.onsiteMeeting)
      for (const n of room.needs) {
        if (n.company_id === company.id) n.city = target.city
      }
    } else {
      target.travelKm = travelKm
      target.provisions = target.provisions || []
      const index = target.provisions.indexOf('onsite')
      if (input.onsite && index < 0) target.provisions.push('onsite')
      if (!input.onsite && index >= 0) target.provisions.splice(index, 1)
    }
    return { ok: true }
  }
  if (action === 'addNeed') {
    check(client, '请用企业身份发布')
    const industry = input.industry || ''
    const scenes = tags(input.scenes || [], C.SCENES)
    const legacy = input.category === undefined
    const category = legacy ? C.categoryOf({ scenes }) : input.category
    if (category === 'enterprise') check(trust.companyApproved(room, company), '企业 AI 定制须先通过企业认证')
    const budget = legacy ? input.budget : C.budgetLabel(input)
    if (legacy) {
      check(C.labelOf(C.INDUSTRIES, industry) && C.BUDGETS.includes(budget) && C.STARTS.includes(input.start) && scenes.length, '请更新小程序后重新发布')
    } else {
      check(C.labelOf(C.CATEGORIES, input.category), '请选择定制类型')
      check(budget, '请填写有效的预算范围')
    }
    const prefix = { print: 'JC', elec: 'DZ', food: 'SP', textile: 'FZ', precision: 'JM', auto: 'QC', logistics: 'WL' }
    const code = (legacy && prefix[industry] || 'AI') + '-' + new Date(now).toISOString().slice(2, 7).replace('-', '') + '-' + String(room.needs.length + 1).padStart(2, '0')
    const record = { id: 'n' + id, code, title: text(input.title, 30, 6), desc: text(input.desc, C.DESCRIPTION_LIMIT, 20),
      scenes, terms: collaborationTerms(input.terms), techs: tags(input.techs || [], C.TECHS), provisions: tags(input.provisions || [], C.PROVISIONS),
      company_id: company.id, company: company.name, company_size: company.size, city: company.city,
      budget, duration: '待评估', provides: [], status: 'open', shared: true, created_at: now,
      publisher: Object.assign({}, company.publisher, { reply: company.reply, active: company.active }) }
    if (legacy) Object.assign(record, { category, industry, start: input.start })
    else {
      record.category = input.category
      if (input.negotiable !== true) Object.assign(record, { budgetMin: Number(input.budgetMin), budgetMax: Number(input.budgetMax) })
    }
    room.needs.unshift(record)
    return { id: record.id }
  }
  if (action === 'updateNeedTags') {
    check(client && need && need.company_id === company.id, '只能修改自己发布的需求')
    Object.assign(need, { terms: collaborationTerms(input.terms), techs: tags(input.techs, C.TECHS), provisions: tags(input.provisions, C.PROVISIONS) })
    return { id: need.id }
  }
  if (action === 'setNeedStatus') {
    check(client && need && need.company_id === company.id, '只能管理自己发布的需求')
    check(!need.moderated || input.status === 'closed', '平台已下架，需先申请复核')
    check(['open', 'closed'].includes(input.status), '请检查需求状态')
    if (input.status === 'open' && C.categoryOf(need) === 'enterprise') check(trust.companyApproved(room, company), '重新发布前请先通过企业认证')
    need.status = input.status
    if (input.status === 'open') {
      need.shared = true
      delete need.demoListing
    }
    return { ok: true }
  }
  if (action === 'addCase') {
    check(!client, '请用服务方身份添加案例')
    check(C.labelOf(C.RESULTS, input.result), '请选择项目阶段')
    const record = { id: 'ca' + id, provider_id: profile.id, industry: C.labelOf(C.INDUSTRIES, input.industry) ? input.industry : '', result: input.result,
      scenes: tags(input.scenes, C.SCENES), techs: tags(input.techs, C.TECHS), title: text(input.title, 40, 2),
      what: text(input.what, 200, 2), mine: text(input.mine, 100, 2), metric: text(input.metric, 100), proof: text(input.proof, 80) }
    room.cases.unshift(record)
    profile.cases.unshift(record.id)
    for (const key of ['techs', 'scenes']) profile[key] = Array.from(new Set(profile[key].concat(record[key])))
    return { id: record.id }
  }

  let thread = room.convs.find(c => c.id === input.cid)
  const opening = ['direct', 'withCase', 'inviteProvider'].includes(action)
  if (opening) {
    check(need, '需求不存在')
    check(!need.moderated, '该需求已被平台下架')
    check(client === (action === 'inviteProvider'), '请检查当前身份')
    if (client) check(need.company_id === company.id, '请先选择自己的需求')
    const providerId = client ? input.providerId : profile.id
    const candidate = room.providers.find(item => item.id === providerId)
    check(candidate, '服务方不存在')
    const owner = room.companies.find(item => item.id === need.company_id)
    check(!connection(owner, candidate, client).blocked, '双方已暂停沟通')
    if (action !== 'direct') checkFrequency(room, owner, candidate, client, now)
    thread = room.convs.find(c => c.need_id === need.id && c.provider_id === providerId)
    if (!thread || !thread.messages.length || action === 'inviteProvider') check(!trust.paused(room, need), '企业认证失效，已暂停招募')
    if (!thread) {
      check(need.status === 'open', '该需求已撤销')
      thread = { id: 'chat' + id, need_id: need.id, provider_id: providerId, creator: role,
        messages: [], unread: { client: 0, provider: 0 }, updated_at: now, stage: 'new' }
      room.convs.push(thread)
    }
  }
  check(thread, '会话不存在')
  const pair = participants(room, thread)
  const preview = C.previewFor(pair.need)
  check(client ? pair.need.company_id === company.id : pair.provider.id === profile.id, '会话不可访问')
  const other = client ? 'provider' : 'client'
  const previous = thread.messages.length
  const employer = room.companies.find(item => item.id === pair.need.company_id)
  if (action === 'blockPeer') {
    check(previous || thread.creator === role, '会话不可访问')
    setBlock(room, employer, pair.provider, client, input.block)
    return { id: thread.id }
  }
  const suspended = connection(employer, pair.provider, client).blocked
  if (suspended) {
    const stop = action === 'milestone' && input.step === 'stop'
    const decline = action === 'answer' && input.accept === false
    check(stop || decline || ['markRead', 'recallText', 'withdrawAgreement'].includes(action), '双方已暂停沟通')
  }
  if (['send', 'replyText', 'sendPlace', 'sendAttachment', 'requestContact', 'sendCase', 'trial', 'proposeAgreement', 'reschedule'].includes(action)) {
    checkFrequency(room, employer, pair.provider, client, now)
  }
  if (!previous && action !== 'markRead') check(!trust.paused(room, pair.need), '企业认证失效，已暂停招募')
  const push = (kind, content, payload = {}) => {
    thread.messages.push({ id: previous + 1, kind, mine: client, readBy: '', ts: now, text: content, payload })
    thread.updated_at = now
    thread.unread[other]++
    if (thread.stage === 'new') thread.stage = 'talking'
  }
  const command = action === 'milestone' && input.step === 'rate' ? 'reviewTrial' : action
  switch (command) {
    case 'shareResume': {
      check(!client && profile.resumePrivate && typeof input.allow === 'boolean', '仅求职者本人可以授权')
      const companyId = pair.need.company_id
      const grants = profile.resumeGrants || []
      check(grants.includes(companyId) !== input.allow, '授权状态已变化，请刷新')
      profile.resumeGrants = input.allow ? grants.concat(companyId) : grants.filter(item => item !== companyId)
      push('text', input.allow ? '已授权这家企业查看详细简历' : '已撤销这家企业的详细简历授权')
      break
    }
    case 'sendAttachment': {
      check(['image', 'file', 'voice'].includes(input.type) && /^att_[a-f0-9]{24}$/.test(input.ref), '附件无效')
      const labels = { image: '[图片]', file: '[文件]', voice: '[语音]' }
      const name = text(input.name, 80, 1)
      const large = input.type === 'file' && input.segmented === true
      if (large) media.pdfInfo(name, input.bytes)
      else check(Number.isInteger(input.bytes) && input.bytes > 0 && input.bytes <= media.inlineLimit, '附件超过单次传输限制')
      const duration = input.type === 'voice' ? Number(input.duration) : 0
      if (input.type === 'voice') check(Number.isInteger(duration) && duration >= 1 && duration <= 60, '语音时长应为 1 至 60 秒')
      push('attachment', labels[input.type] + (input.type === 'file' ? ' ' + name : ''),
        { type: input.type, name, ref: input.ref, bytes: input.bytes, duration, ...(large ? { segmented: true } : {}) })
      break
    }
    case 'sendPlace': {
      const { latitude, longitude } = input
      check(Number.isFinite(latitude) && Math.abs(latitude) <= 90 && Number.isFinite(longitude) && Math.abs(longitude) <= 180, '请重新选择地点')
      const name = text(input.name, 80, 1)
      push('place', '[位置]', { name, address: text(input.address, 150), latitude, longitude })
      break
    }
    case 'requestContact':
    case 'respondContact':
    case 'revealContact':
      return exchange(room, thread, pair, client, action, input, push)
    case 'direct': break
    case 'inviteProvider':
      if (!previous) {
        const onsiteText = !preview && pair.provider.provisions.indexOf('onsite') >= 0 ? '看到你支持到厂服务，方便约时间面谈吗？' : ''
        push('text', '想和你聊聊「' + need.title + '」，你有时间了解一下吗？' + onsiteText)
      }
      break
    case 'markRead':
      // 回执到达前可能又来了消息，throughId 之后的仍算未读。
      {
        const throughId = Math.max(0, Number(input.throughId) || 0)
        let acknowledged = 0
        thread.messages.forEach(m => {
          if (m.id > throughId || m.mine === client || m.readBy === role) return
          m.readBy = role
          acknowledged++
        })
        thread.unread[role] = Math.max(0, thread.unread[role] - acknowledged)
      }
      break
    case 'recallText': {
      const original = thread.messages.find(item => item.id === input.msgId)
      check(original && original.mine === client && original.kind === 'text' && original.payload?.plain === true, '只能撤回自己发送的普通文字')
      check(now >= original.ts && now - original.ts <= 120000, '仅支持两分钟内撤回')
      if (original.readBy !== other) thread.unread[other] = Math.max(0, thread.unread[other] - 1)
      Object.assign(original, { kind: 'text', payload: { recalled: true }, readBy: other, text: '已撤回一条消息' })
      break
    }
    case 'replyText':
    case 'send': {
      const payload = { plain: true }
      if (action === 'replyText') {
        const source = thread.messages.find(item => item.id === input.msgId)
        check(source && source.kind === 'text' && !source.payload?.recalled, '原消息已撤回或不可引用')
        payload.replyTo = source.id
      }
      push('text', text(input.text, 500, 1), payload)
      break
    }
    case 'withCase':
    case 'sendCase': {
      check(!client && profile.cases.includes(input.caseId), '请选择自己的案例')
      const note = text(input.note, 120)
      push('case', note || '分享一个相关案例', { case_id: input.caseId, note })
      break
    }
    case 'proposeAgreement':
    case 'trial':
      check(client, '请由企业发起邀请')
      check(!thread.messages.some(m => m.kind === 'trial' && m.payload.status === 'pending'), '已有待确认的邀请')
      check(!thread.messages.some(isActive), '请先完成或终止当前试做')
      if (action === 'proposeAgreement') {
        check(pair.need.status === 'open' && !pair.need.moderated && !trust.paused(room, pair.need), '当前需求不可发起新约定')
        const draft = proposal(input, now)
        Object.assign(draft.agreement, { project: pair.need.title, company: employer.name, provider: pair.provider.name, createdAt: now })
        push('trial', '发起合作约定', draft)
        break
      }
      push('trial', preview ? '约' + preview.label : '约样品试测', { samples: text(input.samples, 140, 1), date: text(input.date, 140) || '待定',
        criteria: text(input.criteria, 140, 1), status: 'pending' })
      break
    case 'withdrawAgreement': {
      const card = thread.messages.find(item => item.kind === 'trial' && item.id === input.msgId)
      check(client && card?.payload.agreement && card.payload.status === 'pending', '只能撤回待确认的合作约定')
      card.payload.status = 'withdrawn'
      push('text', '企业已撤回合作约定', { trialId: card.id, phase: 'withdrawn' })
      break
    }
    case 'answer': {
      const msg = thread.messages.find(m => m.id === input.msgId && m.kind === 'trial')
      check(!client && msg && msg.payload.status === 'pending' && typeof input.accept === 'boolean', '邀请已处理或不可操作')
      if (msg.payload.agreement && input.accept) {
        check(input.confirmAgreement === true, '请在新版中核对并确认合作约定')
        check(msg.payload.date >= new Date(now + 8 * 3600000).toISOString().slice(0, 10), '首阶段日期已过，请婉拒后重新约定')
      }
      msg.payload.status = input.accept ? 'confirmed' : 'declined'
      if (input.accept) {
        thread.stage = 'sample'
        Object.assign(msg.payload, { phase: 'working', version: 0, round: 0 })
      }
      const invitation = preview ? preview.label : '样品试测'
      if (msg.payload.agreement) {
        if (input.accept) msg.payload.confirmedAt = now
        push('text', input.accept ? '已确认合作约定：按所列阶段逐项验收' : '已婉拒合作约定',
          { trialId: msg.id, phase: input.accept ? 'agreed' : 'declined' })
        break
      }
      push('text', input.accept ? '已接受' + invitation + '邀请' : '已婉拒本次' + (preview ? invitation : '试测') + '邀请')
      break
    }
    case 'reschedule': {
      const card = thread.messages.find(item => item.kind === 'trial' && item.id === input.msgId)
      const job = card?.payload
      check(job?.status === 'confirmed' && ['working', 'revision'].includes(job.phase) && job.version === input.version, '进度已变化，请刷新重试')
      const prior = job.date
      const decision = input.decision
      const pending = job.extension
      let next
      let label
      if (decision === 'propose') {
        check(!pending, '已有待确认的延期申请')
        next = input.date
        const today = new Date(now + 8 * 3600000).toISOString().slice(0, 10)
        check(calendarDate(next) && next >= today && (!calendarDate(prior) || next > prior), '请选择更晚且不早于今天的日期')
        const following = job.agreement?.stages[job.stageIndex + 1]
        check(!following || next <= following.date, '延期不能晚于下一阶段的约定日期')
        job.extension = { date: next, role }
        label = '申请延期'
      } else {
        check(pending && ['approve', 'reject', 'cancel'].includes(decision), '未找到延期申请')
        check(decision === 'cancel' ? pending.role === role : pending.role !== role, '当前身份不可确认此申请')
        next = pending.date
        if (decision === 'approve') {
          check(next >= new Date(now + 8 * 3600000).toISOString().slice(0, 10), '新日期已过，请拒绝后重新申请')
          job.date = next
        }
        label = { approve: '同意延期', reject: '拒绝延期', cancel: '撤销延期申请' }[decision]
        delete job.extension
      }
      job.version++
      push('text', `【试做 #${card.id}】${label}：${prior} → ${next}`, {
        trialId: card.id, phase: 'schedule', round: job.round, version: job.version, decision, prior, next, stage: stageText(job)
      })
      break
    }
    case 'reviewTrial': {
      const card = thread.messages.find(item => item.kind === 'trial' && item.id === input.msgId)
      const job = card?.payload
      check(input.step === 'rate' && (action === 'reviewTrial' || client), '当前身份不可评价')
      check(trust.canReview(job, role) && job.version === input.version, '进度已变化或已评价，请刷新')
      check(input.files === undefined && input.url === undefined, '评价不能附带交付材料')
      const note = text(input.note, 240, 1)
      const review = trust.reviewInput(role, input.stars, input.scores)
      if (client) {
        job.phase = 'rated'
        job.stars = review.stars
        job.lastNote = note
      } else {
        job.providerStars = review.stars
      }
      job.version++
      const label = client ? '企业评价' : '求职者评价'
      push('text', `【试做 #${card.id} · 第 ${job.round} 版】${label} · ${review.stars} 星：${note}`,
        { trialId: card.id, phase: client ? 'rated' : 'providerRated', round: job.round, version: job.version, review })
      break
    }
    case 'deliverResult':
    case 'milestone': {
      const card = thread.messages.find(message => message.id === input.msgId && message.kind === 'trial')
      check(card && card.payload.status === 'confirmed', '请先确认邀请')
      const job = card.payload
      const step = Object.prototype.hasOwnProperty.call(steps, input.step) && steps[input.step]
      check(step && (step.role === role || step.role === 'either'), '当前身份不可执行此操作')
      check(job.version === input.version && step.from.includes(job.phase), '进度已变化，请刷新重试')
      const withMaterials = action === 'deliverResult'
      if (job.agreement && input.step !== 'stop') check(input.stageIndex === job.stageIndex, '请更新小程序并核对当前阶段')
      check(withMaterials ? input.step === 'deliver' : input.files === undefined && input.url === undefined, '请使用正确的交付入口')
      const delivery = withMaterials ? media.delivery(thread, card, input) : null
      if (delivery && job.stageStartId) check(delivery.ids.every(fileId => fileId > job.stageStartId), '请在本阶段重新发送交付材料')
      const note = suspended ? '暂停沟通后终止试做' : text(input.note, 240, 1)
      check(input.scores === undefined, '仅在评价时填写分项')
      if (input.step === 'deliver') job.round++
      delete job.extension
      const stage = stageText(job)
      const following = input.step === 'accept' && job.agreement?.stages[job.stageIndex + 1]
      job.phase = following ? 'working' : step.next
      job.version++
      if (following) Object.assign(job, { samples: following.samples, criteria: following.criteria, date: following.date,
        stageIndex: job.stageIndex + 1, startRound: job.round, stageStartId: previous + 1 })
      job.lastNote = following ? '' : note
      thread.stage = job.phase
      const round = job.round ? ' · 第 ' + job.round + ' 版' : ''
      const label = following ? '本阶段通过，进入下一阶段' : step.label
      push('text', '【试做 #' + card.id + (stage ? ' · ' + stage : '') + round + '】' + label + '：' + note,
        { trialId: card.id, phase: following ? 'stageAccepted' : job.phase, round: job.round, version: job.version,
          ...(stage ? { stage } : {}), ...(delivery ? { delivery } : {}) })
      break
    }
    default: throw new Error('操作无效')
  }
  return { id: thread.id }
}

module.exports = { fresh, snapshot, apply }
