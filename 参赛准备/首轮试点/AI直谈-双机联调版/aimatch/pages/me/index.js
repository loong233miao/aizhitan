const live = require('../../utils/live.js')
const store = require('../../utils/store.js')
const C = require('../../config/constants.js')
const nav = require('../../utils/nav.js')
const { saveAvatar, selectedAvatar } = require('../../utils/avatar.js')

Page(live({
  data: {
    me: null,
    uploading: false,
    failedAvatar: '',
    meBg: '',
    isClient: true,
    roleLabel: '',
    navTotal: 64,
    unread: 0,
    stats: { myNeeds: 0, talking: 0, sample: 0, favs: 0 }
  },

  onLoad () {
    this.setData({ navTotal: nav.metrics().navTotal })
  },

  onShow () {
    const me = store.getMe()
    if (store.online && !this.cleaning) {
      this.cleaning = true
      require('../../utils/chat-media.js').retryCleanup().finally(() => { this.cleaning = false })
    }
    const isClient = me.role !== 'provider'
    const profile = isClient ? store.getCompany(me.company_id) : store.getProvider(me.provider_id)
    this.setData({
      me,
      meBg: C.avaColor(me.color),
      isClient,
      roleLabel: isClient ? '企业方' : '求职者',
      creditText: (profile.badges || []).length ? profile.badges.join(' · ') : '查看认证',
      completed: profile.completed || 0,
      contactCount: Object.values(me.contactSummary || {}).filter(Boolean).length,
      meetingLabel: isClient ? (profile.onsiteMeeting ? '可到厂面谈' : '暂不面谈') : profile.canVisit ? '可上门' : '暂不上门',
      orgName: isClient ? [profile.city, profile.example && '示例企业'].filter(Boolean).join(' · ') : profile.pilot ? '' : profile.role,
      casesCount: isClient ? 0 : profile.caseCount,
      unread: store.totalUnread(),
      resumeSaved: !isClient && !!profile.resumeSaved,
      stats: store.stats()
    })
  },

  async onSwitchRole (e) {
    const role = e.currentTarget.dataset.v
    if (role === this.data.me.role) return
    if (store.online || !await store.execute('switchRole', { role })) return
    getApp().matchNeed = ''
    getApp().focusNeed = ''
    await this.onShow()
    wx.switchTab({ url: '/pages/needs/list/index' })
    wx.showToast({
      title: role === 'provider' ? '已切到求职者视角' : '已切到企业方视角',
      icon: 'none'
    })
  },

  async onAvatar (event) {
    if (!store.online || this.data.uploading) return
    const path = selectedAvatar(event)
    if (path) await this.updateAvatar(path)
  },

  async updateAvatar (path) {
    if (this.data.uploading) return
    this.setData({ uploading: true })
    try {
      const saved = path ? await saveAvatar(path) : await store.execute('setAvatar', { remove: true })
      if (saved) {
        this.setData({ me: store.getMe(), failedAvatar: '' })
        wx.showToast({ title: path ? '头像已保存' : '已恢复默认头像', icon: 'success' })
      }
    } finally {
      this.setData({ uploading: false })
    }
  },

  onAvatarError (event) {
    if (event.detail.id === this.data.me.avatar) this.setData({ failedAvatar: event.detail.id })
  },

  onRemoveAvatar () {
    if (!store.online || this.data.uploading || !this.data.me.avatar) return
    wx.showModal({ title: '恢复默认头像？', content: '将使用名称首字作为头像。', success: async result => {
      if (result.confirm) await this.updateAvatar('')
    } })
  },

  onProfile () {
    if (this.data.isClient) this.onCompany()
    else this.onResume()
  },

  onResume () {
    if (!this.data.isClient) wx.navigateTo({ url: '/pages/me/resume/index' })
  },

  onIntent () {
    if (!this.data.isClient) wx.navigateTo({ url: '/pages/me/resume/index?section=intent' })
  },

  onHome () {
    wx.switchTab({ url: '/pages/needs/list/index' })
  },

  onOpenNeeds () {
    wx.navigateTo({ url: '/pages/me/needs/index?filter=open' })
  },

  onCompanyPreview () {
    wx.navigateTo({ url: '/pages/company/index?id=' + this.data.me.company_id })
  },

  onPermission () {
    wx.openSetting({})
  },

  onTrust () {
    wx.navigateTo({ url: '/pages/me/trust/index' })
  },

  onHelp () {
    wx.showModal({
      title: this.data.isClient ? '如何联系人才？' : '如何联系企业？',
      content: this.data.isClient
        ? '先发布需求，再从「找人才」里选择合适的人，点击「邀请沟通」。在「需求管理」中可以撤销或重新发布，原有聊天会保留。'
        : '点击「在线简历」填写方向与技能，通过「添加案例」补充项目经历。在「找项目」中选中需求即可联系企业，收藏的项目可随时回看。',
      showCancel: false
    })
  },

  onMyNeeds () {
    wx.navigateTo({ url: '/pages/me/needs/index' })
  },

  onFavs () {
    wx.navigateTo({ url: '/pages/me/favs/index' })
  },

  onMessages () {
    wx.switchTab({ url: '/pages/messages/list/index' })
  },

  onCompany () {
    wx.navigateTo({ url: '/pages/me/company/index' })
  },

  onLocation () {
    wx.navigateTo({ url: '/pages/me/location/index' })
  },

  onContact () {
    wx.navigateTo({ url: '/pages/me/contact/index' })
  },

  onNearby () {
    wx.navigateTo({ url: '/pages/nearby/index' })
  },

  onAddCase () {
    wx.navigateTo({ url: '/pages/me/case/index' })
  },

  onMyCases () {
    wx.navigateTo({ url: '/pages/provider/index?id=' + this.data.me.provider_id })
  },

  onPublish () {
    wx.navigateTo({ url: '/pages/needs/publish/index' })
  },

  onAbout () {
    if (store.online) return wx.showModal({ title: 'AI直谈 · 体验版', content: '当前身份与微信账号绑定。点击头像更换图片，点击名称编辑资料。消息和聊天每 5 秒同步一次。', showCancel: false })
    wx.showModal({
      title: 'AI直谈',
      content: '本机演示。重置后，本机新增的需求、收藏、案例和对话将清空。',
      confirmText: '重置数据',
      cancelText: '关闭',
      success: async res => {
        if (!res.confirm) return
        if (!await store.execute('reset')) return
        this.onShow()
        wx.showToast({ title: '已重置', icon: 'success' })
      }
    })
  }
}, true))
