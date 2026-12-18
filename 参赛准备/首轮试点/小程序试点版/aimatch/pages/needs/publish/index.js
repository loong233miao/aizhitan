const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')
const C = require('../../../config/constants.js')

const templates = [
  { scene: 'support', label: '智能客服试答', tech: 'rag', title: '用十个问题试做售后客服',
    desc: '只使用公开规则和虚构问题，不接真实客户。请先回答 8 个常见问题并标明依据，遇到 2 个资料不足的问题时转人工。按题复核错答、出处和转人工情况，另报正式接入与维护费用。' },
  { scene: 'video', label: 'AI 视频制作', tech: 'aigc_video', title: '制作一条产品介绍短视频',
    desc: '提供已授权的产品图片和介绍。先看 15 秒竖屏样片，确认风格后交付 30 秒成片。请说明报价、修改次数和商用授权范围，字幕需与产品信息一致。' },
  { scene: 'web', label: 'AI 网页制作', tech: 'web_dev', title: '制作一个产品展示网页',
    desc: '提供产品图片、文案和联系方式。先看首页预览，再交付手机和电脑都能正常浏览的网页及源码。请确认咨询按钮可用，说明修改次数、域名和部署费用。' }
]

function toggle (list, value) {
  const out = list.map(i => ({ value: i.value, label: i.label, on: i.value === value ? !i.on : i.on }))
  return out
}

Page(live({
  data: {
    templates,
    title: '',
    desc: '',
    descLen: 0,
    budget: '',
    industry: '',
    scene: '',
    start: '',
    techList: C.TECHS.map(t => ({ value: t.value, label: t.label, on: false })),
    provList: C.PROVISIONS.map(t => ({ value: t.value, label: t.label, on: false })),
    budgetList: C.BUDGETS,
    industries: C.INDUSTRIES,
    sceneList: C.SCENES,
    startList: C.STARTS,
    submitting: false
  },

  applyTemplate (event) {
    const template = templates.find(item => item.scene === event.currentTarget.dataset.scene)
    if (!template || this.data.submitting) return
    const fill = () => this.setData({
      title: template.title, desc: template.desc, descLen: template.desc.length,
      scene: template.scene, industry: this.data.industry || 'business',
      techList: this.data.techList.map(item => ({ ...item, on: item.value === template.tech })),
      provList: this.data.provList.map(item => ({ ...item, on: item.value === 'remote' }))
    })
    if (!this.data.title && !this.data.desc && !this.data.scene && !this.data.techList.some(item => item.on) && !this.data.provList.some(item => item.on)) return fill()
    wx.showModal({ title: '使用需求模板？', content: '会替换标题、描述、业务场景、技术和交付条件。保留行业、预算和时间。', success: result => { if (result.confirm) fill() } })
  },

  onTitle (e) {
    this.setData({ title: e.detail.value })
  },

  onDesc (e) {
    const v = e.detail.value
    this.setData({ desc: v, descLen: v.length })
  },

  onBudget (e) {
    this.setData({ budget: e.currentTarget.dataset.v })
  },

  onIndustry (e) {
    this.setData({ industry: e.currentTarget.dataset.v })
  },

  onScene (e) {
    this.setData({ scene: e.currentTarget.dataset.v })
  },

  onStart (e) {
    this.setData({ start: e.currentTarget.dataset.v })
  },

  onTech (e) {
    this.setData({ techList: toggle(this.data.techList, e.currentTarget.dataset.v) })
  },

  onProv (e) {
    this.setData({ provList: toggle(this.data.provList, e.currentTarget.dataset.v) })
  },

  warn (msg) {
    wx.showToast({ title: msg, icon: 'none' })
  },

  async onSubmit () {
    if (this.data.submitting) return

    const title = (this.data.title || '').trim()
    const desc = (this.data.desc || '').trim()

    if (title.length < 6) return this.warn('标题至少 6 个字')
    if (!this.data.industry) return this.warn('选一个行业')
    if (!this.data.scene) return this.warn('选一个业务场景')
    if (!this.data.budget) return this.warn('选一个预算范围')
    if (desc.length < 20) return this.warn('描述至少 20 个字')
    if (!this.data.start) return this.warn('选一个期望启动时间')

    this.setData({ submitting: true })
    const result = await store.execute('addNeed', {
      title,
      budget: this.data.budget,
      industry: this.data.industry,
      scenes: [this.data.scene],
      techs: this.data.techList.filter(t => t.on).map(t => t.value),
      provisions: this.data.provList.filter(t => t.on).map(t => t.value),
      desc,
      start: this.data.start
    })

    if (!result) return this.setData({ submitting: false })
    wx.showToast({ title: '已发布', icon: 'success' })
    setTimeout(() => {
      this.setData({ submitting: false })
      wx.redirectTo({ url: '/pages/needs/detail/index?id=' + result.id })
    }, 700)
  }
}))
