const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')
const C = require('../../../config/constants.js')
const search = require('../../../utils/search.js')
const nav = require('../../../utils/nav.js')
const talent = require('../../providers/list/index.js')
const { personalized } = require('../../../utils/preferences.js')

const PANEL_GROUPS = [...C.TERM_GROUPS, ...C.TAG_GROUPS.filter(group => ['techs', 'provisions'].includes(group.key))]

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
  ...talent.methods,
  data: {
    messageNotice: null,
    ...talent.data,
    filters: [],
    rankedByProfile: true,
    fkey: 'all',
    kw: '',
    sel: { techs: [], provisions: [] },
    draft: { techs: [], provisions: [] },
    groups: [],
    selChips: [],
    selCount: 0,
    queryHints: [],
    shortcuts: C.PROVISIONS.filter(option => ['remote', 'onsite'].includes(option.value)),
    hasFilters: false,
    draftTitle: '',
    homeRole: '',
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
    const role = store.getMe().role
    if (this.data.homeRole !== role) {
      this.setData({ homeRole: role, filters: this.data.isClient ? C.PROVIDER_FILTERS : C.NEED_FILTERS,
        fkey: 'all', kw: '', kind: 'all', list: [], queryHints: [], sel: { techs: [], provisions: [] },
        selCount: 0, selChips: [], sheetShow: false, selectedId: '', projects: [], draftTitle: '' })
    }
    const app = getApp()
    if (this.data.isClient && app.matchNeed) {
      this.setData({ selectedId: app.matchNeed, kind: 'all', kw: '', fkey: 'all' })
      app.matchNeed = ''
    }
    this.refresh()
  },

  refresh () {
    if (!this.data.ready) return
    if (this.data.isClient) return this.refreshTalent()
    const s = this.data.sel
    const list = store.getNeeds({
      category: this.data.fkey,
      ...s,
      kw: ''
    })
    const ranked = search.rank(this.data.kw, list.filter(need => !need.communicationPaused), n => [
      n.title, n.desc, n.company, n.companyInfo, n.city, n.code, n.termLabels,
      n.categoryLabel, n.industryLabel, n.sceneLabels, n.techLabels, n.provisionLabels,
      n.provides && n.provides.map(item => item.k + ' ' + item.v)
    ])
    const chatting = new Set(store.getConvs().map(conv => conv.need_id))
    const rankedByProfile = personalized(store.getMe())
    const profile = rankedByProfile && store.getProvider(store.getMe().provider_id)
    const results = search.suggestions(ranked, profile ? [profile] : [], 'provider', !!this.data.kw.trim())
    this.setData({
      rankedByProfile,
      list: results.map(({ item: need, match }) => ({ ...need, contacted: chatting.has(need.id), summary: (need.desc || '').slice(0, 96),
        reason: match ? match.reason : '', check: match ? match.check : '' })),
      queryHints: search.describe(this.data.kw).filter(label => !C.SCENES.concat(C.INDUSTRIES).some(item => item.label === label)),
      hasFilters: this.data.fkey !== 'all' || !!this.data.kw.trim() || this.data.selCount > 0,
      shortcuts: this.data.shortcuts.map(option => ({ ...option, on: s.provisions.includes(option.value) }))
    })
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

  onNearby () {
    wx.navigateTo({ url: '/pages/nearby/index' })
  },

  onOpen (e) {
    const path = this.data.isClient ? '/pages/provider/index?id=' : '/pages/needs/detail/index?id='
    wx.navigateTo({ url: path + e.currentTarget.dataset.id })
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
    if (this.data.isClient) wx.navigateTo({ url: '/pages/needs/publish/index' })
  },

  onResume () {
    if (!this.data.isClient) wx.navigateTo({ url: '/pages/me/resume/index' })
  },

  async onChat (event) {
    if (!this.data.ready || this.data.isClient || this.opening) return
    this.opening = true
    try {
      const result = await store.execute('direct', { needId: event.currentTarget.dataset.id })
      if (result) wx.navigateTo({ url: '/pages/chat/index?cid=' + result.id })
    } finally {
      this.opening = false
    }
  },

  clearFilters () {
    const sel = { techs: [], provisions: [] }
    this.setData({ kw: '', fkey: 'all', sel, selCount: 0, selChips: [] }, () => this.refresh())
  },

  toggleShortcut (event) {
    const value = event.currentTarget.dataset.v
    const selected = this.data.sel.provisions
    this.applySelection({ ...this.data.sel, provisions: selected.includes(value) ? selected.filter(item => item !== value) : selected.concat(value) })
  },

  openSheet () {
    // 直接关掉弹层要能放弃这轮选择，点确定后才更新列表。
    const draft = { ...this.data.sel }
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
    const draft = { techs: [], provisions: [] }
    this.setData({ draft, groups: buildGroups(draft) })
  },

  onApply () {
    this.applySelection(this.data.draft)
  },

  visibleChips (sel) {
    const chips = buildSelChips(sel)
    return chips.filter(chip => !this.data.shortcuts.some(option => option.value === chip.value))
  },

  applySelection (sel) {
    this.setData({
      sel,
      selChips: this.visibleChips(sel),
      selCount: buildSelChips(sel).length,
      sheetShow: false
    }, () => this.refresh())
  },

  onRemoveSel (e) {
    const { g, v } = e.currentTarget.dataset
    this.applySelection({ ...this.data.sel, [g]: this.data.sel[g].filter(item => item !== v) })
  }
}, true, { messageBanner: true }))
