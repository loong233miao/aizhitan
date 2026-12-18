// 单机演示与两人云端联调共用。消息方向始终以企业为基准，显示时再按身份转换。
const seed = require('./seed.js')
const C = require('../config/constants.js')
const { distanceKm } = require('./geo.js')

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

function snapshot (room, role, currentLocation) {
  const client = role === 'client'
  const company = room.companies.find(co => co.id === room.me.company_id)
  const profile = room.providers.find(p => p.id === room.me.provider_id)
  const origin = currentLocation || (client ? company.location : profile.location)
  const identity = client ? company.publisher : profile
  const me = Object.assign({}, room.me, { role, company: company.name, name: identity.name,
    initial: identity.initial, color: identity.color, title: identity.title || identity.role })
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
      as_client: client, unread: thread.unread[role],
      counterpart: { name: peer.name, initial: peer.initial, color: peer.color, role: peer.role || peer.title },
      messages: thread.messages.map(m => Object.assign({}, m, {
        mine: client ? m.mine : !m.mine,
        read: (client ? m.mine : !m.mine) && m.readBy === (client ? 'provider' : 'client')
      }))
    }))
  }
  const needs = room.needs.map(n => Object.assign({}, n, { is_mine: client && n.company_id === company.id }))
  return { revision: room.revision, me, needs, convs, counts, favorites: room.favorites[role],
    companies: room.companies.map(item => {
      const copy = Object.assign({}, item, {
        locationVisible: !!item.locationVisible,
        distanceKm: item.locationVisible && origin ? distanceKm(origin, item.location) : null
      })
      if (!client || item.id !== company.id) delete copy.location
      return copy
    }),
    providers: room.providers.map(item => {
      const copy = Object.assign({}, item, {
        locationVisible: !!item.locationVisible,
        canVisit: (item.provisions || []).indexOf('onsite') >= 0,
        distanceKm: item.locationVisible && origin ? distanceKm(origin, item.location) : null
      })
      if (client || item.id !== profile.id) delete copy.location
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

const steps = {
  deliver: { role: 'provider', from: ['working', 'revision'], next: 'submitted', label: '提交试做结果' },
  revise: { role: 'client', from: ['submitted'], next: 'revision', label: '要求修改' },
  accept: { role: 'client', from: ['submitted'], next: 'accepted', label: '试做验收通过' },
  rate: { role: 'client', from: ['accepted'], next: 'rated', label: '试做评价' },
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
  if (action === 'toggleFav') {
    check(need, '需求不存在')
    const list = room.favorites[role]
    const index = list.indexOf(need.id)
    if (index < 0) list.push(need.id)
    else list.splice(index, 1)
    return { fav: index < 0 }
  }
  if (action === 'updateCompany') {
    check(client, '请用企业身份编辑')
    check(C.labelOf(C.INDUSTRIES, input.industry), '请选择所属行业')
    Object.assign(company, { name: text(input.name, 24, 1), industry: input.industry,
      city: text(input.city, 10), size: text(input.size, 20), intro: text(input.intro, 200), verified: false })
    for (const n of room.needs) {
      if (n.company_id === company.id) Object.assign(n, { company: company.name, city: company.city, company_size: company.size })
    }
    return { ok: true }
  }
  if (action === 'setLocation') {
    const target = client ? company : profile
    const latitude = Number(input.location && input.location.latitude)
    const longitude = Number(input.location && input.location.longitude)
    check(target && (!client || C.labelOf(C.INDUSTRIES, target.industry)), '请先补全所属行业')
    check(Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180, '请先读取当前位置')
    target.city = text(input.city, 24, 1)
    target.location = { latitude, longitude, source: 'wx' }
    target.locationVisible = Boolean(input.visible)
    if (client) {
      target.onsiteMeeting = Boolean(input.onsiteMeeting)
      for (const n of room.needs) {
        if (n.company_id === company.id) n.city = target.city
      }
    } else {
      const travelKm = Number(input.travelKm)
      check(Number.isFinite(travelKm) && travelKm >= 0 && travelKm <= 500, '请选择有效的上门范围')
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
    check(C.labelOf(C.INDUSTRIES, input.industry) && C.BUDGETS.includes(input.budget) && C.STARTS.includes(input.start), '请检查行业、预算和时间')
    const scenes = tags(input.scenes, C.SCENES)
    check(scenes.length, '请选择业务场景')
    const prefix = { print: 'JC', elec: 'DZ', food: 'SP', textile: 'FZ', precision: 'JM', auto: 'QC', logistics: 'WL' }
    const code = (prefix[input.industry] || 'AI') + '-' + new Date(now).toISOString().slice(2, 7).replace('-', '') + '-' + String(room.needs.length + 1).padStart(2, '0')
    const record = { id: 'n' + id, code, title: text(input.title, 30, 6), desc: text(input.desc, 500, 20),
      industry: input.industry, scenes, techs: tags(input.techs, C.TECHS), provisions: tags(input.provisions, C.PROVISIONS),
      company_id: company.id, company: company.name, company_size: company.size, city: company.city,
      budget: input.budget, start: input.start, duration: '待评估', provides: [], status: 'open', created_at: now,
      publisher: Object.assign({}, company.publisher, { reply: company.reply, active: company.active }) }
    room.needs.unshift(record)
    return { id: record.id }
  }
  if (action === 'setNeedStatus') {
    check(client && need && need.company_id === company.id, '只能管理自己发布的需求')
    check(['open', 'closed'].includes(input.status), '请检查需求状态')
    need.status = input.status
    return { ok: true }
  }
  if (action === 'addCase') {
    check(!client, '请用服务方身份添加案例')
    check(C.labelOf(C.RESULTS, input.result) && C.labelOf(C.INDUSTRIES, input.industry), '请选择项目行业和阶段')
    const record = { id: 'ca' + id, provider_id: profile.id, industry: input.industry, result: input.result,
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
    check(client === (action === 'inviteProvider'), '请检查当前身份')
    if (client) check(need.company_id === company.id, '请先选择自己的需求')
    const providerId = client ? input.providerId : profile.id
    check(room.providers.some(p => p.id === providerId), '服务方不存在')
    thread = room.convs.find(c => c.need_id === need.id && c.provider_id === providerId)
    if (!thread) {
      check(need.status === 'open', '该需求已结束')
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
  const push = (kind, content, payload = {}) => {
    thread.messages.push({ id: previous + 1, kind, mine: client, readBy: '', ts: now, text: content, payload })
    thread.updated_at = now
    thread.unread[other]++
    if (thread.stage === 'new') thread.stage = 'talking'
  }
  switch (action) {
    case 'direct': break
    case 'inviteProvider':
      if (!previous) {
        const onsiteText = !preview && pair.provider.provisions.indexOf('onsite') >= 0 ? '看到你支持到厂服务，方便约时间面谈吗？' : ''
        push('text', '想和你聊聊「' + need.title + '」，你有时间了解一下吗？' + onsiteText)
      }
      break
    case 'markRead':
      // 只确认页面已经显示的对方消息，并将已读状态同步回消息发送方。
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
    case 'send': push('text', text(input.text, 500, 1)); break
    case 'withCase':
    case 'sendCase': {
      check(!client && profile.cases.includes(input.caseId), '请选择自己的案例')
      const note = text(input.note, 120)
      push('case', note || '分享一个相关案例', { case_id: input.caseId, note })
      break
    }
    case 'trial':
      check(client, '请由企业发起邀请')
      check(!thread.messages.some(m => m.kind === 'trial' && m.payload.status === 'pending'), '已有待确认的邀请')
      check(!thread.messages.some(isActive), '请先完成或终止当前试做')
      push('trial', preview ? '约' + preview.label : '约样品试测', { samples: text(input.samples, 140, 1), date: text(input.date, 140) || '待定',
        criteria: text(input.criteria, 140, 1), status: 'pending' })
      break
    case 'answer': {
      const msg = thread.messages.find(m => m.id === input.msgId && m.kind === 'trial')
      check(!client && msg && msg.payload.status === 'pending' && typeof input.accept === 'boolean', '邀请已处理或不可操作')
      msg.payload.status = input.accept ? 'confirmed' : 'declined'
      if (input.accept) {
        thread.stage = 'sample'
        Object.assign(msg.payload, { phase: 'working', version: 0, round: 0 })
      }
      const invitation = preview ? preview.label : '样品试测'
      push('text', input.accept ? '已接受' + invitation + '邀请' : '已婉拒本次' + (preview ? invitation : '试测') + '邀请')
      break
    }
    case 'milestone': {
      const card = thread.messages.find(message => message.id === input.msgId && message.kind === 'trial')
      check(card && card.payload.status === 'confirmed', '请先确认邀请')
      const job = card.payload
      const step = Object.prototype.hasOwnProperty.call(steps, input.step) && steps[input.step]
      check(step && (step.role === role || step.role === 'either'), '当前身份不可执行此操作')
      check(job.version === input.version && step.from.includes(job.phase), '进度已变化，请刷新重试')
      const note = text(input.note, 240, 1)
      const rating = input.step === 'rate'
      if (rating) check(Number.isInteger(input.stars) && input.stars >= 1 && input.stars <= 5, '请选择 1 至 5 星')
      if (input.step === 'deliver') job.round++
      job.phase = step.next
      job.version++
      job.lastNote = note
      if (rating) job.stars = input.stars
      if (!rating) thread.stage = job.phase
      const score = rating ? ' · ' + input.stars + ' 星' : ''
      const round = job.round ? ' · 第 ' + job.round + ' 版' : ''
      push('text', '【试做 #' + card.id + round + '】' + step.label + score + '：' + note,
        { trialId: card.id, phase: job.phase, round: job.round, version: job.version })
      break
    }
    default: throw new Error('操作无效')
  }
  return { id: thread.id }
}

module.exports = { fresh, snapshot, apply }
