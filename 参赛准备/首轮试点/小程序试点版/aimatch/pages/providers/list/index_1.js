const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')
const C = require('../../../config/constants.js')
const nav = require('../../../utils/nav.js')

Page(live({
  data: {
    filters: C.PROVIDER_FILTERS,
    fkey: 'all',
    kw: '',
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
    if (kw) {
      list = list.filter(p => {
        const hay = [p.name, p.role, p.org, p.exp, p.cases.map(c => [c.title, c.what, c.mine].join(' ')).join(' '), p.techLabels.join(''), p.sceneLabels.join('')].join(' ')
        return hay.toLowerCase().indexOf(kw.toLowerCase()) >= 0
      })
    }
    // 卡片只露第一条案例，判断「做没做过这个活」够用了
    this.setData({
      list: list.map(p => Object.assign({}, p, { leadCase: p.cases[0] || null }))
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

  onOpen (e) {
    wx.navigateTo({ url: '/pages/provider/index?id=' + e.currentTarget.dataset.id })
  }
}))
