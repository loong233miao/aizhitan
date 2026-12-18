const store = require('./utils/store.js')

App({
  // 未读数挂在「消息」tab 上
  syncBadge () {
    const n = store.totalUnread()
    try {
      if (n > 0) {
        wx.setTabBarBadge({ index: 2, text: String(n) })
      } else {
        wx.removeTabBarBadge({ index: 2 })
      }
    } catch (e) {}
  }
})
