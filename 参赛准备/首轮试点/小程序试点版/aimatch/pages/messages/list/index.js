const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')
const C = require('../../../config/constants.js')

Page(live({
  data: { list: [] },

  async onPullDownRefresh () {
    await this.onShow()
    wx.stopPullDownRefresh()
  },

  onShow () {
    const app = getApp()
    if (this.lastRole !== store.getMe().role) this.filter = ''
    this.lastRole = store.getMe().role
    if (app.focusNeed) {
      this.filter = app.focusNeed
      app.focusNeed = ''
    }
    const list = store.getConvs().filter(c => !this.filter || this.filter === c.need_id).map(c => Object.assign({}, c, {
      bg: C.avaColor((c.counterpart && c.counterpart.color) || 'blue')
    }))
    this.setData({ list, filter: this.filter || '' })
    if (app && app.syncBadge) app.syncBadge()
  },

  showAll () {
    this.filter = ''
    this.onShow()
  },

  onIdentity () {
    wx.switchTab({ url: '/pages/me/index' })
  },

  onOpen (e) {
    wx.navigateTo({ url: '/pages/chat/index?cid=' + e.currentTarget.dataset.id })
  }
}, true))
