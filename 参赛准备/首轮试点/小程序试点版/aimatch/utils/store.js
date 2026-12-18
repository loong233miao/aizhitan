const C = require('../config/constants.js')
const { relativeTime, clockTime } = require('./format.js')
const backend = require('./backend.js')
const read = backend.read

/* ---------------- 需求 ---------------- */

function decorateNeed (n) {
  const fav = read().favorites || []
  const company = read().companies.find(item => item.id === n.company_id)
  return Object.assign({}, n, {
    industryLabel: C.labelOf(C.INDUSTRIES, n.industry),
    sceneLabels: C.labelsOf(C.SCENES, n.scenes),
    techLabels: C.labelsOf(C.TECHS, n.techs),
    provisionLabels: C.labelsOf(C.PROVISIONS, n.provisions),
    statusLabel: C.labelOf(C.NEED_STATUS, n.status),
    isOpen: n.status !== 'closed',
    isFav: fav.indexOf(n.id) >= 0,
    pubBg: C.avaColor(n.publisher.color),
    chatting: chattingCount(n.id),
    location: company ? company.location : null,
    onsiteMeeting: !!(company && company.onsiteMeeting),
    timeText: relativeTime(n.created_at)
  })
}

function chattingCount (needId) {
  return read().counts[needId] || 0
}

// opts: { industry, scenes, techs, provisions, kw, withClosed }
// 多选标签之间是 AND：勾了「印刷包装」+「可寄样品」，就只出同时满足的
function getNeeds (opts) {
  const o = opts || {}
  const list = read().needs.slice()
  let out = list

  if (!o.withClosed) out = out.filter(n => n.status !== 'closed')
  if (o.industry && o.industry !== 'all') out = out.filter(n => n.industry === o.industry)
  if (o.scenes && o.scenes.length) out = out.filter(n => o.scenes.every(v => (n.scenes || []).indexOf(v) >= 0))
  if (o.techs && o.techs.length) out = out.filter(n => o.techs.every(v => (n.techs || []).indexOf(v) >= 0))
  if (o.provisions && o.provisions.length) out = out.filter(n => o.provisions.every(v => (n.provisions || []).indexOf(v) >= 0))

  const kw = (o.kw || '').trim()
  if (kw) {
    out = out.filter(n => {
      const hay = [
        n.title, n.desc, n.company, n.city, n.code || '',
        C.labelsOf(C.SCENES, n.scenes).join(''),
        C.labelsOf(C.TECHS, n.techs).join(''),
        C.labelsOf(C.PROVISIONS, n.provisions).join('')
      ].join(' ')
      return hay.toLowerCase().indexOf(kw.toLowerCase()) >= 0
    })
  }

  return out.sort((a, b) => b.created_at - a.created_at).map(decorateNeed)
}

function myNeeds () {
  return read().needs
    .filter(n => n.is_mine)
    .sort((a, b) => b.created_at - a.created_at)
    .map(decorateNeed)
}

function getNeed (id) {
  const n = read().needs.find(i => i.id === id)
  return n ? decorateNeed(n) : null
}

/* ---------------- 企业 ---------------- */

function decorateCompany (co) {
  const needs = read().needs.filter(n => n.company_id === co.id && n.status !== 'closed')
  return Object.assign({}, co, {
    industryLabel: C.labelOf(C.INDUSTRIES, co.industry),
    pubBg: C.avaColor(co.publisher.color),
    locationVisible: !!co.locationVisible,
    openCount: needs.length,
    needs: needs
      .sort((a, b) => b.created_at - a.created_at)
      .map(decorateNeed)
  })
}

function getCompany (id) {
  const co = read().companies.find(i => i.id === id)
  return co ? decorateCompany(co) : null
}

function getCompanies (kw) {
  const k = (kw || '').trim()
  let list = read().companies.slice()
  if (k) {
    list = list.filter(co => {
      const hay = [co.name, co.city, co.intro, C.labelOf(C.INDUSTRIES, co.industry)].join(' ')
      return hay.indexOf(k) >= 0
    })
  }
  return list
    .map(decorateCompany)
    .filter(co => co.openCount > 0)
    .sort((a, b) => b.openCount - a.openCount)
}

/* ---------------- 服务方与案例 ---------------- */

function decorateCase (c) {
  const p = read().providers.find(i => i.id === c.provider_id)
  return Object.assign({}, c, {
    industryLabel: C.labelOf(C.INDUSTRIES, c.industry),
    sceneLabels: C.labelsOf(C.SCENES, c.scenes),
    resultLabel: C.labelOf(C.RESULTS, c.result),
    // 类名在这里拼好，wxml 里不做字符串拼接
    resultClass: 'badge--' + c.result,
    providerName: p ? p.name : '',
    providerRole: p ? p.role : ''
  })
}

function decorateProvider (p) {
  return Object.assign({}, p, {
    avaBg: C.avaColor(p.color),
    techLabels: C.labelsOf(C.TECHS, p.techs),
    sceneLabels: C.labelsOf(C.SCENES, p.scenes),
    provisionLabels: C.labelsOf(C.PROVISIONS, p.provisions).map(label => label === '需到厂' ? '可上门' : label),
    locationVisible: !!p.locationVisible,
    canVisit: (p.provisions || []).indexOf('onsite') >= 0,
    caseCount: (p.cases || []).length,
    cases: (p.cases || []).map(id => {
      const c = read().cases.find(i => i.id === id)
      return c ? decorateCase(c) : null
    }).filter(Boolean)
  })
}

function getProviders (filterKey) {
  let list = read().providers.slice()
  if (filterKey && filterKey !== 'all') {
    if (filterKey === 'visible') list = list.filter(p => p.visible)
    else list = list.filter(p => (p.techs || []).indexOf(filterKey) >= 0)
  }
  return list.map(decorateProvider)
}

function getProvider (id) {
  const p = read().providers.find(i => i.id === id)
  return p ? decorateProvider(p) : null
}

function getCase (id) {
  const c = read().cases.find(i => i.id === id)
  return c ? decorateCase(c) : null
}

function getCasesByProvider (providerId) {
  return read().cases.filter(c => c.provider_id === providerId).map(decorateCase)
}

/* ---------------- 收藏 ---------------- */

function favNeeds () {
  const d = read()
  return d.favorites
    .map(id => d.needs.find(n => n.id === id))
    .filter(Boolean)
    .map(decorateNeed)
}

/* ---------------- 会话 ---------------- */

const phaseNames = { working: '待交付', submitted: '待验收', revision: '待修改', accepted: '已验收', rated: '已评价', stopped: '已终止' }

function decorateMsg (m) {
  const out = Object.assign({}, m, { timeText: clockTime(m.ts) })
  if (m.kind === 'case' && m.payload) {
    const c = read().cases.find(i => i.id === m.payload.case_id)
    out.caseInfo = c ? decorateCase(c) : null
  }
  if (m.kind === 'trial' && m.payload) {
    out.trial = Object.assign({}, m.payload, {
      statusLabel: { pending: '待对方确认', confirmed: '已确认', declined: '已婉拒' }[m.payload.status] || '',
      phaseLabel: phaseNames[m.payload.phase] || ''
    })
  }
  return out
}

function decorateConv (c) {
  const need = read().needs.find(n => n.id === c.need_id)
  const last = c.messages.length ? c.messages[c.messages.length - 1] : null
  const latest = c.messages.slice().reverse().find(message => message.kind === 'trial' && message.payload.status !== 'declined')
  let lastText = '还没有消息'
  if (last) {
    if (last.kind === 'case') {
      const cs = read().cases.find(i => i.id === last.payload.case_id)
      lastText = '[案例] ' + (cs ? cs.title : '')
    } else if (last.kind === 'trial') {
      const preview = C.previewFor(need)
      lastText = (preview ? '[' + preview.label + '邀请] ' : '[试测邀请] ') + last.payload.samples
    } else {
      lastText = last.text
    }
    if (last.mine) lastText = '我：' + lastText
  }
  return Object.assign({}, c, {
    lastText,
    phaseLabel: latest && (phaseNames[latest.payload.phase] || (latest.payload.status === 'pending' ? '待确认' : '')),
    timeText: relativeTime(c.updated_at),
    needTitle: need ? need.title : '需求已结束',
    needCode: need ? need.code : '',
    needBudget: need ? need.budget : ''
  })
}

function getConvs () {
  return read().convs
    .slice()
    .sort((a, b) => b.updated_at - a.updated_at)
    .map(decorateConv)
}

function getConv (id) {
  const c = read().convs.find(i => i.id === id)
  if (!c) return null
  const need = read().needs.find(n => n.id === c.need_id)
  const out = decorateConv(c)
  out.messages = c.messages.map(decorateMsg)
  out.need = need ? decorateNeed(need) : null
  return out
}

function totalUnread () {
  return read().convs.reduce((s, c) => s + (c.unread || 0), 0)
}

/* ---------------- 我的 ---------------- */

function getMe () {
  return read().me
}

function stats () {
  const d = read()
  return {
    myNeeds: d.needs.filter(n => n.is_mine && n.status !== 'closed').length,
    talking: d.convs.length,
    sample: d.convs.filter(c => c.messages.some(m => m.kind === 'trial' && m.payload.status === 'confirmed')).length,
    favs: (d.favorites || []).length
  }
}

module.exports = {
  init: backend.init, online: backend.online, sync: backend.sync, execute: backend.execute,
  getMe, getNeeds, getNeed, myNeeds, getCompany, getCompanies, getProviders,
  getProvider, getCase, getCasesByProvider, favNeeds, getConvs, getConv, totalUnread, stats
}
