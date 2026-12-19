const store = require('../../../utils/store.js')
const C = require('../../../config/constants.js')
const search = require('../../../utils/search.js')
const { readDraft } = require('../../../utils/proposal.js')
const { personalized } = require('../../../utils/preferences.js')

const data = {
  kind: 'all', projects: [], selectedId: '', selectedTitle: '', projectIndex: 0,
  kinds: [{ key: 'all', label: '全部' }, { key: 'person', label: '个人' }, { key: 'team', label: '团队' }, { key: 'saved', label: '收藏' }]
}

const methods = {
  refreshTalent () {
    let list = store.getProviders(this.data.fkey).filter(person => !person.communicationPaused)
    const bookmarks = store.getMe().savedTalents || []
    if (this.data.kind === 'saved') list = list.filter(person => bookmarks.includes(person.id))
    else if (this.data.kind !== 'all') list = list.filter(person => person.team === (this.data.kind === 'team'))
    const kw = (this.data.kw || '').trim()
    list = search.rank(kw, list, p => [
      p.name, p.role, p.org, p.city, p.education, p.exp, p.techLabels, p.sceneLabels,
      p.provisionLabels, p.cases.map(c => [c.title, c.what, c.mine, c.metric, c.proof, c.sceneLabels, c.techLabels])
    ])
    const saved = readDraft(store.getMe().company_id)
    const conversations = store.getConvs()
    const current = store.myNeeds().filter(need => need.isOpen)
    const selected = current.find(need => need.id === this.data.selectedId)
    const rankedByProfile = personalized(store.getMe())
    const ranked = search.suggestions(list, selected ? [selected] : !kw && rankedByProfile ? current : [], 'client', !!kw)
    const candidates = ranked.map(({ item: provider, match: best }) => {
      const thread = conversations.find(conv => !conv.withdrawn && conv.provider_id === provider.id && (!selected || selected.id === conv.need_id))
      const match = selected ? best || search.talentMatch(provider, selected) : null
      const leadCase = match ? match.leadCase : (!kw && best?.leadCase) || search.leadCase(provider, kw, this.data.fkey)
      const suggestion = !selected && !kw && best ? { title: best.title, reason: best.reason, check: best.check } : null
      return { ...provider, leadCase, match, suggestion, bookmarked: bookmarks.includes(provider.id), chatId: thread ? thread.id : '',
        skills: provider.techLabels.slice(0, 4), summary: leadCase ? leadCase.mine || leadCase.what : provider.exp }
    })
    const matchCount = selected ? candidates.filter(item => item.match.points > 0).length : 0
    this.setData({
      matchCount,
      rankedByProfile,
      draftTitle: saved ? saved.title || '未命名需求' : '',
      list: candidates, queryHints: search.describe(kw).filter(label => !C.SCENES.concat(C.INDUSTRIES).some(item => item.label === label)),
      projects: [{ id: '', title: '全部在招需求' }, ...current.map(need => ({ id: need.id, title: need.title }))],
      projectIndex: selected ? current.indexOf(selected) + 1 : 0,
      selectedId: selected ? selected.id : '', selectedTitle: selected ? selected.title : '全部在招需求'
    })
  },

  onProject (event) {
    const project = this.data.projects[Number(event.detail.value)]
    if (project) this.setData({ selectedId: project.id }, () => this.refresh())
  },

  onMessages (event) {
    wx.navigateTo({ url: '/pages/chat/index?cid=' + event.currentTarget.dataset.cid })
  },

  onNeeds () {
    wx.navigateTo({ url: '/pages/me/needs/index' })
  },

  onKind (event) {
    this.setData({ kind: event.currentTarget.dataset.kind }, () => this.refresh())
  },

  async onBookmark (event) {
    if (!this.data.isClient || this.bookmarking) return
    this.bookmarking = true
    const result = await store.execute('toggleTalent', { providerId: event.currentTarget.dataset.id })
    this.bookmarking = false
    if (!result) return
    this.refresh()
    wx.showToast({ title: result.saved ? '已收藏人才' : '已取消收藏', icon: 'none' })
  },

  resetFilters () {
    this.setData({ kind: 'all', kw: '', fkey: 'all' }, () => this.refresh())
  },

  onInvite (event) {
    if (!this.data.isClient) return
    const project = this.data.selectedId ? '&needId=' + this.data.selectedId : ''
    wx.navigateTo({ url: '/pages/provider/index?id=' + event.currentTarget.dataset.id + '&invite=1' + project })
  }
}

module.exports = { data, methods }
