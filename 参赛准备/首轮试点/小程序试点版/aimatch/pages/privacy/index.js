const store = require('../../utils/store.js')
const { personalized, setPersonalized, preferenceKey } = require('../../utils/preferences.js')
const { PRIVACY_VERSION } = require('../../config/constants.js')
const { draftKey, readDraft } = require('../../utils/proposal.js')
const { workspaceKey } = require('../../utils/workspace.js')

Page({
  data: { signedIn: false, client: false, ranked: false, hasDraft: false, restricted: false, grants: 0,
    online: store.online, policy: PRIVACY_VERSION, busy: false, requests: [] },

  onLoad (options = {}) {
    this.publicOnly = options.public === '1'
  },

  onShow () {
    if (this.publicOnly) return
    const me = store.getMe()
    if (!me?.role) return
    const client = me.role === 'client'
    this.identity = workspaceKey(me)
    const requests = (me.reports || []).filter(item => item.privacy)
    this.setData({ signedIn: true, client, ranked: personalized(me), hasDraft: client && !!readDraft(me.company_id),
      accountName: me.name, closeReason: me.closeReason || '', requests,
      pending: requests.some(item => ['pending', 'handling'].includes(item.status)),
      confirmed: me.consent?.version === PRIVACY_VERSION,
      receipt: me.consent ? `${me.consent.version} · ${new Date(me.consent.at + 28800000).toISOString().slice(0, 16).replace('T', ' ')}（北京时间）` : '',
      restricted: !!me.resumePrivate, grants: me.resumeGrants?.length || 0 })
  },

  async onPullDownRefresh () {
    try {
      if (!this.publicOnly && !this.data.busy) {
        const view = await store.sync()
        if (view.registrationRequired) return wx.reLaunch({ url: '/pages/welcome/index?register=1' })
        this.onShow()
      }
    } catch { wx.showToast({ title: '刷新失败，请稍后重试', icon: 'none' }) } finally { wx.stopPullDownRefresh() }
  },

  requestHelp () {
    if (this.data.pending || this.data.busy || !this.data.online) return
    const itemList = ['更正资料', '删除个人资料', '退出内测并注销']
    wx.showActionSheet({ itemList, success: choice => this.manage('requestExit', itemList[choice.tapIndex]) })
  },

  onManage (event) { return this.manage(event.currentTarget.dataset.action) },

  async manage (action, reason) {
    const me = store.getMe()
    if (!this.data.signedIn || this.publicOnly || this.data.busy || !me?.role || workspaceKey(me) !== this.identity) return
    if (!this.data.online && action !== 'clearPrivate') return
    const closing = action === 'closeAccount'
    if (closing && this.data.closeReason) return
    const options = {
      acceptPolicy: ['确认当前协议？', '我已阅读并同意内测试用协议与隐私说明 ' + PRIVACY_VERSION + '，保存本次确认时间。'],
      clearPrivate: ['清除私密资料？', '清除头像、电话、微信号、邮箱和附近坐标，停止联系方式共享。企业移除公开地址，求职者收回简历授权并关闭接单。保留城市、资料正文、聊天及项目。不可恢复。'],
      requestExit: [reason, '仅向平台提交当前账号和申请事项。不会立即注销、删除或暂停项目。内测期间请同时通过邀请渠道联系负责人。'],
      closeAccount: ['永久注销当前账号', '']
    }
    const spec = options[action]
    if (!Array.isArray(spec) || !spec[0]) return
    const revision = store.revision()
    const owner = me.role === 'client' ? me.company_id : me.provider_id
    this.setData({ busy: true })
    try {
      const decide = fields => new Promise(resolve => wx.showModal({ ...fields, success: resolve, fail: () => resolve({ confirm: false }) }))
      if (closing) {
        const check = await decide({ title: '注销测试账号？', content: '当前账号：' + me.name + '。将永久删除该测试账号、云端档案、头像、联系方式和当前设备的跟进记录及草稿。其他设备的缓存需自行清理。不可恢复。', confirmText: '继续注销', confirmColor: '#b33f35' })
        if (!check.confirm) return
      }
      const result = await decide({ title: spec[0], content: spec[1], editable: closing, placeholderText: '输入“确认注销”',
        confirmText: closing ? '注销' : '确认', confirmColor: closing || action === 'clearPrivate' ? '#b33f35' : '#008780' })
      if (!result.confirm || !store.getMe()?.role || workspaceKey(me) !== workspaceKey(store.getMe())) return
      if (closing && result.content !== '确认注销') return wx.showToast({ title: '确认文字不符，未注销', icon: 'none' })
      const input = { owner, revision, confirm: true }
      if (action === 'acceptPolicy') input.policy = PRIVACY_VERSION
      if (closing) input.phrase = result.content
      if (reason) input.reason = reason
      const saved = await store.execute(action, input)
      if (!saved) {
        if (this.data.online) {
          const current = await store.sync().catch(() => null)
          if (current?.registrationRequired) return wx.reLaunch({ url: '/pages/welcome/index?register=1' })
          if (current?.me) this.onShow()
        }
        return
      }
      if (saved.closed) {
        const keys = [workspaceKey(me), preferenceKey(me), workspaceKey(me) + ':pendingPdf']
        if (me.role === 'client') keys.push(draftKey(owner))
        let failed = false
        for (const key of keys) {
          try { wx.removeStorageSync(key) } catch { failed = true }
        }
        return wx.showModal({ title: '测试账号已注销', showCancel: false, content: failed ? '本机缓存未完全清除，请在微信中清理。' : '云端账号已移除。请清理其他设备上的缓存。',
          complete: () => wx.reLaunch({ url: '/pages/welcome/index?register=1' }) })
      }
      this.onShow()
      wx.showToast({ title: saved.requested ? '申请已提交' : saved.cleared ? '私密资料已清除' : '已记录确认', icon: 'success' })
    } finally { this.setData({ busy: false }) }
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
