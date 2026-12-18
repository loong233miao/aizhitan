const live = require('../../utils/live.js')
const store = require('../../utils/store.js')
const C = require('../../config/constants.js')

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

    this.setData({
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
    this.setData({ sheetType: '' })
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
