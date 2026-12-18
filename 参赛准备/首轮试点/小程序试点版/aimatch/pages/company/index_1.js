const live = require('../../utils/live.js')
const store = require('../../utils/store.js')

Page(live({
  data: { co: null },

  onLoad (q) {
    this.cid = q.id
  },

  onShow () {
    const co = store.getCompany(this.cid)
    if (!co) {
      wx.showToast({ title: '企业不存在', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 800)
      return
    }
    this.setData({ co })
    wx.setNavigationBarTitle({ title: co.name })
  },

  onNeed (e) {
    wx.navigateTo({ url: '/pages/needs/detail/index?id=' + e.currentTarget.dataset.id })
  }
}))
