const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')
const C = require('../../../config/constants.js')
const { collectProjects } = require('../../../utils/projects.js')
const { clockTime } = require('../../../utils/format.js')
const { readWorkspace, saveEntry } = require('../../../utils/workspace.js')
const { canReview } = require('../../../utils/trust.js')

const kinds = [
  { key: 'all', label: '全部记录' }, { key: 'image', label: '图片' }, { key: 'file', label: 'PDF' },
  { key: 'trial', label: '试做邀请' }, { key: 'delivery', label: '交付成果' }
]

function normalized (value) {
  return String(value || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
}

function searchable (message) {
  const { kind, payload = {}, text } = message
  if (kind === 'attachment' && ['file', 'image'].includes(payload.type)) return { kind: payload.type, text: payload.name }
  if (kind === 'trial') {
    const plan = payload.agreement
    const fields = plan ? [plan.project, ...plan.stages.flatMap(stage => [stage.samples, stage.criteria, stage.date]), payload.date]
      : [payload.samples, payload.criteria, payload.date]
    return { kind, text: fields.filter(Boolean).join(' · ') }
  }
  if (kind === 'case') {
    const example = store.getCase(payload.case_id)
    return { kind, text: example ? [example.title, payload.note].filter(Boolean).join(' · ') : text }
  }
  if (!kind || kind === 'text') return { kind: payload.phase === 'submitted' && payload.trialId ? 'delivery' : 'text', text }
  return null
}

function searchThread (thread, query, kind, limit) {
  const header = !query || [thread.counterpart.name, thread.needTitle, thread.needCode].some(value => normalized(value).includes(query))
  const matches = []
  let count = 0
  if (query || kind !== 'all') {
    for (let index = thread.messages.length - 1; index >= 0; index--) {
      const message = thread.messages[index]
      const entry = searchable(message)
      if (!entry || !entry.text || (kind !== 'all' && entry.kind !== kind)) continue
      const text = entry.text.replace(/\s+/g, ' ').trim()
      const position = normalized(text).indexOf(query)
      if (position < 0 && !(kind !== 'all' && header)) continue
      count++
      if (matches.length >= limit) continue
      const start = Math.max(0, Math.min(position - 15, text.length - 90))
      const snippet = (start ? '…' : '') + text.slice(start, start + 90) + (text.length > start + 90 ? '…' : '')
      const date = new Date(message.ts)
      const label = kinds.find(item => item.key === entry.kind)?.label || (entry.kind === 'case' ? '案例' : '消息')
      matches.push({ id: message.id, text: snippet, mine: message.mine,
        label: entry.kind === 'delivery' && message.payload.round ? `${label} · 第 ${message.payload.round} 版` : label,
        time: message.ts ? `${date.getMonth() + 1}月${date.getDate()}日 ${clockTime(message.ts)}` : '' })
    }
  }
  if (!count && (kind !== 'all' || (!header && !normalized(thread.lastText).includes(query)))) return null
  const { id, need_id, needTitle, needBudget, withdrawn, unread, counterpart, timeText, phaseLabel } = thread
  return { id, need_id, needTitle, needBudget, withdrawn, unread, counterpart, timeText, phaseLabel,
    lastText: count ? '' : thread.lastText, matches, matchCount: count }
}

function followUp (thread, isClient) {
  if (thread.blocked) return ''
  const messages = thread.messages || []
  for (const message of messages.slice().reverse()) {
    const payload = message.payload || {}
    if (message.kind === 'contact' && !message.mine && payload.status === 'pending') return '待确认交换'
    if (message.kind !== 'trial') continue
    if (payload.extension && payload.extension.role !== (isClient ? 'client' : 'provider')) return '待确认延期'
    if (!isClient && payload.status === 'pending' && !message.mine) return '待确认邀约'
    if (!isClient && ['working', 'revision'].includes(payload.phase)) return payload.phase === 'working' ? '待交付' : '待修改'
    if (isClient && payload.phase === 'submitted') return '待验收'
    if (canReview(payload, isClient ? 'client' : 'provider')) return '待评价'
  }
  const last = messages[messages.length - 1]
  return last && !last.mine && !last.payload?.recalled ? '待回复' : ''
}

Page(live({
  data: { list: [], unreadOnly: false, followOnly: false, followCount: 0, query: '', kinds, kind: 'all', projects: [], filterTitle: '', unreadCount: 0 },

  async onPullDownRefresh () {
    await this.onShow()
    wx.stopPullDownRefresh()
  },

  onShow () {
    const app = getApp()
    const me = store.getMe()
    const owner = me.role + ':' + (me.role === 'client' ? me.company_id : me.provider_id)
    if (this.owner !== owner || app.focusNeed) {
      this.filter = ''
      this.unreadOnly = false
      this.limits = new Map()
      this.setData({ query: '', kind: 'all', followOnly: false })
    }
    this.owner = owner
    if (app.focusNeed) {
      this.filter = app.focusNeed
      this.unreadOnly = false
      app.focusNeed = ''
    }
    this.refresh()
  },

  refresh () {
    const all = store.getConvs()
    const trials = collectProjects(all, this.data.isClient)
    const due = new Map(trials.filter(row => row.due?.urgent).map(row => [row.cid, row.due.label]))
    const local = readWorkspace(store.getMe())
    const projects = Array.from(new Map(all.map(conv => [conv.need_id, { id: conv.need_id, title: conv.needTitle }])).values())
    const selected = projects.find(item => item.id === this.filter)
    const query = normalized(this.data.query)
    const current = []
    for (const conv of all) {
      if (selected && conv.need_id !== selected.id) continue
      const row = searchThread(conv, query, this.data.kind, this.limits?.get(conv.id) || 3)
      if (!row) continue
      const state = local[conv.id] || {}
      row.pinned = state.pinned || 0
      row.hasDraft = !!state.draft && !conv.blocked
      row.due = due.get(conv.id) || ''
      row.blocked = conv.blocked
      row.follow = followUp(conv, this.data.isClient)
      row.bg = C.avaColor(conv.counterpart.color || 'blue')
      current.push(row)
    }
    const list = current.filter(conv => (!this.unreadOnly || conv.unread > 0) && (!this.data.followOnly || conv.follow))
      .sort((first, second) => second.pinned - first.pinned)
    this.setData({ list, trialCount: trials.length, trialTodo: trials.filter(row => row.group === 'mine').length,
      projects: [{ id: '', title: '全部项目' }, ...projects], filterTitle: selected ? selected.title : '',
      followCount: current.filter(item => item.follow).length,
      unreadOnly: !!this.unreadOnly, unreadCount: current.reduce((total, conv) => total + conv.unread, 0) })
  },

  onUnread () {
    this.setData({ followOnly: false })
    this.unreadOnly = !this.unreadOnly
    this.refresh()
  },

  onQuery (event) {
    this.updateSearch({ query: event.detail.value })
  },

  clearQuery () {
    this.updateSearch({ query: '' })
  },

  onKind (event) {
    const { kind } = event.currentTarget.dataset
    if (!kinds.some(item => item.key === kind)) return
    this.updateSearch({ kind })
  },

  updateSearch (patch) {
    this.limits = new Map()
    this.setData(patch)
    this.refresh()
  },

  moreMatches (event) {
    const row = this.data.list.find(item => item.id === event.currentTarget.dataset.id)
    if (!row || row.matchCount <= row.matches.length) return
    this.limits.set(row.id, row.matches.length + 10)
    this.refresh()
  },

  onFollow () {
    this.unreadOnly = false
    this.setData({ followOnly: !this.data.followOnly }, () => this.refresh())
  },

  onProject (event) {
    this.filter = this.data.projects[Number(event.detail.value)].id
    this.unreadOnly = false
    this.refresh()
  },

  showAll () {
    this.limits = new Map()
    this.setData({ query: '', kind: 'all', followOnly: false })
    this.filter = ''
    this.unreadOnly = false
    this.refresh()
  },

  onIdentity () {
    wx.switchTab({ url: '/pages/me/index' })
  },

  togglePin (event) {
    const row = this.data.list.find(item => item.id === event.currentTarget.dataset.id)
    if (row && saveEntry(store.getMe(), row.id, { pinned: row.pinned ? 0 : Date.now() })) this.refresh()
  },

  onOpen (event) {
    const { id, message } = event.currentTarget.dataset
    const row = this.data.list.find(item => item.id === id)
    if (!row || (message !== undefined && !row.matches.some(item => item.id === Number(message)))) return
    const suffix = message === undefined ? '' : '&messageId=' + Number(message)
    wx.navigateTo({ url: '/pages/chat/index?cid=' + encodeURIComponent(id) + suffix })
  }
}, true))
