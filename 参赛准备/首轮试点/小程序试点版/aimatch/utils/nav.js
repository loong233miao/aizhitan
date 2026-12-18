// 自定义导航栏的尺寸。用胶囊按钮反推导航高度，避免不同机型对不齐。
function metrics () {
  let statusBarHeight = 20
  let navHeight = 44
  let navRightGap = 100

  try {
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    if (info && typeof info.statusBarHeight === 'number') statusBarHeight = info.statusBarHeight
    if (info && info.windowWidth) navRightGap = Math.round(info.windowWidth * 0.28)
  } catch (e) {}

  try {
    const rect = wx.getMenuButtonBoundingClientRect()
    if (rect && rect.height > 0 && rect.top > 0) {
      navHeight = (rect.top - statusBarHeight) * 2 + rect.height
      try {
        const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
        if (info && info.windowWidth) {
          navRightGap = info.windowWidth - rect.left + 8
        }
      } catch (e) {}
    }
  } catch (e) {}

  return {
    statusBarHeight,
    navHeight,
    navTotal: statusBarHeight + navHeight,
    navRightGap
  }
}

module.exports = { metrics }
