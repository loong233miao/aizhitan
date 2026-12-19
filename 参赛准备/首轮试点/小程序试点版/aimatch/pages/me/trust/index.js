const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')
const { labels, proofLabels, validCreditCode, binding } = require('../../../utils/trust.js')
const { TECHS } = require('../../../config/constants.js')
const { collectProjects } = require('../../../utils/projects.js')

const hints = {
  company: '提交执照和发布授权书。企业名称须与登记全称一致，授权书须写明本账号标识、授权范围、日期并加盖企业公章。',
  student: '提交可由学校复核的在读证明，保留学校、姓名和有效期，遮盖学号及证件号码。',
  skill: '提交能核对本人贡献的作品或证书截图，可补充公开作品出处。'
}

async function prepareProof (path) {
  const canvas = wx.createOffscreenCanvas({ type: '2d', width: 1, height: 1 })
  const picture = canvas.createImage()
  await new Promise((resolve, reject) => {
    picture.onload = resolve
    picture.onerror = reject
    picture.src = path
  })
  for (const limit of [1600, 1280, 1024]) {
    const scale = Math.min(1, limit / Math.max(picture.width, picture.height))
    canvas.width = Math.round(picture.width * scale)
    canvas.height = Math.round(picture.height * scale)
    if (Math.min(canvas.width, canvas.height) < 240) break
    const context = canvas.getContext('2d')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(picture, 0, 0, canvas.width, canvas.height)
    const image = canvas.toDataURL('image/jpeg', 0.82).split(',')[1]
    if (image && image.startsWith('/9j/') && image.length <= 393216) return image
  }
  throw new Error('请换用清晰、完整的凭证图片')
}

Page(live({
  data: { rows: [], queue: [], editing: '', evidence: '', skills: [], skillIndex: -1, saving: false, completed: 0,
    creditCode: '', documents: [], bindingCode: '', inspected: '', materials: [], reviewCode: '', reviewBinding: '', checked: [] },

  onShow () {
    const me = store.getMe()
    this.setData({ reports: me.reports || [], restricted: !!me.restricted })
    const client = me.role === 'client'
    const profile = client ? store.getCompany(me.company_id) : store.getProvider(me.provider_id)
    const rows = (client ? ['company'] : ['student', 'skill']).map(type => ({ type, label: labels[type], hint: hints[type],
      entry: (me.verifications || []).find(item => item.type === type) || null }))
    const owner = client ? me.company_id : me.provider_id
    if (this.owner !== owner) this.closeEditor()
    if (this.data.inspected && (this.owner !== owner || !(me.reviewQueue || []).some(row => row.id === this.data.inspected && row.status === 'pending'))) this.clearProof()
    this.owner = owner
    const projects = collectProjects(store.getConvs(), client)
    const received = []
    for (const project of projects) {
      const event = project.history.find(entry => entry.state === (client ? 'providerRated' : 'rated'))
      if (event) received.push({ key: project.key, title: project.title, peer: project.peer, id: project.id,
        cid: project.cid, time: event.time, stars: event.stars, detail: event.detail, note: event.note })
    }
    this.setData({ received, partnerCount: profile.partnerCount || 0, reviewTodo: projects.filter(row => row.pendingReview).length })
    this.setData({ rows, name: profile.name, completed: profile.completed || 0, reviewer: !!me.reviewer,
      enabled: store.online && !!me.reviewEnabled && me.proofVersion === 2, bindingCode: binding(owner), queue: me.reviewQueue || [],
      skills: TECHS.filter(item => (profile.techs || []).includes(item.value)) })
  },

  viewTrial (event) {
    const record = this.data.received.find(item => item.key === event.currentTarget.dataset.key)
    if (record) wx.navigateTo({ url: '/pages/chat/index?cid=' + encodeURIComponent(record.cid) + '&trialId=' + record.id })
  },

  viewClaim (event) {
    const record = this.data.reports.find(item => item.id === event.currentTarget.dataset.id && item.trialId)
    if (record) wx.navigateTo({ url: '/pages/chat/index?cid=' + encodeURIComponent(record.cid) + '&trialId=' + record.trialId })
  },

  onLeave (unload) {
    this.clearProof()
    if (unload) this.files = []
  },

  clearProof () {
    this.receipt = ''
    this.setData({ inspected: '', materials: [], reviewCode: '', reviewBinding: '', checked: [] })
  },

  closeEditor () {
    this.files = []
    this.setData({ editing: '', evidence: '', skillIndex: -1, creditCode: '', documents: [] })
  },

  onEdit (event) {
    this.closeEditor()
    const editing = event.currentTarget.dataset.type
    this.setData({ editing, documents: proofLabels[editing].map(label => ({ label, path: '' })) })
  },

  onCompany () { wx.navigateTo({ url: '/pages/me/company/index' }) },
  onCopy () { wx.setClipboardData({ data: this.data.bindingCode }) },
  onCreditCode (event) { this.setData({ creditCode: event.detail.value.toUpperCase() }) },
  onPickProof (event) {
    if (!this.data.enabled || this.data.saving || this.picking) return
    const index = Number(event.currentTarget.dataset.index)
    const files = this.files
    this.picking = true
    wx.chooseMedia({ count: 1, mediaType: ['image'], sourceType: ['album', 'camera'],
      success: async result => {
        try {
          const path = result.tempFiles[0].tempFilePath
          const content = await prepareProof(path)
          if (files !== this.files) return
          if (files.some((value, position) => position !== index && value === content)) return wx.showToast({ title: '请分别上传不同凭证', icon: 'none' })
          files[index] = content
          this.setData({ ['documents[' + index + '].path']: path })
        } catch { wx.showToast({ title: '图片处理失败，请换清晰图片', icon: 'none' }) } finally { this.picking = false }
      }, fail: () => { this.picking = false } })
  },

  onEvidence (event) { this.setData({ evidence: event.detail.value }) },
  onSkill (event) { this.setData({ skillIndex: Number(event.detail.value) }) },

  async save (action, data) {
    if (this.data.saving) return
    this.setData({ saving: true })
    const saved = await store.execute(action, data)
    this.setData({ saving: false })
    if (!saved) return
    this.closeEditor()
    await this.onShow()
    wx.showToast({ title: '已更新', icon: 'success' })
  },

  onSubmit () {
    const { editing, evidence, skills, skillIndex, enabled } = this.data
    if (!enabled || !editing || this.data.saving) return
    const creditCode = this.data.creditCode.trim()
    if (editing === 'company' && !validCreditCode(creditCode)) return wx.showToast({ title: '请检查统一社会信用代码', icon: 'none' })
    if (this.picking || this.data.documents.some((item, index) => !this.files[index])) return wx.showToast({ title: '请先上传全部凭证', icon: 'none' })
    if (editing === 'skill' && !skills[skillIndex]) return wx.showToast({ title: '请先选择技能', icon: 'none' })
    wx.showModal({ title: '提交' + labels[editing] + '？', confirmText: '同意提交',
      content: '请确认已获授权且已遮盖隐私。仅授权审核员可查验材料，审核完成或撤回后删除材料，不在个人主页展示。测试环境请仅用模拟材料。',
      success: result => {
        if (result.confirm) this.save('applyVerification', { type: editing, evidence, creditCode, images: this.files.slice(), consent: true, skill: skills[skillIndex] && skills[skillIndex].value })
      } })
  },

  onWithdraw (event) {
    const id = event.currentTarget.dataset.id
    wx.showModal({ title: '移除此项认证？', content: '将删除申请、凭证和对应标识。移除企业认证会暂停企业需求招募，小型需求不受影响。', confirmText: '移除',
      success: result => { if (result.confirm) this.save('withdrawVerification', { id }) } })
  },

  async onInspect (event) {
    if (!this.data.reviewer) return
    const id = event.currentTarget.dataset.id
    if (id === this.data.inspected) return this.clearProof()
    this.clearProof()
    const generation = this._generation
    const file = await store.execute('reviewProof', { id })
    if (!file || !file.images || generation !== this._generation) return
    this.receipt = file.receipt
    this.setData({ inspected: id, reviewCode: file.creditCode, reviewBinding: file.binding,
      materials: file.images.map((image, index) => ({ label: proofLabels[file.type][index], url: 'data:image/jpeg;base64,' + image })) })
  },
  onCheck (event) { this.setData({ checked: event.detail.value }) },

  onReview (event) {
    const { id, status } = event.currentTarget.dataset
    if (!this.data.reviewer) return
    const proof = { receipt: this.receipt, sourceChecked: this.data.checked.includes('source'), ownerChecked: this.data.checked.includes('owner') }
    if (status === 'approved' && (this.data.inspected !== id || !proof.sourceChecked || !proof.ownerChecked)) return wx.showToast({ title: '请查看凭证并完成两项核验', icon: 'none' })
    wx.showModal({ title: { approved: '确认已人工核实', rejected: '退回申请', revoked: '撤销认证' }[status],
      editable: true, placeholderText: '填写给申请人的依据（4–100字）', confirmText: '确认',
      success: result => { if (result.confirm) this.save('reviewVerification', { id, status, note: result.content, ...proof }) } })
  }
}, true))
