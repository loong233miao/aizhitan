const live = require('../../utils/live.js')
const store = require('../../utils/store.js')
const { collectProjects } = require('../../utils/projects.js')
const { evidence, issues } = require('../../utils/cooperation.js')

const groups = { all: '全部', mine: '待我处理', waiting: '等对方', done: '已结束' }

Page(live({
  data: { group: 'all', tabs: [], list: [], total: 0, todo: 0, expanded: '', history: [], issues, claim: null },

  onShow () {
    const me = store.getMe()
    const owner = me.role + ':' + (this.data.isClient ? me.company_id : me.provider_id)
    const changed = this.owner !== owner
    this.owner = owner
    if (changed) this.setData({ claim: null, detail: '', issue: '', submitting: false })
    this.rows = collectProjects(store.getConvs(), this.data.isClient)
    const pending = (me.reports || []).filter(item => item.trialId && ['pending', 'handling'].includes(item.status))
    for (const row of this.rows) row.claimPending = pending.some(item => item.cid === row.cid && item.trialId === row.id)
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

  openClaim (event) {
    const row = this.rows.find(item => item.key === event.currentTarget.dataset.key)
    if (!row?.canDispute || row.claimPending || this.data.submitting) return
    const thread = store.getConv(row.cid)
    const summary = thread && evidence(thread, row.id)
    if (!summary) return wx.showToast({ title: '请刷新履约记录', icon: 'none' })
    this.setData({ claim: { title: row.title, target: row.cid, msgId: row.id, evidence: summary }, issue: '', detail: '' })
  },

  closeClaim () {
    if (!this.data.submitting) this.setData({ claim: null, issue: '', detail: '' })
  },

  chooseIssue (event) {
    if (!this.data.submitting) this.setData({ issue: issues[Number(event.detail.value)] })
  },

  editClaim (event) {
    if (!this.data.submitting) this.setData({ detail: event.detail.value })
  },

  async submitClaim () {
    const { claim, issue, detail, submitting } = this.data
    if (!claim || submitting) return
    if (!issue || detail.trim().length < 4) return wx.showToast({ title: '请选择事项并填写至少 4 字说明', icon: 'none' })
    const owner = this.owner
    const thread = store.getConv(claim.target)
    if (!thread || evidence(thread, claim.msgId) !== claim.evidence) {
      return wx.showToast({ title: '进度已变，请关闭后重新核对', icon: 'none' })
    }
    this.setData({ submitting: true })
    try {
      const saved = await store.execute('report', { kind: 'chat', target: claim.target, category: '履约申诉',
        issue, msgId: claim.msgId, evidence: claim.evidence, consent: true, detail: detail.trim() })
      if (!saved || owner !== this.owner) return
      this.setData({ claim: null, issue: '', detail: '' })
      await this.onShow()
      wx.showModal({ title: store.online ? '申诉已提交' : '已保存到本机演示', showCancel: false,
        content: '在「我的 → 认证与信用」查看记录。提交不会自动暂停项目、退款或处罚对方。内测期间不承诺处理时限。' })
    } finally { this.setData({ submitting: false }) }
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
