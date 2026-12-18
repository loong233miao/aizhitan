const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')
const C = require('../../../config/constants.js')
const search = require('../../../utils/search.js')
const nav = require('../../../utils/nav.js')

const PANEL_GROUPS = C.TAG_GROUPS.filter(g => g.key !== 'industry')

function buildGroups (sel) {
  return PANEL_GROUPS.map(g => ({
    key: g.key,
    label: g.label,
    list: g.list.map(i => ({
      value: i.value,
      label: i.label,
      on: (sel[g.key] || []).indexOf(i.value) >= 0
    }))
  }))
}

function buildSelChips (sel) {
  const out = []
  PANEL_GROUPS.forEach(g => {
    (sel[g.key] || []).forEach(v => {
      out.push({ group: g.key, value: v, label: C.labelOf(g.list, v) })
    })
  })
  return out
}

Page(live({
  data: {
    filters: C.NEED_FILTERS,
    fkey: 'all',
    kw: '',
    sel: { scenes: [], techs: [], provisions: [] },
    draft: { scenes: [], techs: [], provisions: [] },
    groups: [],
    selChips: [],
    selCount: 0,
      queryHints: [],
    sheetShow: false,
    list: [],
    statusBarHeight: 20,
    navHeight: 44,
    navTotal: 64,
    navRightGap: 100
  },

  onLoad () {
    this.setData(Object.assign({ groups: buildGroups(this.data.sel) }, nav.metrics()))
  },

  async onPullDownRefresh () {
    await this.onShow()
    wx.stopPullDownRefresh()
  },

  onShow () {
    this.refresh()
  },

  refresh () {
    if (!this.data.ready) return
    const s = this.data.sel
    const list = store.getNeeds({
      industry: this.data.fkey,
      scenes: s.scenes,
      techs: s.techs,
      provisions: s.provisions,
      kw: ''
    })
    const ranked = search.rank(this.data.kw, list, n => [
      n.title, n.desc, n.company, n.city, n.code,
      n.industryLabel, n.sceneLabels, n.techLabels, n.provisionLabels,
      n.provides && n.provides.map(item => item.k + ' ' + item.v)
    ])
    this.setData({ list: ranked, queryHints: search.describe(this.data.kw) })
  },

  onFilter (e) {
    this.setData({ fkey: e.currentTarget.dataset.k }, () => this.refresh())
  },

  onSearch (e) {
    this.setData({ kw: e.detail.value }, () => this.refresh())
  },

  onClear () {
    this.setData({ kw: '' }, () => this.refresh())
  },

  onIdentity () {
    wx.switchTab({ url: '/pages/me/index' })
  },

  onOpen (e) {
    wx.navigateTo({ url: '/pages/needs/detail/index?id=' + e.currentTarget.dataset.id })
  },

  onCompany (e) {
    wx.navigateTo({ url: '/pages/company/index?id=' + e.currentTarget.dataset.cid })
  },

  async onFav (e) {
    const r = await store.execute('toggleFav', { needId: e.currentTarget.dataset.id })
    if (!r) return
    wx.showToast({ title: r.fav ? '已收藏' : '已取消收藏', icon: 'none' })
    this.refresh()
  },

  onPublish () {
    wx.navigateTo({ url: '/pages/needs/publish/index' })
  },

  /* ---------- 标签筛选弹层 ---------- */

  openSheet () {
    const draft = {
      scenes: this.data.sel.scenes.slice(),
      techs: this.data.sel.techs.slice(),
      provisions: this.data.sel.provisions.slice()
    }
    this.setData({ sheetShow: true, draft, groups: buildGroups(draft) })
  },

  closeSheet () {
    this.setData({ sheetShow: false })
  },

  noop () {},

  onPick (e) {
    const { g, v } = e.currentTarget.dataset
    const draft = this.data.draft
    const arr = (draft[g] || []).slice()
    const i = arr.indexOf(v)
    if (i >= 0) arr.splice(i, 1)
    else arr.push(v)
    draft[g] = arr
    this.setData({ draft, groups: buildGroups(draft) })
  },

  onResetDraft () {
    const draft = { scenes: [], techs: [], provisions: [] }
    this.setData({ draft, groups: buildGroups(draft) })
  },

  onApply () {
    const sel = this.data.draft
    this.setData({
      sel,
      selChips: buildSelChips(sel),
      selCount: sel.scenes.length + sel.techs.length + sel.provisions.length,
      sheetShow: false
    }, () => this.refresh())
  },

  onRemoveSel (e) {
    const { g, v } = e.currentTarget.dataset
    const sel = this.data.sel
    sel[g] = (sel[g] || []).filter(x => x !== v)
    this.setData({
      sel,
      selChips: buildSelChips(sel),
      selCount: sel.scenes.length + sel.techs.length + sel.provisions.length
    }, () => this.refresh())
  }
}))
