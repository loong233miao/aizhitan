const store = require('./store.js')

function enterHome () {
  const app = getApp()
  app.matchNeed = ''
  app.focusNeed = ''
  app.tabRole = ''
  wx.reLaunch({ url: '/pages/needs/list/index' })
}

async function switchRole (page) {
  const { me, uploading, switching } = page.data
  if (!me || uploading || switching) return
  if (me.canSwitch !== true) {
    return wx.showToast({ title: me.canSwitch === false ? '账号受限，请联系平台复核' : '请先更新多人内测云函数', icon: 'none' })
  }
  const role = me.role === 'client' ? 'provider' : 'client'
  if (!me.hasOtherRole) return wx.navigateTo({ url: '/pages/welcome/index?create=' + role })
  page.setData({ switching: true })
  try {
    const confirmed = await new Promise(resolve => wx.showModal({
      title: role === 'client' ? '切换到企业方？' : '切换到求职者？',
      content: '将打开另一身份的首页。两份资料、收藏和聊天各自保留，切回后可继续使用。',
      confirmText: '切换', success: result => resolve(result.confirm), fail: () => resolve(false)
    }))
    if (!confirmed) return
    const result = await store.execute('switchRole', { role, owner: me.id, confirm: true, existing: true })
    if (result?.switched) enterHome()
  } finally { page.setData({ switching: false }) }
}

module.exports = { switchRole, enterHome }
