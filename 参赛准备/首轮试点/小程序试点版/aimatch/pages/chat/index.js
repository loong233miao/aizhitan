const live = require('../../utils/live.js')
const store = require('../../utils/store.js')
const C = require('../../config/constants.js')

const prompts = {
  deliver: ['提交试做结果', '写明版本、复核结果与例外，只写脱敏摘要，不上传原始数据。'],
  revise: ['要求修改', '哪一项没达到约定？请指出具体问题和复测办法。'],
  accept: ['验收通过', '记录复核人角色和复核结果。仅确认这次试做，不代表付款或正式上线。'],
  rate: ['评价本次试做', '请评价沟通和交付表现。只对本会话双方可见。'],
  stop: ['终止试做', '请说明终止原因。终止后不能再交付或验收，可重新邀约。']
}

Page(live({
  data: {
    conv: null,
    preview: null,
    msgs: [],
    draft: '',
    scrollTo: '',
    firstTime: '',
    role: 'client',
    quick: ['这个能做吗', '周期多久', '报价什么范围'],
    // 弹层
    sheetType: '',
    progress: null,
    step: '',
    stepNote: '',
    stars: 0,
    starOptions: [1, 2, 3, 4, 5],
    saving: false,
    cases: [],
    pickedId: '',
    cNote: '',
    tSamples: '',
    tDate: '',
    tCriteria: ''
  },

  onLoad (q) {
    this.cid = q.cid
  },

  onShow () {
    this.refresh()
  },

  refresh () {
    const conv = store.getConv(this.cid)
    if (!conv) {
      wx.showToast({ title: '会话不存在', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 800)
      return
    }

    const me = store.getMe()
    const received = (conv.messages || []).filter(message => !message.mine)
    const throughId = received.reduce((latest, message) => {
      return Math.max(latest, Number(message.id) || 0)
    }, 0)
    const needsReceipt = received.some(message => message.readBy !== me.role)
    if (throughId && (conv.unread || needsReceipt) && !this.reading) {
      this.reading = true
      store.execute('markRead', { cid: this.cid, throughId }).then(result => {
        this.reading = false
        if (result) this.refresh()
        getApp().syncBadge()
      })
    }
    const app = getApp()
    if (app && app.syncBadge) app.syncBadge()

    const myBg = C.avaColor(me.color)
    const theirBg = C.avaColor((conv.counterpart && conv.counterpart.color) || 'blue')

    const msgs = (conv.messages || []).map(m => ({
      id: m.id,
      domId: 'm' + m.id,
      mine: m.mine,
      isRead: !!(m.mine && m.read),
      kind: m.kind || 'text',
      text: m.text,
      timeText: m.timeText,
      bg: m.mine ? myBg : theirBg,
      initial: m.mine ? me.initial : conv.counterpart.initial,
      caseInfo: m.caseInfo || null,
      note: (m.payload && m.payload.note) || '',
      trial: m.trial || null,
      // 对方发来的待确认试测邀请，我这边才能接
      canAnswer: m.kind === 'trial' && !m.mine && m.trial && m.trial.status === 'pending'
    }))

    wx.setNavigationBarTitle({ title: conv.counterpart.name })

    const progress = msgs.slice().reverse().find(item => item.trial && item.trial.status !== 'declined')
    const busy = msgs.some(item => item.trial && (item.trial.status === 'pending' || ['working', 'submitted', 'revision'].includes(item.trial.phase)))
    this.setData({
      canInvite: me.role === 'client' && !busy,
      progress: progress || null,
      conv,
      preview: C.previewFor(conv.need),
      msgs,
      role: me.role,
      quick: me.role === 'client' ? ['可以先试做吗？', '周期多久？', '预算多少？'] : ['可以发一份脱敏样本吗？', '我可以先试做', '方便聊聊验收标准吗？'],
      firstTime: msgs.length ? msgs[0].timeText : '',
      scrollTo: msgs.length ? msgs[msgs.length - 1].domId : ''
    })
  },

  onInput (e) {
    this.setData({ draft: e.detail.value })
  },

  async onSend () {
    const text = (this.data.draft || '').trim()
    if (!text) return
    if (this.sending) return
    this.sending = true
    const result = await store.execute('send', { cid: this.cid, text })
    this.sending = false
    if (!result) return
    if (text === this.data.draft.trim()) this.setData({ draft: '' })
    this.refresh()
  },

  onQuick (e) {
    this.setData({ draft: e.currentTarget.dataset.t })
  },

  onFocus () {
    const msgs = this.data.msgs
    if (msgs.length) this.setData({ scrollTo: msgs[msgs.length - 1].domId })
  },

  onCtx () {
    const conv = this.data.conv
    if (conv && conv.need) {
      wx.navigateTo({ url: '/pages/needs/detail/index?id=' + conv.need.id })
    }
  },

  /* ---------- 试测邀请 ---------- */

  async onAcceptTrial (e) {
    if (!await store.execute('answer', { cid: this.cid, msgId: Number(e.currentTarget.dataset.id), accept: true })) return
    wx.showToast({ title: '已接受', icon: 'success' })
    this.refresh()
  },

  async onDeclineTrial (e) {
    if (!await store.execute('answer', { cid: this.cid, msgId: Number(e.currentTarget.dataset.id), accept: false })) return
    wx.showToast({ title: '已婉拒', icon: 'none' })
    this.refresh()
  },

  /* ---------- 弹层 ---------- */

  openTrial () {
    const conv = this.data.conv
    const provides = (conv && conv.need && conv.need.provides) || []
    const sampleRow = provides.find(p => p.k.indexOf('样品') >= 0)
    this.setData({
      sheetType: 'trial',
      tSamples: sampleRow ? sampleRow.v : '',
      tDate: '',
      tCriteria: ''
    })
  },

  onNewCase () {
    this.closeSheet()
    wx.navigateTo({ url: '/pages/me/case/index' })
  },

  openCase () {
    const me = store.getMe()
    const cases = store.getCasesByProvider(me.provider_id)
    this.setData({
      sheetType: 'case',
      cases,
      pickedId: cases.length ? cases[0].id : '',
      cNote: ''
    })
  },

  closeSheet () {
    if (this.data.saving) return
    this.setData({ sheetType: '' })
  },

  jumpTrial () {
    const card = this.data.progress
    if (card) this.setData({ scrollTo: card.domId })
  },

  openStep (event) {
    const { id, step } = event.currentTarget.dataset
    const card = this.data.msgs.find(item => item.id === Number(id) && item.trial)
    if (!card || !prompts[step] || this.data.saving) return
    this.setData({ sheetType: 'step', step, stepNote: '', stars: 0, stepId: card.id,
      stepVersion: card.trial.version, stepTitle: prompts[step][0], stepHint: prompts[step][1],
      stepCriteria: card.trial.criteria, stepSamples: card.trial.samples })
  },

  onStepNote (event) {
    this.setData({ stepNote: event.detail.value })
  },

  onStars (event) {
    this.setData({ stars: Number(event.currentTarget.dataset.value) })
  },

  async submitStep () {
    const { saving, step, stepId, stepVersion, stars, stepNote } = this.data
    if (saving) return
    if (!stepNote.trim() || (step === 'rate' && !stars)) {
      wx.showToast({ title: step === 'rate' ? '请填写星级和评价' : '请填写说明', icon: 'none' })
      return
    }
    this.setData({ saving: true })
    const result = await store.execute('milestone', { cid: this.cid, msgId: stepId, version: stepVersion, step, note: stepNote, stars })
    this.setData({ saving: false })
    if (!result) return
    this.closeSheet()
    this.refresh()
  },

  noop () {},

  onPickCase (e) {
    this.setData({ pickedId: e.currentTarget.dataset.id })
  },

  onCNote (e) {
    this.setData({ cNote: e.detail.value })
  },

  onTSamples (e) {
    this.setData({ tSamples: e.detail.value })
  },

  onTDate (e) {
    this.setData({ tDate: e.detail.value })
  },

  onTCriteria (e) {
    this.setData({ tCriteria: e.detail.value })
  },

  async onSendTrial () {
    if (!(this.data.tCriteria || '').trim()) {
      wx.showToast({ title: '请先约定验收标准', icon: 'none' })
      return
    }
    if (!(this.data.tSamples || '').trim()) {
      wx.showToast({ title: this.data.preview ? '请填写试做内容' : '填一下样品数量', icon: 'none' })
      return
    }
    const result = await store.execute('trial', {
      cid: this.cid,
      samples: this.data.tSamples.trim(),
      date: (this.data.tDate || '').trim() || '待定',
      criteria: (this.data.tCriteria || '').trim()
    })
    if (!result) return
    this.setData({ sheetType: '' })
    this.refresh()
  },

  async onSendCase () {
    if (!this.data.pickedId) {
      wx.showToast({ title: '先选一条案例', icon: 'none' })
      return
    }
    if (this.sending) return
    this.sending = true
    const sent = await store.execute('sendCase', { cid: this.cid, caseId: this.data.pickedId, note: this.data.cNote })
    this.sending = false
    if (!sent) return
    this.setData({ sheetType: '' })
    this.refresh()
  }
}, true))
