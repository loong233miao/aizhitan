const live = require('../../utils/live.js')
const store = require('../../utils/store.js')

Page(live({
  data: {
    messageNotice: null,
    p: null,
    myNeeds: [],
    sheetShow: false,
    pickedId: ''
  },

  onLoad (q) {
    this.pid = q.id
    this.preferredNeed = q.needId
    this.invite = q.invite === '1'
  },

  onShow () {
    const p = store.getProvider(this.pid)
    if (!p) {
      this.setData({ p: null })
      wx.showToast({ title: '暂时无法查看这份资料', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 800)
      return
    }
    this.setData({
      p,
      savedTalent: (store.getMe().savedTalents || []).includes(p.id),
      own: !this.data.isClient && store.getMe().provider_id === p.id,
      myNeeds: store.myNeeds().filter(n => n.status !== 'closed')
    })
    wx.setNavigationBarTitle({ title: p.team ? '团队主页' : '个人简历' })
    if (this.invite && this.data.isClient) {
      this.invite = false
      this.onContact()
    }
  },

  onEditResume () {
    if (this.data.own) wx.navigateTo({ url: '/pages/me/resume/index' })
  },

  onEducation () {
    if (this.data.own) wx.navigateTo({ url: '/pages/me/resume/index?section=education' })
  },

  async onSaveTalent () {
    if (!this.data.isClient || this.bookmarking) return
    this.bookmarking = true
    const result = await store.execute('toggleTalent', { providerId: this.pid })
    this.bookmarking = false
    if (result) this.setData({ savedTalent: result.saved })
  },

  onAddCase () {
    wx.navigateTo({ url: '/pages/me/case/index' })
  },

  onContact () {
    if (!this.data.isClient || !this.data.p) return
    const myNeeds = this.data.myNeeds
    if (!myNeeds.length) {
      wx.showModal({
        title: '先发一条需求',
        content: '邀请需要关联一条在招需求。发布后，回到「找人才」选择项目并发送邀请。',
        confirmText: '去发需求',
        success: r => {
          if (r.confirm) wx.navigateTo({ url: '/pages/needs/publish/index' })
        }
      })
      return
    }
    const selected = myNeeds.find(need => need.id === this.preferredNeed)
    this.setData({ sheetShow: true, pickedId: selected ? selected.id : myNeeds[0].id })
  },

  closeSheet () {
    this.setData({ sheetShow: false })
  },

  noop () {},

  onPickNeed (e) {
    this.setData({ pickedId: e.currentTarget.dataset.id })
  },

  async onSend () {
    if (this.sending || !this.data.sheetShow || !this.data.isClient || !this.data.pickedId) return
    this.sending = true
    try {
      const result = await store.execute('inviteProvider', { needId: this.data.pickedId, providerId: this.pid })
      if (!result) return
      this.setData({ sheetShow: false })
      wx.navigateTo({ url: '/pages/chat/index?cid=' + result.id })
    } finally {
      this.sending = false
    }
  }
}, true, { messageBanner: true }))
