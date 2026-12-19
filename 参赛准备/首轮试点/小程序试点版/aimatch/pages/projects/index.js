const live = require('../../utils/live.js')
const store = require('../../utils/store.js')
const { collectProjects } = require('../../utils/projects.js')

const groups = { all: '全部', mine: '待我处理', waiting: '等对方', done: '已结束' }

Page(live({
  data: { group: 'all', tabs: [], list: [], total: 0, todo: 0, expanded: '', history: [] },

  onShow () {
    const me = store.getMe()
    const owner = me.role + ':' + (this.data.isClient ? me.company_id : me.provider_id)
    const changed = this.owner !== owner
    this.owner = owner
    this.rows = collectProjects(store.getConvs(), this.data.isClient)
    this.display(changed ? 'all' : this.data.group, changed ? '' : this.data.expanded)
  },

  async onPullDownRefresh () {
    try { await this.onShow() } finally { wx.stopPullDownRefresh() }
  },

  display (group, key) {
    const counts = { all: this.rows.length, mine: 0, waiting: 0, done: 0 }
    for (const row of this.rows) counts[row.group]++
    const tabs = Object.keys(groups).map(value => ({ value, label: groups[value], count: counts[value] }))
    const selected = this.rows.filter(row => group === 'all' || row.group === group)
    const expanded = selected.find(row => row.key === key)
    const list = selected.map(({ history, ...card }) => ({ ...card, events: history.length }))
    this.setData({ group, tabs, list, total: counts.all, todo: counts.mine,
      expanded: expanded ? key : '', history: expanded ? expanded.history : [] })
  },

  selectGroup (event) {
    this.display(event.currentTarget.dataset.group, '')
  },

  toggleDetails (event) {
    const key = event.currentTarget.dataset.key
    this.display(this.data.group, this.data.expanded === key ? '' : key)
  },

  openCard (event) {
    const row = this.data.list.find(item => item.key === event.currentTarget.dataset.key)
    if (!row) return
    const delivery = event.currentTarget.dataset.delivery
    let suffix = ''
    if (delivery !== undefined) {
      const entry = this.data.history.find(item => item.id === Number(delivery) && (item.fileCount || item.hasPreview))
      if (row.key !== this.data.expanded || !entry) return
      suffix = '&deliveryId=' + entry.id
    }
    wx.navigateTo({ url: '/pages/chat/index?cid=' + encodeURIComponent(row.cid) + '&trialId=' + row.id + suffix })
  },

  openMessages () {
    wx.switchTab({ url: '/pages/messages/list/index' })
  }
}, true))
