const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')
const { FINANCING, INDUSTRIES } = require('../../../config/constants.js')

Page(live({
  data: {
    name: '',
    city: '',
    industry: '', industries: INDUSTRIES, publicSite: null, saving: false,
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
    const co = store.getCompany(store.getMe().company_id)
    if (!co) return
    if (this.initialized) return this.setData({ verified: co.verified })
    this.initialized = true
    this.originalCity = co.city || ''
    this.originalName = co.name
    this.setData({
      name: co.name,
      city: co.city,
      industry: co.industry || '',
      publicSite: co.publicSite || null,
      size: co.size,
      financing: co.financing || '',
      intro: co.intro,
      verified: co.verified
    })
  },

  onContact () {
    wx.navigateTo({ url: '/pages/me/contact/index' })
  },

  onTrust () {
    wx.navigateTo({ url: '/pages/me/trust/index' })
  },

  onIndustry (event) {
    const value = event.currentTarget.dataset.value
    this.setData({ industry: this.data.industry === value ? '' : value })
  },

  onChooseSite () {
    if (this.data.saving) return
    wx.chooseLocation({
      success: ({ name, address, latitude, longitude }) => {
        if (!address) return wx.showToast({ title: '请选取有详细地址的地点', icon: 'none' })
        const site = { name: name || '企业办公地点', address, latitude, longitude }
        wx.showModal({ title: '确认公开企业地址？',
          content: site.name + '\n' + address + '\n保存后，能查看企业主页的人可看到详细地址并导航。请勿选择私人住址。',
          confirmText: '确认选用', confirmColor: '#008780', success: choice => {
            if (!choice.confirm) return
            this.siteChanged = true
            this.setData({ publicSite: site })
          } })
      },
      fail: error => {
        if (!/cancel/i.test(error.errMsg || '')) wx.showToast({ title: '选址失败，请检查微信定位权限', icon: 'none' })
      }
    })
  },

  onRemoveSite () {
    if (this.data.saving) return
    this.siteChanged = true
    this.setData({ publicSite: null })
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
    if (this.data.saving) return
    if (!(this.data.name || '').trim()) {
      wx.showToast({ title: '填一下企业名称', icon: 'none' })
      return
    }
    const name = this.data.name.trim()
    const city = (this.data.city || '').trim()
    const site = this.data.publicSite
    if (site && !this.siteChanged && (name !== this.originalName || city !== this.originalCity)) {
      return wx.showModal({ title: '请重新确认企业地址', content: '企业名称或城市有变化，请重新选址或移除原地址后再保存。', showCancel: false })
    }
    this.setData({ saving: true })
    const updated = await store.execute('updateCompany', {
      name, city, industry: this.data.industry,
      ...(this.siteChanged ? { publicSite: site, publishSite: !!site } : {}),
      size: this.data.size,
      financing: this.data.financing,
      intro: (this.data.intro || '').trim()
    })
    if (!updated) return this.setData({ saving: false })
    const saved = store.getCompany(store.getMe().company_id)
    const actual = saved.publicSite || null
    if ((this.siteChanged && ['name', 'address', 'latitude', 'longitude'].some(key => (actual && actual[key]) !== (site && site[key]))) ||
      (saved.industry || '') !== this.data.industry) {
      this.setData({ saving: false })
      return wx.showModal({ title: '部分资料未保存', content: '请更新 aimatch 云函数，再重新保存企业地址和行业。', showCancel: false })
    }
    wx.showToast({ title: '已保存', icon: 'success' })
    setTimeout(() => wx.navigateBack(), 600)
  }
}))
