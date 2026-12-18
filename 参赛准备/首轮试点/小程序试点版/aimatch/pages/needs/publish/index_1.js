const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')
const C = require('../../../config/constants.js')

function toggle (list, value) {
  const out = list.map(i => ({ value: i.value, label: i.label, on: i.value === value ? !i.on : i.on }))
  return out
}

Page(live({
  data: {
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
