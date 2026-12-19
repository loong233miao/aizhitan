const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')
const C = require('../../../config/constants.js')

const { draftBudget, draftKey, readDraft } = require('../../../utils/proposal.js')
const { projectScenes } = require('../../../utils/search.js')
const brief = require('../../../utils/brief.js')

function toggle (list, value) {
  const out = list.map(i => ({ value: i.value, label: i.label, on: i.value === value ? !i.on : i.on }))
  return out
}

function selectedTags (record) {
  const terms = record.terms || {}
  const options = (list, keys) => list.map(item => ({ ...item, on: (keys || []).includes(item.value) }))
  return { terms, termLabels: C.termLabels(terms), techList: options(C.TECHS, record.techs), provList: options(C.PROVISIONS, record.provisions) }
}

Page(live({
  data: {
    categories: C.CATEGORIES,
    category: '',
    expanded: false,
    preview: null,
    assistant: false,
    examples: brief.examples,
    source: '',
    analyzing: false,
    advice: null,
    answers: ['', ''],
    quoteFields: ['开发 / 制作费', '一次性配套费', '每月服务费', '使用月数'],
    costs: ['', '', '', ''],
    estimate: '',
    analysisNote: '',
    companyName: '',
    verified: false,
    checking: false,
    title: '',
    desc: '',
    descLen: 0,
    descLimit: C.DESCRIPTION_LIMIT,
    budgetMin: '',
    budgetMax: '',
    negotiable: false,
    editTags: '',
    termGroups: C.TERM_GROUPS,
    termsOpen: false,
    ...selectedTags({}),
    submitting: false
  },

  onLoad (options) {
    if (options.editTags) {
      wx.setNavigationBarTitle({ title: '编辑项目标签' })
      this.setData({ editTags: options.editTags, termsOpen: true })
      return
    }
    if (C.labelOf(C.CATEGORIES, options.category)) this.setData({ category: options.category })
  },

  onShow () {
    if (!this.data.isClient) return
    const me = store.getMe()
    this.setData({ companyName: me.name, verified: !!me.canPostEnterprise,
      checking: (me.verifications || []).some(item => item.type === 'company' && item.status === 'pending') })
    if (this.companyId === me.company_id) return
    if (this.companyId) {
      this.savedDraft = null
      this.setData({ source: '', advice: null, answers: ['', ''], assistant: false, analyzing: false, costs: ['', '', '', ''], estimate: '',
        preview: null, title: '', desc: '', descLen: 0, category: '', budgetMin: '', budgetMax: '', negotiable: false, ...selectedTags({}) })
    }
    this.companyId = me.company_id
    if (this.data.editTags) {
      const need = store.getNeed(this.data.editTags)
      if (!need || !need.is_mine) {
        this.warn('只能编辑自己发布的需求')
        wx.navigateBack()
        return
      }
      this.setData({ title: need.title, ...selectedTags(need) })
      return
    }
    const saved = readDraft(this.companyId)
    if (saved && !this.data.category) {
      this.savedDraft = saved
      this.setData({ title: saved.title, desc: saved.desc, descLen: saved.desc.length,
        ...draftBudget(saved),
        category: saved.category || (saved.scenes.length ? C.categoryOf(saved) : ''),
        expanded: !!(saved.techs.length || saved.provisions.length),
        ...selectedTags(saved) })
    }
  },

  openAssistant () {
    if (!this.data.isClient || this.data.editTags || this.data.submitting) return
    const source = this.data.source || (this.data.desc.length <= 600 ? this.data.desc : '')
    this.setData({ assistant: true, source })
    wx.pageScrollTo({ scrollTop: 0, duration: 0 })
  },

  closeAssistant () {
    this.analysisToken = null
    this.setData({ assistant: false, analyzing: false })
    wx.pageScrollTo({ scrollTop: 0, duration: 0 })
  },

  onSource (event) {
    const example = this.data.examples[Number(event.currentTarget.dataset.index)]
    const source = example ? example.text : event.detail.value
    this.analysisToken = null
    this.setData({ source, analyzing: false, advice: null, answers: ['', ''], analysisNote: '', costs: ['', '', '', ''], estimate: '' })
  },

  async onAnalyze (event) {
    const { assistant, isClient, analyzing, online } = this.data
    if (!assistant || !isClient || analyzing) return
    const source = this.data.source.trim()
    if (source.length < 6 || source.length > 600) return this.warn('请用 6 至 600 字描述问题')
    const cloud = online && event.currentTarget.dataset.mode === 'cloud'
    if (cloud && /1[3-9](?:[\s-]?\d){9}|\S+@\S+|(?:微信号|手机号|身份证|密钥)\s*[:：是为]?\s*[a-z0-9_-]{5,}/i.test(source)) return this.warn('请先去掉联系方式或敏感信息')
    const token = { company: this.companyId, generation: this._generation }
    this.analysisToken = token
    this.setData({ analyzing: true })
    let generated = null
    let analysisNote = '本机整理 · 未调用大模型'
    try {
      if (cloud) {
        const allowed = await new Promise(resolve => wx.showModal({ title: '使用云端 AI 整理？',
          content: '仅将上方描述发送至腾讯云开发混元模型，可能消耗项目模型额度。请先移除客户信息和商业机密。',
          confirmText: '确认分析', confirmColor: '#008780', success: result => resolve(result.confirm), fail: () => resolve(false) }))
        if (!allowed || this.analysisToken !== token || token.company !== this.companyId || token.generation !== this._generation) return
        try {
          generated = await brief.cloudPlan(source)
          analysisNote = '云端 AI 建议 · 发布前请核对'
        } catch (error) {
          analysisNote = '云端未返回可用内容，已改用本机整理。'
        }
      }
      if (this.analysisToken !== token || token.company !== this.companyId || token.generation !== this._generation) return
      const advice = brief.analyze(source, generated)
      const answers = advice.questions.map(question => this.data.advice ? this.data.answers[this.data.advice.questions.indexOf(question)] || '' : '')
      this.setData({ advice, analysisNote, answers }, () => wx.pageScrollTo({ selector: '.brief-result', duration: 220 }))
    } finally {
      if (this.analysisToken === token) this.setData({ analyzing: false })
    }
  },

  onAnswer (event) {
    const answers = this.data.answers.slice()
    answers[Number(event.currentTarget.dataset.index)] = event.detail.value
    this.setData({ answers })
  },

  onCost (event) {
    const { advice, budgetMin, budgetMax, negotiable } = this.data
    if (!advice) return
    const costs = this.data.costs.slice()
    costs[Number(event.currentTarget.dataset.index)] = event.detail.value
    const budget = negotiable ? null : budgetMin || budgetMax ? { budgetMax } : advice.budget
    this.setData({ costs, estimate: brief.quoteSummary(costs, budget) })
  },

  async useAdvice () {
    const { advice, answers, isClient, analyzing, title, desc, category, budgetMin, budgetMax, negotiable } = this.data
    if (!isClient || !advice || analyzing || !this.data.assistant) return
    if (title || desc) {
      const confirmed = await new Promise(resolve => wx.showModal({ title: '替换当前标题和描述？',
        content: '仅修改正在编辑的表单。保留已选类型、标签和手填预算，不会自动发布或覆盖本机草稿。',
        confirmText: '填入建议', success: result => resolve(result.confirm), fail: () => resolve(false) }))
      if (!confirmed || this.data.advice !== advice || !this.data.assistant) return
    }
    const tags = this.projectTags()
    const updated = brief.description(advice, answers)
    const amounts = budgetMin || budgetMax || negotiable ? {} : advice.budget || { negotiable: true }
    this.setData({ title: advice.title, desc: updated, descLen: updated.length, category: category || advice.category,
      ...amounts, expanded: true, ...selectedTags({ terms: tags.terms, techs: tags.techs.concat(advice.techs), provisions: tags.provisions.concat(advice.provisions) }) })
    this.closeAssistant()
    this.warn('已填入，核对后再发布')
  },

  onCategory (event) {
    const category = event.currentTarget.dataset.v
    if (!this.data.submitting && C.labelOf(C.CATEGORIES, category)) this.setData({ category })
  },

  toggleOptions () {
    this.setData({ expanded: !this.data.expanded })
  },

  toggleTerms () {
    this.setData({ termsOpen: !this.data.termsOpen })
  },

  onTerm (event) {
    if (this.data.submitting) return
    const { key, value } = event.currentTarget.dataset
    const terms = { ...this.data.terms }
    if (terms[key] === value) delete terms[key]
    else terms[key] = value
    this.setData({ terms, termLabels: C.termLabels(terms) })
  },

  onTitle (e) {
    this.setData({ title: e.detail.value })
  },

  onDesc (e) {
    const v = e.detail.value
    this.setData({ desc: v, descLen: v.length })
  },

  onBudget (event) {
    const field = event.currentTarget.dataset.field
    if (field === 'budgetMin' || field === 'budgetMax') this.setData({ [field]: event.detail.value })
  },

  onNegotiable (event) {
    this.setData({ negotiable: event.detail.value })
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

  projectTags () {
    const { terms, techList, provList } = this.data
    return { terms, techs: techList.filter(item => item.on).map(item => item.value),
      provisions: provList.filter(item => item.on).map(item => item.value) }
  },

  async saveTags () {
    const { editTags, isClient, submitting } = this.data
    if (!editTags || !isClient || submitting) return
    this.setData({ submitting: true })
    const result = await store.execute('updateNeedTags', { needId: editTags, ...this.projectTags() })
    if (!result) return this.setData({ submitting: false })
    wx.showToast({ title: '标签已更新', icon: 'success' })
    wx.navigateBack()
  },

  proposal () {
    const { title, desc, category, negotiable, budgetMin, budgetMax } = this.data
    const saved = this.savedDraft
    const scenes = saved && saved.title === title && saved.desc === desc ? saved.scenes : projectScenes(title + ' ' + desc)
    const amounts = negotiable ? { negotiable } : { negotiable, budgetMin, budgetMax }
    return { title: title.trim(), desc: desc.trim(), budget: C.budgetLabel(amounts), ...amounts, category, scenes, ...this.projectTags() }
  },

  saveDraft () {
    if (!this.data.isClient || !this.companyId || this.data.editTags || this.data.submitting) return
    const proposal = this.proposal()
    if (!proposal.title && !proposal.desc) return this.warn('先写标题或描述')
    const save = () => {
      try {
        wx.setStorageSync(draftKey(this.companyId), proposal)
        this.savedDraft = proposal
        this.warn('已保存到本机')
      } catch (error) {
        this.warn('草稿未保存，请检查存储空间')
      }
    }
    if (!this.savedDraft && readDraft(this.companyId)) {
      return wx.showModal({ title: '替换本机草稿？', content: '保存这条新需求会覆盖原草稿。', confirmText: '替换草稿', success: choice => { if (choice.confirm) save() } })
    }
    save()
  },

  onPreview () {
    if (!this.data.isClient || this.data.submitting) return
    const proposal = this.proposal()
    const { title, desc } = proposal
    if (!C.labelOf(C.CATEGORIES, proposal.category)) return this.warn('请选择定制类型')
    if (title.length < 6) return this.warn('标题至少 6 个字')
    if (desc.length < 20) return this.warn('描述至少 20 个字')
    if (desc.length > C.DESCRIPTION_LIMIT) return this.warn('描述最多 ' + C.DESCRIPTION_LIMIT + ' 字')
    if (!proposal.budget) return this.warn(Number(proposal.budgetMin) > Number(proposal.budgetMax) && proposal.budgetMax ? '最低预算不能高于最高预算' : '请填写正整数预算或选面议')

    const tags = [C.labelOf(C.CATEGORIES, proposal.category), ...C.termLabels(proposal.terms),
      ...C.labelsOf(C.TECHS, proposal.techs), ...C.labelsOf(C.PROVISIONS, proposal.provisions)].filter(Boolean)
    this.setData({ preview: { proposal, tags } })
    wx.pageScrollTo({ scrollTop: 0, duration: 0 })
  },

  onEdit () {
    if (!this.data.submitting) this.setData({ preview: null })
  },

  onVerify () {
    wx.navigateTo({ url: '/pages/me/trust/index' })
  },

  async onSubmit () {
    if (!this.data.isClient || !this.data.preview || this.data.submitting) return
    if (this.data.preview.proposal.category === 'enterprise' && !store.getMe().canPostEnterprise) return this.onVerify()
    this.setData({ submitting: true })
    const proposal = this.data.preview.proposal
    const result = await store.execute('addNeed', proposal)
    if (!result) return this.setData({ submitting: false })
    const saved = readDraft(this.companyId)
    let notice = '已发布'
    if (saved && this.savedDraft && JSON.stringify(saved) === JSON.stringify(this.savedDraft)) {
      try {
        wx.removeStorageSync(draftKey(this.companyId))
      } catch (error) {
        notice = '已发布，本机草稿仍保留'
      }
    }
    wx.showToast({ title: notice, icon: notice === '已发布' ? 'success' : 'none' })
    setTimeout(() => {
      wx.redirectTo({ url: '/pages/needs/detail/index?id=' + result.id,
        fail: () => wx.switchTab({ url: '/pages/needs/list/index' }) })
    }, 700)
  }
}))
