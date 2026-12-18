const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')

Page(live({
  data: { list: [], openCount: 0, openOnly: false },

  onLoad (query) {
    if (query.filter === 'open') {
      this.setData({ openOnly: true })
      wx.setNavigationBarTitle({ title: '在招需求' })
    }
  },

  onShow () {
    this.renderNeeds()
  },

  renderNeeds () {
    const all = store.myNeeds()
    const list = this.data.openOnly ? all.filter(need => need.isOpen) : all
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

  onEditTags (event) {
    wx.navigateTo({ url: '/pages/needs/publish/index?editTags=' + event.currentTarget.dataset.id })
  },

  onToggle (event) {
    return store.toggleNeed(this, event.currentTarget.dataset.id)
  }
}))
