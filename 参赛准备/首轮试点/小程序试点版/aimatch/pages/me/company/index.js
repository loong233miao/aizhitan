const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')
const { FINANCING } = require('../../../config/constants.js')

Page(live({
  data: {
    name: '',
    city: '',
    size: '',
    financing: '',
    stages: FINANCING,
    intro: '',
    sizes: ['20 人以下', '20-50 人', '50-100 人', '100-500 人', '500 人以上'],
    verified: false
  },

  onShow () {
    if (!this.data.isClient) return wx.navigateBack()
    const summary = store.getMe().contactSummary || {}
    this.setData({ contactCount: Object.values(summary).filter(Boolean).length })
    if (this.initialized) return
    const co = store.getCompany(store.getMe().company_id)
    if (!co) return
    this.initialized = true
    this.setData({
      name: co.name,
      city: co.city,
      size: co.size,
      financing: co.financing || '',
      intro: co.intro,
      verified: co.verified
    })
  },

  onContact () {
    wx.navigateTo({ url: '/pages/me/contact/index' })
  },

  onName (e) {
    this.setData({ name: e.detail.value })
  },
  onCity (e) {
    this.setData({ city: e.detail.value })
  },
  onIntro (e) {
    this.setData({ intro: e.detail.value })
  },
  onSize (e) {
    const value = e.currentTarget.dataset.v
    this.setData({ size: value === this.data.size ? '' : value })
  },
  onFinancing (event) {
    const value = event.currentTarget.dataset.v
    this.setData({ financing: value === this.data.financing ? '' : value })
  },

  async onSave () {
    if (!(this.data.name || '').trim()) {
      wx.showToast({ title: '填一下企业名称', icon: 'none' })
      return
    }
    const updated = await store.execute('updateCompany', {
      name: this.data.name.trim(),
      city: (this.data.city || '').trim(),
      size: this.data.size,
      financing: this.data.financing,
      intro: (this.data.intro || '').trim()
    })
    if (!updated) return
    wx.showToast({ title: '已保存', icon: 'success' })
    setTimeout(() => wx.navigateBack(), 600)
  }
}))
