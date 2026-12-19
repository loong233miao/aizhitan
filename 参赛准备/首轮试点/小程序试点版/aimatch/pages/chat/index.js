const live = require('../../utils/live.js')
const store = require('../../utils/store.js')
const media = require('../../utils/chat-media.js')
const { formatSize, previewUrl } = require('../../utils/attachment.js')
const { readWorkspace, saveEntry, workspaceKey } = require('../../utils/workspace.js')
const { dayString, deadline } = require('../../utils/projects.js')
const { reviewFields, reviewLine, canReview } = require('../../utils/trust.js')
const { proposal, stageText } = require('../../utils/cooperation.js')
const emojiGroups = [
  { label: '常用', items: Array.from('😊😄😁😂😉😍🥳🤩👍👏🤝👌🙏💪🙌👋✅🎉🌹💯🚀💡📌📎') },
  { label: '心情', items: Array.from('😀😆😅🤣🙂😌😎🤗🤔🧐😮😲😳😇🥺😢😭😓😴😬🙃😋😜🤭') },
  { label: '工作', items: Array.from('💼📁📄📊📈📋📅📝📦💻📱🎬🔧🔍🔔⏰📍🚗🏭🎯💬🔥⭐🌟') }
]
const C = require('../../config/constants.js')

const exchangeTypes = [
  { key: 'wechat', label: '微信号', short: '微信', icon: 'chat' },
  { key: 'phone', label: '手机号', short: '手机', icon: 'phone' }
]

function contactCard (message) {
  const { key, status } = message.payload
  const type = exchangeTypes.find(item => item.key === key)
  const states = {
    pending: message.mine ? '等待对方同意' : '待你确认',
    accepted: '已交换', declined: '已婉拒', cancelled: '已撤回', revoked: '已停止共享', expired: '已失效'
  }
  return { ...type, status, stateText: states[status] }
}

function confirmContact (title, content, confirmText) {
  return new Promise(resolve => wx.showModal({ title, content, confirmText, confirmColor: '#008780',
    success: result => resolve(result.confirm), fail: () => resolve(false) }))
}

function fileLabel (message) {
  return { id: message.id, name: message.media.name, size: message.media.size, time: message.timeText }
}

function deliveryChoices (messages, trialId, selected) {
  const after = messages.find(item => item.id === trialId)?.trial?.stageStartId || trialId
  return messages.filter(item => item.id > after && item.mine && item.kind === 'attachment' && ['image', 'file'].includes(item.media.type))
    .reverse().map(item => ({ ...fileLabel(item), selected: selected.includes(item.id) }))
}

function agreementTime (time) {
  return time ? new Date(time + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ') : ''
}

function addDeliveries (messages, source) {
  const byId = new Map(messages.map(item => [item.id, item]))
  for (const message of source) {
    const data = message.payload
    if (message.kind !== 'text' || data?.phase !== 'submitted') continue
    const card = byId.get(data.trialId)
    if (!card?.trial) continue
    const item = byId.get(message.id)
    item.trialId = card.id
    if (!data.delivery || !Array.isArray(data.delivery.ids)) continue
    const files = data.delivery.ids.map(id => byId.get(id)).filter(file => file?.kind === 'attachment' &&
      file.id > card.id && file.id < message.id && file.mine === message.mine && ['image', 'file'].includes(file.media.type)).map(fileLabel)
    const url = typeof data.delivery.url === 'string' ? data.delivery.url : ''
    item.delivery = { files, url, host: url.split(/[/?#]/)[2] || '', round: data.round, id: message.id }
    if (card.trial.round === data.round && data.round > (card.trial.startRound || 0)) card.latestDelivery = item.delivery
  }
}

const prompts = {
  deliver: ['提交试做结果', '写明版本、复核结果与例外，只写脱敏摘要，不上传原始数据。'],
  revise: ['要求修改', '哪一项没达到约定？请指出具体问题和复测办法。'],
  accept: ['验收通过', '记录复核人角色和复核结果。仅确认这次试做，不代表付款或正式上线。'],
  rate: ['评价本次试做', '只对本会话双方可见，不计入公开推荐。提交后不可修改。'],
  stop: ['终止试做', '请说明终止原因。终止后不能再交付或验收，可重新邀约。']
}

Page(live({
  ...media.methods,
  onLeave (unload) {
    this.persistDraft()
    media.cleanup(this, unload)
  },
  onReport () { require('../../utils/report.js')('chat', this.cid) },
  data: {
    moreOpen: false, mediaBusy: false, recording: false, playing: 0,
    voiceMode: false, voiceCancel: false, voiceStatus: '', transcribing: 0, transcripts: {},
    focusDraft: false, draftCursor: -1,
    emojiOpen: false, emojiGroups, emojiIndex: 0, canSend: false, transfer: '',
    conv: null,
    preview: null,
    msgs: [],
    exchanges: [],
    draft: '',
    quote: null,
    today: '',
    scrollTo: '',
    highlightId: 0,
    messageMissing: false,
    firstTime: '',
    role: 'client',
    quick: ['这个能做吗', '周期多久', '报价什么范围'],
    // 弹层
    sheetType: '',
    progress: null,
    step: '',
    stepNote: '',
    choices: [], selectedFiles: [], previewLink: '', stepDelivery: null,
    stars: 0,
    scoreLabels: [], scores: [],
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
    this.focusTrial = Number(q.trialId) || 0
    this.focusDelivery = q.deliveryId === undefined ? 0 : Number(q.deliveryId) || -1
    this.focusMessage = q.messageId === undefined ? 0 : Number(q.messageId) || -1
  },

  onShow () {
    this.refresh()
    if (this.pendingPdf && this.data.conv) return this.confirmLocalPdf()
  },

  refresh () {
    const conv = store.getConv(this.cid)
    if (!conv) {
      wx.showToast({ title: '会话不存在', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 800)
      return
    }

    const me = store.getMe()
    const owner = workspaceKey(me)
    if (this.draftOwner !== owner) {
      this.draftOwner = owner
      this.draftUser = me
      const state = readWorkspace(me)[this.cid]
      this.setDraft(typeof state?.draft === 'string' ? state.draft.slice(0, 500) : '')
      this.setData({ quote: null, sheetType: '' })
      this.draftDirty = false
    }
    const match = this.focusMessage && conv.messages.find(message => message.id === this.focusMessage)
    if (this.focusMessage && (!match || this.focusTrial || this.focusDelivery)) {
      this.setData({ conv: null, messageMissing: true })
      return
    }
    const target = this.focusTrial && conv.messages.find(message => message.id === this.focusTrial && message.kind === 'trial')
    const deliveryTarget = target && this.focusDelivery && conv.messages.find(message => message.id === this.focusDelivery &&
      message.kind === 'text' && message.payload?.phase === 'submitted' && message.payload.trialId === target.id && message.payload.delivery)
    if (this.focusDelivery && !deliveryTarget) {
      this.setData({ conv: null, deliveryMissing: true })
      return
    }
    const readLimit = deliveryTarget || target
    const received = (conv.messages || []).filter(message => !message.mine && (!readLimit || message.id <= readLimit.id))
    const throughId = received.reduce((latest, message) => {
      return Math.max(latest, Number(message.id) || 0)
    }, 0)
    const needsReceipt = received.some(message => message.readBy !== me.role)
    if (!match && throughId && (needsReceipt || (!target && conv.unread)) && !this.reading) {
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

    const originals = new Map(conv.messages.map(item => [item.id, item]))
    const today = dayString()
    const msgs = (conv.messages || []).map(m => ({
      id: m.id,
      domId: 'm' + m.id,
      mine: m.mine,
      isRead: !!(m.mine && m.read && !m.payload?.recalled),
      plain: !!m.payload?.plain,
      sentAt: m.ts,
      replyTo: m.payload?.replyTo || 0,
      replyText: m.payload?.replyTo ? originals.get(m.payload.replyTo)?.text || '原消息不可用' : '',
      due: m.trial ? deadline(m.trial.date, m.trial.phase, today) : null,
      kind: m.payload?.recalled ? 'recalled' : m.kind || 'text',
      media: ['attachment', 'place'].includes(m.kind) ? { ...m.payload, size: formatSize(m.payload.bytes || 0) } : null,
      text: m.text,
      timeText: m.timeText,
      bg: m.mine ? myBg : theirBg,
      initial: m.mine ? me.initial : conv.counterpart.initial,
      avatar: m.mine ? me.avatar : conv.counterpart.avatar,
      caseInfo: m.caseInfo || null,
      contact: m.kind === 'contact' ? contactCard(m) : null,
      note: (m.payload && m.payload.note) || '',
      trial: m.trial || null,
      stage: stageText(m.trial),
      issued: agreementTime(m.trial?.agreement?.createdAt),
      confirmed: agreementTime(m.trial?.confirmedAt),
      nextStage: !!m.trial?.agreement?.stages[m.trial.stageIndex + 1],
      canRate: !conv.blocked && canReview(m.trial, me.role),
      reviewLine: reviewLine(m.payload?.review),
      // 对方发来的待确认试测邀请，我这边才能接
      canAnswer: m.kind === 'trial' && !m.mine && m.trial && m.trial.status === 'pending'
    }))

    addDeliveries(msgs, conv.messages)
    wx.setNavigationBarTitle({ title: conv.counterpart.name })

    const selected = this.focusTrial && msgs.find(item => item.id === this.focusTrial && item.trial)
    if (this.focusTrial && !selected) {
      this.focusTrial = 0
      wx.showToast({ title: '未找到指定试做卡', icon: 'none' })
    }
    const progress = selected || msgs.slice().reverse().find(item => item.trial && !['declined', 'withdrawn'].includes(item.trial.status))
    const busy = msgs.some(item => item.trial && (item.trial.status === 'pending' || ['working', 'submitted', 'revision'].includes(item.trial.phase)))
    const exchanges = exchangeTypes.map(type => {
      const active = msgs.find(item => item.contact && item.contact.key === type.key && ['accepted', 'pending'].includes(item.contact.status))
      let title = '换' + type.label
      if (active) title = active.contact.status === 'accepted' ? '查看' + type.label : type.short + (active.mine ? '已申请' : '待确认')
      return { ...type, title, id: active ? active.id : 0, active: !!active }
    })
    this.setData({
      exchanges,
      today,
      quote: !conv.blocked && msgs.some(item => item.id === this.data.quote?.id && item.kind === 'text') ? this.data.quote : null,
      resumePrivate: me.resumePrivate === true,
      sharedResume: !!(conv.need && (me.resumeGrants || []).includes(conv.need.company_id)),
      canInvite: me.role === 'client' && !busy && !conv.blocked,
      agreementCard: msgs.find(item => item.id === this.data.agreementId && item.trial?.agreement) || null,
      progress: progress || null,
      focused: !!selected,
      deliveryMissing: false,
      messageMissing: false,
      highlightId: match ? match.id : 0,
      focusedRound: deliveryTarget ? deliveryTarget.payload.round : 0,
      conv,
      preview: C.previewFor(conv.need),
      msgs,
      role: me.role,
      quick: me.role === 'client' ? ['做过类似项目吗？', '多久能交付？', '方便报个价吗？'] : ['可以聊聊具体需求吗？', '有交付期限吗？', '方便确认一下预算吗？'],
      firstTime: msgs.length ? msgs[0].timeText : '',
      ...(this.data.sheetType === 'step' && this.data.step === 'deliver'
        ? { choices: deliveryChoices(msgs, this.data.stepId, this.data.selectedFiles) } : {}),
      scrollTo: match ? 'm' + match.id : deliveryTarget ? 'm' + deliveryTarget.id : selected ? selected.domId : msgs.length ? msgs[msgs.length - 1].domId : ''
    })
  },

  setDraft (draft, cursor = draft.length) {
    this.draftDirty = true
    this.cursor = cursor >= 0 && cursor <= draft.length ? cursor : draft.length
    this.setData({ draft, draftCursor: this.cursor, canSend: !!draft.trim() })
  },

  persistDraft () {
    if (!this.draftDirty || !this.draftUser || !this.cid) return
    if (saveEntry(this.draftUser, this.cid, { draft: this.data.draft.trim() ? this.data.draft : '' })) this.draftDirty = false
  },

  clearQuote () { this.setData({ quote: null }) },

  messageActions (event) {
    const id = Number(event.currentTarget.dataset.id)
    const message = this.data.msgs.find(item => item.id === id && item.kind === 'text')
    if (!message || this.data.highlightId) return
    const actions = []
    if (!this.data.conv.blocked) actions.push('引用回复')
    if (message.mine && message.plain && Date.now() - message.sentAt <= 120000) actions.push('撤回')
    if (!actions.length) return
    wx.showActionSheet({ itemList: actions, success: async choice => {
      if (this.disposed || !this.data.msgs.some(item => item.id === id && item.kind === 'text')) return
      if (actions[choice.tapIndex] === '引用回复') {
        this.setData({ quote: { id, text: message.text }, voiceMode: false, focusDraft: true, moreOpen: false, emojiOpen: false })
      } else if (actions[choice.tapIndex] === '撤回' && await confirmContact('撤回这条文字？', '双方会话中将不再显示原文，已保存的内容无法收回。', '撤回')) {
        if (!this.disposed && await store.execute('recallText', { cid: this.cid, msgId: id })) this.refresh()
      }
    } })
  },

  locateQuote (event) {
    const id = Number(event.currentTarget.dataset.id)
    if (!this.data.msgs.some(item => item.id === id)) return
    this.focusMessage = id
    this.focusTrial = 0
    this.focusDelivery = 0
    this.refresh()
  },

  async toggleBlock () {
    if (this.blockBusy || this.data.mediaBusy || this.data.recording) return
    const block = !this.data.conv.blockedByMe
    this.blockBusy = true
    try {
      const confirmed = await confirmContact(block ? '屏蔽这个账号？' : '解除屏蔽？', block
        ? '所有项目暂停互发消息，并撤销双方的联系方式交换与详细简历授权。历史记录保留，进行中的试做不会自动终止。'
        : '不会自动恢复已撤销的授权。如果对方也屏蔽了你，仍无法沟通。', block ? '屏蔽' : '解除')
      if (!confirmed || this.disposed || !await store.execute('blockPeer', { cid: this.cid, block })) return
      this.setData({ moreOpen: false, emojiOpen: false, sheetType: '' })
      this.refresh()
    } finally { this.blockBusy = false }
  },

  onInput (event) {
    this.setDraft(event.detail.value, event.detail.cursor)
  },

  onBlur (event) {
    if (this.data.focusDraft) this.setData({ focusDraft: false })
    const { cursor, value } = event.detail
    if (value === this.data.draft && Number.isInteger(cursor) && cursor >= 0 && cursor <= value.length) this.cursor = cursor
  },

  toggleEmoji () {
    if (this.data.recording || this.data.mediaBusy) return
    if (wx.hideKeyboard) wx.hideKeyboard()
    this.setData({ emojiOpen: !this.data.emojiOpen, moreOpen: false, voiceMode: false })
  },

  changeEmojiGroup (event) {
    this.setData({ emojiIndex: Number(event.currentTarget.dataset.index) })
  },

  editEmoji (event) {
    const { draft, emojiOpen, emojiIndex } = this.data
    if (!emojiOpen) return
    const { symbol } = event.currentTarget.dataset
    let end = this.cursor === undefined ? draft.length : this.cursor
    if (/[\uDC00-\uDFFF]/.test(draft.charAt(end))) end++
    if (!symbol) {
      const before = Array.from(draft.slice(0, end))
      before.pop()
      const text = before.join('')
      return this.setDraft(text + draft.slice(end), text.length)
    }
    if (!emojiGroups[emojiIndex].items.includes(symbol)) return
    if (draft.length + symbol.length > 500) return wx.showToast({ title: '消息已达长度上限', icon: 'none' })
    this.setDraft(draft.slice(0, end) + symbol + draft.slice(end), end + symbol.length)
  },

  async onSend () {
    const text = (this.data.draft || '').trim()
    if (!text || this.data.recording || this.data.mediaBusy || this.data.conv?.blocked) return
    if (this.sending) return
    this.sending = true
    const quote = this.data.quote
    const result = await store.execute(quote ? 'replyText' : 'send', { cid: this.cid, text, ...(quote ? { msgId: quote.id } : {}) })
    this.sending = false
    if (!result) return
    if (text === this.data.draft.trim()) this.setDraft('')
    if (quote?.id === this.data.quote?.id) this.clearQuote()
    this.persistDraft()
    this.showLatest()
  },

  onQuick (e) {
    if (this.data.recording) return
    this.setData({ moreOpen: false, emojiOpen: false, voiceMode: false })
    this.setDraft(e.currentTarget.dataset.t)
  },

  onFocus () {
    if (!this.data.recording) this.setData({ moreOpen: false, emojiOpen: false })
    const msgs = this.data.msgs
    if (msgs.length) this.setData({ scrollTo: msgs[msgs.length - 1].domId })
  },

  onCtx () {
    const conv = this.data.conv
    if (conv && conv.need) {
      wx.navigateTo({ url: '/pages/needs/detail/index?id=' + conv.need.id })
    }
  },

  onProfile () {
    const conv = this.data.conv
    if (!conv || !conv.need) return
    const url = this.data.isClient ? '/pages/provider/index?id=' + conv.provider_id : '/pages/company/index?id=' + conv.need.company_id
    wx.navigateTo({ url })
  },

  onShareResume () {
    if (!this.data.resumePrivate || this.data.isClient || this.sharingResume) return
    const allow = !this.data.sharedResume
    const peer = this.data.conv.counterpart.name
    wx.showModal({ title: allow ? '向该企业开放详细简历？' : '撤销该企业的授权？',
      content: allow ? peer + ' 可查看学校、专业、毕业年份、实习、荣誉及证书，也能看到后续更新。不含联系方式。' : '该企业下次读取时将看不到详细信息。已保存的内容无法收回。',
      confirmText: allow ? '授权查看' : '撤销授权', confirmColor: '#007c74',
      success: async result => {
        if (!result.confirm || this.sharingResume || this.disposed) return
        this.sharingResume = true
        const saved = await store.execute('shareResume', { cid: this.cid, allow })
        this.sharingResume = false
        if (saved && !this.disposed) this.refresh()
      } })
  },

  async onContact (event) {
    if (this.contactBusy) return
    const { key, id, source } = event.currentTarget.dataset
    let { decision } = event.currentTarget.dataset
    const type = exchangeTypes.find(item => item.key === key)
    const card = this.data.msgs.find(item => item.id === Number(id) && item.contact && item.contact.key === key)
    if (!type || (Number(id) && !card)) return
    if (!decision && card && card.contact.status === 'pending') {
      this.setData({ scrollTo: '' }, () => this.setData({ scrollTo: card.domId }))
      return
    }
    const generation = this._generation
    const { label } = type
    const me = store.getMe()
    const peer = this.data.conv.counterpart.name
    const data = { cid: this.cid, key, msgId: card ? card.id : 0 }
    this.contactBusy = true
    try {
      if (source === 'toolbar' && card && card.contact.status === 'accepted') {
        const choice = await new Promise(resolve => wx.showActionSheet({ itemList: ['查看对方的' + label, '停止共享' + label],
          success: result => resolve(result.tapIndex), fail: () => resolve(-1) }))
        if (choice === -1 || generation !== this._generation) return
        if (choice === 1) decision = 'revoke'
      }
      if (card && !decision && card.contact.status === 'accepted') {
        const result = await store.execute('revealContact', data)
        if (!result || !result.contact || generation !== this._generation) return
        if (await confirmContact('对方的' + label, result.contact, '复制') && generation === this._generation) {
          wx.setClipboardData({ data: result.contact })
        }
        return
      }
      if (!card || decision === 'accept') {
        const masked = me.contactSummary && me.contactSummary[key]
        if (!masked) {
          if (await confirmContact('请先填写' + label, '保存后请返回聊天，再确认是否交换。填写不会自动发送。', '去填写') && generation === this._generation) {
            wx.navigateTo({ url: '/pages/me/contact/index?key=' + key })
          }
          return
        }
        data.version = me.contactVersions && me.contactVersions[key]
        const prompt = card ? '确认后双方都可以查看并复制对方的' : '对方同意后，双方都可以查看并复制对方的'
        if (!await confirmContact('和' + peer + '交换' + label + '？', '我的' + label + '：' + masked + '\n' + prompt + label + '。请确认对方身份。', card ? '同意交换' : '发送申请')) return
      } else if (decision === 'revoke') {
        if (!await confirmContact('停止共享' + label + '？', '双方将无法再通过这张卡片查看。对方已复制或保存的信息无法收回。', '停止共享')) return
      } else if (decision !== 'cancel' && decision !== 'decline') return
      if (generation !== this._generation) return
      if (card) data.decision = decision
      const result = await store.execute(card ? 'respondContact' : 'requestContact', data)
      if (result && generation === this._generation) this.refresh()
    } finally {
      this.contactBusy = false
    }
  },

  /* ---------- 试测邀请 ---------- */

  onAcceptTrial (event) {
    const card = this.data.msgs.find(item => item.id === Number(event.currentTarget.dataset.id))
    if (card?.trial?.agreement) return this.readAgreement(event)
    return this.answerTrial(event, true)
  },

  onDeclineTrial (event) {
    return this.answerTrial(event, false)
  },

  async answerTrial (event, accept, confirmAgreement = false) {
    const msgId = Number(event.currentTarget.dataset.id)
    if (this.data.saving || !this.data.msgs.some(item => item.id === msgId && item.canAnswer)) return
    this.setData({ saving: true })
    try {
      if (!await store.execute('answer', { cid: this.cid, msgId, accept, confirmAgreement })) return
      this.setData({ sheetType: '', agreementId: 0, agreementCard: null })
      wx.showToast({ title: accept ? '已接受' : '已婉拒', icon: accept ? 'success' : 'none' })
      this.refresh()
    } finally { this.setData({ saving: false }) }
  },

  /* ---------- 弹层 ---------- */

  openTrial () {
    const conv = this.data.conv
    const provides = (conv && conv.need && conv.need.provides) || []
    const sampleRow = provides.find(p => p.k.indexOf('样品') >= 0)
    this.setData({
      sheetType: 'trial',
      detailed: false, extraStages: [], fee: '', rights: '', changes: '',
      tSamples: sampleRow ? sampleRow.v : '',
      tDate: '',
      tCriteria: ''
    })
  },

  toggleAgreement () {
    if (!this.data.saving) this.setData({ detailed: !this.data.detailed })
  },

  editAgreement (event) {
    if (this.data.saving) return
    const { field, index } = event.currentTarget.dataset
    const value = event.detail.value
    if (['fee', 'rights', 'changes'].includes(field)) return this.setData({ [field]: value })
    if (!['samples', 'criteria', 'date'].includes(field)) return
    const extraStages = this.data.extraStages.map((entry, position) => position === Number(index) ? { ...entry, [field]: value } : entry)
    this.setData({ extraStages })
  },

  addStage () {
    const { extraStages, saving } = this.data
    if (saving || extraStages.length >= 2) return
    this.setData({ extraStages: [...extraStages, { number: extraStages.length + 2, samples: '', criteria: '', date: '' }] })
  },

  removeStage () {
    if (!this.data.saving) this.setData({ extraStages: this.data.extraStages.slice(0, -1) })
  },

  readAgreement (event) {
    const agreementId = Number(event.currentTarget.dataset.id)
    const agreementCard = this.data.msgs.find(item => item.id === agreementId && item.trial?.agreement)
    if (agreementCard && !this.data.saving) this.setData({ sheetType: 'agreement', agreementId, agreementCard })
  },

  confirmAgreement (event) {
    if (this.data.sheetType !== 'agreement' || this.data.agreementId !== Number(event.currentTarget.dataset.id)) return
    return this.answerTrial(event, true, true)
  },

  async withdrawAgreement () {
    const { agreementCard, saving, role } = this.data
    if (saving || role !== 'client' || agreementCard?.trial.status !== 'pending') return
    this.setData({ saving: true })
    try {
      if (!await confirmContact('撤回这份约定？', '对方将不能再确认。记录保留，可以重新发起。', '撤回约定') || this.disposed) return
      if (await store.execute('withdrawAgreement', { cid: this.cid, msgId: agreementCard.id })) {
        this.setData({ sheetType: '', agreementId: 0, agreementCard: null })
        this.refresh()
      }
    } finally { this.setData({ saving: false }) }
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
    if (this.data.saving || this.data.mediaBusy || this.picking) return
    this.setData({ sheetType: '', agreementId: 0, agreementCard: null, choices: [], selectedFiles: [], previewLink: '', stepDelivery: null })
  },

  jumpTrial () {
    this.focusDelivery = 0
    const card = this.data.progress
    if (card) this.setData({ scrollTo: '', focusedRound: 0 }, () => this.setData({ scrollTo: card.domId }))
  },

  showLatest () {
    this.focusMessage = 0
    this.focusTrial = 0
    this.focusDelivery = 0
    this.refresh()
  },

  openStep (event) {
    const { id, step } = event.currentTarget.dataset
    const card = this.data.msgs.find(item => item.id === Number(id) && item.trial)
    if (!card || !prompts[step] || this.data.saving) return
    if (step === 'rate' && !card.canRate) return
    if (this.data.conv.blocked && step === 'stop') {
      return confirmContact('终止这次试做？', '双方已暂停沟通。终止后不能继续交付，不会发送自定义内容。', '终止').then(async confirmed => {
        if (!confirmed || this.disposed) return
        if (await store.execute('milestone', { cid: this.cid, msgId: card.id, step, version: card.trial.version, note: '终止试做' })) this.refresh()
      })
    }
    this.setData({ sheetType: 'step', step, stepNote: '', stars: 0, stepId: card.id,
      scores: [], scoreLabels: step === 'rate' ? reviewFields[this.data.role] : [],
      choices: step === 'deliver' ? deliveryChoices(this.data.msgs, card.id, []) : [], selectedFiles: [], previewLink: '',
      stepDelivery: ['accept', 'revise'].includes(step) ? card.latestDelivery || null : null,
      stepVersion: card.trial.version, stepStage: card.stage,
      stepTitle: step === 'accept' && card.nextStage ? '通过本阶段' : prompts[step][0],
      stepHint: step === 'accept' && card.nextStage ? '确认后进入下一阶段。本次不计入整体验收，也不代表付款。' : prompts[step][1],
      stepCriteria: card.trial.criteria, stepSamples: card.trial.samples,
      stepRound: card.trial.round || 0, stepPrevious: step === 'rate' && card.trial.phase === 'rated' ? '' : card.trial.lastNote || '' })
  },

  onStepNote (event) {
    this.setData({ stepNote: event.detail.value })
  },

  pickDeliveryFile (event) {
    const { saving, sheetType, step, selectedFiles } = this.data
    if (saving || sheetType !== 'step' || step !== 'deliver') return
    if (selectedFiles.length >= 5) return wx.showToast({ title: '已选满，请先取消一份', icon: 'none' })
    return this.onMedia(event)
  },

  toggleDeliveryFile (event) {
    const id = Number(event.currentTarget.dataset.id)
    const { choices, selectedFiles, saving } = this.data
    if (saving || !choices.some(file => file.id === id)) return
    const selected = selectedFiles.includes(id) ? selectedFiles.filter(value => value !== id) : selectedFiles.concat(id)
    if (selected.length > 5) return wx.showToast({ title: '每版最多 5 份附件', icon: 'none' })
    this.setData({ selectedFiles: selected, choices: choices.map(file => ({ ...file, selected: selected.includes(file.id) })) })
  },

  onPreviewLink (event) {
    this.setData({ previewLink: event.detail.value })
  },

  async copyPreview (event) {
    const id = Number(event.currentTarget.dataset.id)
    const message = this.data.msgs.find(item => item.id === id && item.delivery)
    if (!message?.delivery.url) return
    const link = message.delivery.url
    try { previewUrl(link) } catch { return wx.showToast({ title: '链接格式无效', icon: 'none' }) }
    const confirmed = await confirmContact('复制外部预览链接？', '请核对域名，勿输入密码或验证码。复制后请在浏览器打开。\n\n' + link, '复制链接')
    if (confirmed && !this.disposed) wx.setClipboardData({ data: link, fail: () => wx.showToast({ title: '复制失败', icon: 'none' }) })
  },

  onStars (event) {
    this.setData({ stars: Number(event.currentTarget.dataset.value) })
  },

  scoreDetail (event) {
    if (this.data.step !== 'rate' || this.data.saving) return
    const { index, value } = event.currentTarget.dataset
    if (!this.data.scoreLabels[index] || !this.data.starOptions.includes(Number(value))) return
    const scores = this.data.scoreLabels.map((label, position) => this.data.scores[position] || 0)
    scores[Number(index)] = Number(value)
    this.setData({ scores })
  },

  clearScores () { if (!this.data.saving) this.setData({ scores: [] }) },

  async submitStep () {
    const { saving, step, stepId, stepVersion, stars, stepNote } = this.data
    if (saving || this.data.mediaBusy || this.picking || this.openingMedia || this.data.sheetType !== 'step') return
    const card = this.data.msgs.find(item => item.id === stepId && item.trial)
    if (!card || card.trial.version !== stepVersion) {
      wx.showToast({ title: '进度已变化，请重新打开', icon: 'none' })
      return
    }
    if (!stepNote.trim() || (step === 'rate' && !stars)) {
      wx.showToast({ title: step === 'rate' ? '请填写星级和评价' : '请填写说明', icon: 'none' })
      return
    }
    const input = { cid: this.cid, msgId: stepId, version: stepVersion, step, note: stepNote, stars }
    if (card.trial.agreement) input.stageIndex = card.trial.stageIndex
    if (step === 'rate') {
      if (!card.canRate) return wx.showToast({ title: '当前无法评价', icon: 'none' })
      if (this.data.scores.includes(0)) return wx.showToast({ title: '请打完三项或清空分项', icon: 'none' })
      input.scores = this.data.scores
    }
    if (step === 'deliver' && (this.data.selectedFiles.length || this.data.previewLink.trim())) {
      try { input.url = previewUrl(this.data.previewLink) } catch (error) {
        return wx.showToast({ title: error.message, icon: 'none' })
      }
      input.files = this.data.selectedFiles.map(id => ({ id, ref: this.data.msgs.find(item => item.id === id)?.media?.ref }))
      if (input.files.some(file => !file.ref)) return wx.showToast({ title: '请重新选择附件', icon: 'none' })
    }
    this.setData({ saving: true })
    try {
      const result = await store.execute(step === 'rate' ? 'reviewTrial' : input.files ? 'deliverResult' : 'milestone', input)
      if (!result) return
      this.setData({ sheetType: '', choices: [], selectedFiles: [], previewLink: '', stepDelivery: null })
      this.refresh()
    } finally { this.setData({ saving: false }) }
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

  suggestTrial () {
    if (!this.data.conv || this.data.sheetType !== 'trial' || this.data.saving) return
    const suggestion = require('../../utils/brief.js').trialSuggestion(this.data.conv.need)
    this.setData({ tSamples: this.data.tSamples.trim() || suggestion.samples, tCriteria: this.data.tCriteria.trim() || suggestion.criteria })
  },

  onTDate (e) {
    this.setData({ tDate: e.detail.value })
  },

  clearDate () { this.setData({ tDate: '' }) },

  async reschedule (event) {
    const { id, decision } = event.currentTarget.dataset
    const card = this.data.msgs.find(item => item.id === Number(id) && item.trial)
    if (!card || this.data.saving || this.data.conv.blocked) return
    const date = decision === 'propose' ? event.detail.value : card.trial.extension?.date
    const title = { propose: '申请延期', approve: '同意延期', reject: '拒绝延期', cancel: '撤销申请' }[decision]
    if (!date || !title) return
    this.setData({ saving: true })
    try {
      const content = `当前约定：${card.trial.date}\n申请日期：${date}\n只有双方同意才会更新交付日期。`
      if (!await confirmContact(title + '？', content, title) || this.disposed) return
      const result = await store.execute('reschedule', { cid: this.cid, msgId: card.id, decision, date, version: card.trial.version })
      if (result && !this.disposed) this.refresh()
    } finally { if (!this.disposed) this.setData({ saving: false }) }
  },

  onTCriteria (e) {
    this.setData({ tCriteria: e.detail.value })
  },

  async onSendTrial () {
    if (this.data.saving || !this.data.canInvite || this.data.conv.withdrawn) return
    if (!(this.data.tCriteria || '').trim()) {
      wx.showToast({ title: '请先约定验收标准', icon: 'none' })
      return
    }
    if (!(this.data.tSamples || '').trim()) {
      wx.showToast({ title: this.data.preview ? '请填写试做内容' : '填一下样品数量', icon: 'none' })
      return
    }
    const { tSamples, tDate, tCriteria, detailed, extraStages, fee, rights, changes } = this.data
    const first = { samples: tSamples.trim(), date: tDate.trim() || '待定', criteria: tCriteria.trim() }
    const input = detailed ? { fee, rights, changes, stages: [first, ...extraStages] } : first
    if (detailed) {
      try { proposal(input, Date.now()) } catch (error) {
        return wx.showToast({ title: error.message, icon: 'none' })
      }
    }
    this.setData({ saving: true })
    try {
      const result = await store.execute(detailed ? 'proposeAgreement' : 'trial', { cid: this.cid, ...input })
      if (!result) return
      this.setData({ sheetType: '' })
      this.showLatest()
    } finally { this.setData({ saving: false }) }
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
