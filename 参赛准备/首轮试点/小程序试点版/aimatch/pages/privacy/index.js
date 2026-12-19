const store = require('../../utils/store.js')
const { personalized, setPersonalized } = require('../../utils/preferences.js')
const { draftKey, readDraft } = require('../../utils/proposal.js')
const { workspaceKey } = require('../../utils/workspace.js')

Page({
  data: { signedIn: false, client: false, ranked: false, hasDraft: false, restricted: false, grants: 0 },

  onLoad (options = {}) {
    this.publicOnly = options.public === '1'
  },

  onShow () {
    if (this.publicOnly) return
    const me = store.getMe()
    if (!me?.role) return
    const client = me.role === 'client'
    this.setData({ signedIn: true, client, ranked: personalized(me), hasDraft: client && !!readDraft(me.company_id),
      restricted: !!me.resumePrivate, grants: me.resumeGrants?.length || 0 })
  },

  onRanking (event) {
    if (!this.data.signedIn) return
    const ranked = event.detail.value === true
    try {
      setPersonalized(store.getMe(), ranked)
      this.setData({ ranked })
    } catch {
      this.setData({ ranked: !ranked })
      wx.showToast({ title: '未保存，请检查本机存储', icon: 'none' })
    }
  },

  onRemoveDraft () {
    if (!this.data.hasDraft) return
    const company = store.getMe().company_id
    wx.showModal({ title: '删除本机需求草稿？', content: '只清除这家企业在本机保存的草稿，已发布的需求不受影响。', confirmText: '删除草稿',
      success: choice => {
        if (!choice.confirm || store.getMe().company_id !== company) return
        try {
          wx.removeStorageSync(draftKey(company))
          this.setData({ hasDraft: false })
        } catch { wx.showToast({ title: '草稿未删除，请重试', icon: 'none' }) }
      } })
  },

  onPermissions () { wx.openSetting({}) },

  clearWorkspace () {
    if (!this.data.signedIn) return
    const key = workspaceKey(store.getMe())
    wx.showModal({ title: '清除本机沟通记录？', content: '删除当前身份的聊天草稿、置顶、跟进标记与备注。已发送的消息、收藏和项目进度不受影响。', confirmText: '清除',
      success: result => {
        if (!result.confirm || workspaceKey(store.getMe()) !== key) return
        try {
          wx.removeStorageSync(key)
          wx.showToast({ title: '已清除', icon: 'success' })
        } catch { wx.showToast({ title: '清除失败，请重试', icon: 'none' }) }
      } })
  },

  onOfficial () {
    const unavailable = () => wx.showToast({ title: '微信指引暂不可用，请查看下方说明', icon: 'none' })
    if (!wx.openPrivacyContract) return unavailable()
    wx.openPrivacyContract({ fail: unavailable })
  }
})
