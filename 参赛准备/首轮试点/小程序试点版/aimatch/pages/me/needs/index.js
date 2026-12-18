const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')

Page(live({
  data: { list: [], openCount: 0 },

  onShow () {
    const list = store.myNeeds()
    this.setData({
      list,
      openCount: list.filter(n => n.isOpen).length
    })
  },

  onOpen (e) {
    wx.navigateTo({ url: '/pages/needs/detail/index?id=' + e.currentTarget.dataset.id })
  },

  onPublish () {
    wx.navigateTo({ url: '/pages/needs/publish/index' })
  },

  onToggle (e) {
    const id = e.currentTarget.dataset.id
    const st = e.currentTarget.dataset.st
    const closing = st !== 'closed'
    wx.showModal({
      title: closing ? '结束招募' : '重新开放',
      content: closing
        ? '这条需求会从列表里下架，已有的沟通还能继续。'
        : '这条需求会重新出现在需求列表里。',
      confirmText: closing ? '结束' : '开放',
      success: async r => {
        if (!r.confirm) return
        const result = await store.execute('setNeedStatus', { needId: id, status: closing ? 'closed' : 'open' })
        if (!result) return
        this.onShow()
        wx.showToast({ title: closing ? '已结束' : '已开放', icon: 'none' })
      }
    })
  }
}))
