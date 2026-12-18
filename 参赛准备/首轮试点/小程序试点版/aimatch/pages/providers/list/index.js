const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')
const C = require('../../../config/constants.js')
const search = require('../../../utils/search.js')
const nav = require('../../../utils/nav.js')

Page(live({
  data: {
    filters: C.PROVIDER_FILTERS,
    fkey: 'all',
    kw: '',
    queryHints: [],
    list: [],
    statusBarHeight: 20,
    navHeight: 44,
    navTotal: 64,
    navRightGap: 100
  },

  onLoad () {
    this.setData(nav.metrics())
  },

  async onPullDownRefresh () {
    await this.onShow()
    wx.stopPullDownRefresh()
  },

  onShow () {
    this.refresh()
  },

  refresh () {
    if (!this.data.ready) return
    let list = store.getProviders(this.data.fkey)
    const kw = (this.data.kw || '').trim()
    list = search.rank(kw, list, p => [
      p.name, p.role, p.org, p.city, p.exp, p.techLabels, p.sceneLabels,
      p.provisionLabels, p.cases.map(c => [c.title, c.what, c.mine, c.metric, c.proof, c.sceneLabels, c.techLabels])
    ])
    this.setData({
      list: list.map(provider => Object.assign({}, provider, { leadCase: search.leadCase(provider, kw, this.data.fkey) })),
      queryHints: search.describe(kw)
    })
  },

  onFilter (e) {
    this.setData({ fkey: e.currentTarget.dataset.k }, () => this.refresh())
  },

  onSearch (e) {
    this.setData({ kw: e.detail.value }, () => this.refresh())
  },

  onClear () {
    this.setData({ kw: '' }, () => this.refresh())
  },

  onIdentity () {
    wx.switchTab({ url: '/pages/me/index' })
  },

  onNearby () {
    wx.navigateTo({ url: '/pages/nearby/index' })
  },

  onOpen (e) {
    wx.navigateTo({ url: '/pages/provider/index?id=' + e.currentTarget.dataset.id })
  }
}))
