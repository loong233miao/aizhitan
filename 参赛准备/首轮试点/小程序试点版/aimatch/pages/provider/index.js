const live = require('../../utils/live.js')
const store = require('../../utils/store.js')

Page(live({
  data: {
    p: null,
    myNeeds: [],
    sheetShow: false,
    pickedId: ''
  },

  onLoad (q) {
    this.pid = q.id
  },

  onShow () {
    const p = store.getProvider(this.pid)
    if (!p) {
      wx.showToast({ title: '服务方不见了', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 800)
      return
    }
    this.setData({
      p,
      own: store.getMe().provider_id === p.id,
      myNeeds: store.myNeeds().filter(n => n.status !== 'closed')
    })
    wx.setNavigationBarTitle({ title: p.name })
  },

  onAddCase () {
    wx.navigateTo({ url: '/pages/me/case/index' })
  },

  onContact () {
    const myNeeds = this.data.myNeeds
    if (!myNeeds.length) {
      wx.showModal({
        title: '先发一条需求',
        content: '没有具体需求，对方没法判断能不能接。发一条再去聊。',
        confirmText: '去发需求',
        success: r => {
          if (r.confirm) wx.navigateTo({ url: '/pages/needs/publish/index' })
        }
      })
      return
    }
    this.setData({ sheetShow: true, pickedId: myNeeds[0].id })
  },

  closeSheet () {
    this.setData({ sheetShow: false })
  },

  noop () {},

  onPickNeed (e) {
    this.setData({ pickedId: e.currentTarget.dataset.id })
  },

  async onSend () {
    const r = await store.execute('inviteProvider', { needId: this.data.pickedId, providerId: this.pid })
    if (!r) return
    this.setData({ sheetShow: false })
    wx.navigateTo({ url: '/pages/chat/index?cid=' + r.id })
  }
}))
