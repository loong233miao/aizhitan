const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')
const C = require('../../../config/constants.js')
const { collectProjects } = require('../../../utils/projects.js')

function followUp (thread, isClient) {
  const messages = thread.messages || []
  for (const message of messages.slice().reverse()) {
    const payload = message.payload || {}
    if (message.kind === 'contact' && !message.mine && payload.status === 'pending') return '待确认交换'
    if (message.kind !== 'trial') continue
    if (!isClient && payload.status === 'pending' && !message.mine) return '待确认邀约'
    if (!isClient && ['working', 'revision'].includes(payload.phase)) return payload.phase === 'working' ? '待交付' : '待修改'
    if (isClient && payload.phase === 'submitted') return '待验收'
    if (isClient && payload.phase === 'accepted') return '待评价'
  }
  return messages.length && !messages[messages.length - 1].mine ? '待回复' : ''
}

Page(live({
  data: { list: [], unreadOnly: false, followOnly: false, followCount: 0, query: '', projects: [], filterTitle: '', unreadCount: 0 },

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
      this.setData({ query: '', followOnly: false })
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
    const projects = Array.from(new Map(all.map(conv => [conv.need_id, { id: conv.need_id, title: conv.needTitle }])).values())
    const selected = projects.find(item => item.id === this.filter)
    const query = this.data.query.trim().toLowerCase()
    const current = all.filter(conv => !selected || conv.need_id === selected.id).filter(conv => !query ||
      [conv.counterpart.name, conv.needTitle, conv.needCode, conv.lastText].some(value => String(value || '').toLowerCase().includes(query)))
      .map(conv => ({ ...conv, follow: followUp(conv, this.data.isClient), bg: C.avaColor(conv.counterpart.color || 'blue') }))
    const list = current.filter(conv => (!this.unreadOnly || conv.unread > 0) && (!this.data.followOnly || conv.follow))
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
    this.setData({ query: event.detail.value }, () => this.refresh())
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
    this.setData({ query: '', followOnly: false })
    this.filter = ''
    this.unreadOnly = false
    this.refresh()
  },

  onIdentity () {
    wx.switchTab({ url: '/pages/me/index' })
  },

  onOpen (e) {
    wx.navigateTo({ url: '/pages/chat/index?cid=' + e.currentTarget.dataset.id })
  }
}, true))
