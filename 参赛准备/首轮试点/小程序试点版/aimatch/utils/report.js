const store = require('./store.js')

module.exports = function report (kind, target) {
  const categories = ['虚假信息', '诱导转账', '骚扰或广告', '侵犯隐私', '其他问题']
  wx.showActionSheet({ itemList: categories, success: choice => {
    const category = categories[choice.tapIndex]
    wx.showModal({ title: '举报 · ' + category, editable: true, confirmText: '提交举报', confirmColor: '#a94235',
      placeholderText: '说明具体情况（4–200字），请勿填写隐私信息',
      success: async result => {
        if (!result.confirm) return
        const saved = await store.execute('report', { kind, target, category, detail: result.content })
        if (saved) wx.showModal({ title: store.online ? '举报已提交' : '已保存到本机演示', showCancel: false,
          content: '可在「我的 → 认证与信用」查看进度。不会自动提交聊天记录或附件。' })
      } })
  } })
}
