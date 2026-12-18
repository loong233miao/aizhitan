const store = require('./utils/store.js')

App({
  // 未读数挂在「消息」tab 上
  syncBadge () {
    const role = store.getMe().role
    if (role !== this.tabRole && wx.setTabBarItem) {
      const client = role === 'client'
      const icon = client ? 'assets/tab-providers' : 'assets/tab-needs'
      this.tabRole = role
      wx.setTabBarItem({ index: 0, text: client ? '找人才' : '找项目', iconPath: icon + '.png',
        selectedIconPath: icon + '-on.png', fail: () => { this.tabRole = '' } })
    }
    const n = store.totalUnread()
    try {
      if (n > 0) {
        wx.setTabBarBadge({ index: 1, text: String(n) })
      } else {
        wx.removeTabBarBadge({ index: 1 })
      }
    } catch (e) {}
  }
})
