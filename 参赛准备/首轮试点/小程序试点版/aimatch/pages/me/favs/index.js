const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')

Page(live({
  data: { list: [] },

  onShow () {
    this.setData({ list: store.favNeeds() })
  },

  onOpen (e) {
    wx.navigateTo({ url: '/pages/needs/detail/index?id=' + e.currentTarget.dataset.id })
  },

  async onRemove (e) {
    const r = await store.execute('toggleFav', { needId: e.currentTarget.dataset.id })
    if (!r) return
    this.setData({ list: store.favNeeds() })
  },

  onBrowse () {
    wx.switchTab({ url: '/pages/needs/list/index' })
  }
}))
