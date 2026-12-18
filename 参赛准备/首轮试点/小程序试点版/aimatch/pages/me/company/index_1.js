const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')
const C = require('../../../config/constants.js')

Page(live({
  data: {
    name: '',
    industry: '',
    city: '',
    size: '',
    intro: '',
    industries: C.INDUSTRIES,
    sizes: ['20 人以下', '20-50 人', '50-100 人', '100-500 人', '500 人以上'],
    verified: false
  },

  onShow () {
    const co = store.getCompany(store.getMe().company_id)
    if (!co) return
    this.setData({
      name: co.name,
      industry: co.industry,
      city: co.city,
      size: co.size,
      intro: co.intro,
      verified: co.verified
    })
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
  onIndustry (e) {
    this.setData({ industry: e.currentTarget.dataset.v })
  },
  onSize (e) {
    this.setData({ size: e.currentTarget.dataset.v })
  },

  async onSave () {
    if (!(this.data.name || '').trim()) {
      wx.showToast({ title: '填一下企业名称', icon: 'none' })
      return
    }
    const updated = await store.execute('updateCompany', {
      name: this.data.name.trim(),
      industry: this.data.industry,
      city: (this.data.city || '').trim(),
      size: this.data.size,
      intro: (this.data.intro || '').trim()
    })
    if (!updated) return
    wx.showToast({ title: '已保存', icon: 'success' })
    setTimeout(() => wx.navigateBack(), 600)
  }
}))
