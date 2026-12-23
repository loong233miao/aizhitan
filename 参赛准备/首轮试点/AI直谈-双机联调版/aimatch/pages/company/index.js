const live = require('../../utils/live.js')
const store = require('../../utils/store.js')

Page(live({
  data: { co: null, own: false, messageNotice: null },

  onLoad (q) {
    this.cid = q.id
  },

  onShow () {
    const co = store.getCompany(this.cid)
    if (!co) {
      this.setData({ co: null })
      wx.showToast({ title: '企业不存在', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 800)
      return
    }
    const me = store.getMe()
    this.setData({ co, own: me.role === 'client' && me.company_id === co.id })
    wx.setNavigationBarTitle({ title: '企业资质与位置' })
  },

  onMap () {
    const company = store.getCompany(this.cid)
    const site = company && company.publicSite
    if (!site) return wx.showToast({ title: '企业未公开地址', icon: 'none' })
    wx.openLocation({ name: site.name, address: site.address, latitude: site.latitude, longitude: site.longitude, scale: 16,
      fail: error => {
        if (!/cancel/i.test(error.errMsg || '')) wx.showToast({ title: '暂时无法打开地图', icon: 'none' })
      } })
  },

  onEdit () {
    if (this.data.own) wx.navigateTo({ url: '/pages/me/company/index' })
  },

  onTrust () {
    if (this.data.own) wx.navigateTo({ url: '/pages/me/trust/index' })
  },

  onNeed (e) {
    wx.navigateTo({ url: '/pages/needs/detail/index?id=' + e.currentTarget.dataset.id })
  }
}, true, { messageBanner: true }))
