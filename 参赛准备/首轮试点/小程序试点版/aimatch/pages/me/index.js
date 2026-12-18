const live = require('../../utils/live.js')
const store = require('../../utils/store.js')
const C = require('../../config/constants.js')

Page(live({
  data: {
    me: null,
    meBg: '',
    isClient: true,
    roleLabel: '',
    orgName: '',
    stats: { myNeeds: 0, talking: 0, sample: 0, favs: 0 }
  },

  onShow () {
    const me = store.getMe()
    const p = store.getProvider(me.provider_id)
    const isClient = me.role !== 'provider'
    const co = store.getCompany(me.company_id)
    this.setData({
      me,
      meBg: C.avaColor(me.color),
      isClient,
      roleLabel: isClient ? '企业方' : '服务方',
      orgName: isClient ? (co ? co.name : me.company) : (p ? p.role : ''),
      casesCount: p ? p.caseCount : 0,
      stats: store.stats()
    })
  },

  async onSwitchRole (e) {
    const role = e.currentTarget.dataset.v
    if (role === this.data.me.role) return
    if (store.online || !await store.execute('switchRole', { role })) return
    this.onShow()
    wx.showToast({
      title: role === 'provider' ? '已切到服务方视角' : '已切到企业方视角',
      icon: 'none'
    })
  },

  onMyNeeds () {
    wx.navigateTo({ url: '/pages/me/needs/index' })
  },

  onFavs () {
    wx.navigateTo({ url: '/pages/me/favs/index' })
  },

  onMessages () {
    wx.switchTab({ url: '/pages/messages/list/index' })
  },

  onCompany () {
    wx.navigateTo({ url: '/pages/me/company/index' })
  },

  onLocation () {
    wx.navigateTo({ url: '/pages/me/location/index' })
  },

  onNearby () {
    wx.navigateTo({ url: '/pages/nearby/index' })
  },

  onAddCase () {
    wx.navigateTo({ url: '/pages/me/case/index' })
  },

  onMyCases () {
    wx.navigateTo({ url: '/pages/provider/index?id=' + this.data.me.provider_id })
  },

  onPublish () {
    wx.navigateTo({ url: '/pages/needs/publish/index' })
  },

  onAbout () {
    if (store.online) return wx.showModal({ title: 'AI直谈 · 双机联调', content: '当前身份由微信账号决定，消息页和聊天页每 5 秒同步一次。', showCancel: false })
    wx.showModal({
      title: 'AI直谈',
      content: '本机演示。重置后，本机新增的需求、收藏、案例和对话将清空。',
      confirmText: '重置数据',
      cancelText: '关闭',
      success: async res => {
        if (!res.confirm) return
        if (!await store.execute('reset')) return
        this.onShow()
        wx.showToast({ title: '已重置', icon: 'success' })
      }
    })
  }
}))
