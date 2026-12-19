const store = require('../../utils/store.js')
const { PRIVACY_VERSION } = require('../../config/constants.js')
const { saveAvatar, selectedAvatar } = require('../../utils/avatar.js')
const nav = require('../../utils/nav.js')

Page({
  data: {
    screen: 'splash', navTotal: 64, role: '', clientSelected: false, company: '', nickname: '', direction: '', avatar: '',
    accepted: false, submitting: false, error: ''
  },

  onLoad (query = {}) {
    this.setData({ navTotal: nav.metrics().navTotal })
    this.connect(query.register !== '1')
  },

  onUnload () {
    clearTimeout(this.clock)
    this.closed = true
  },

  async connect (animate) {
    if (this.connecting) return
    this.connecting = true
    this.setData({ screen: animate ? 'splash' : 'connecting', error: '' })
    const delay = animate ? new Promise(resolve => {
      this.clock = setTimeout(() => {
        if (!this.finished) this.setData({ screen: 'connecting' })
        resolve()
      }, 1500)
    }) : Promise.resolve()
    try {
      const view = await store.sync()
      this.finished = true
      await delay
      if (this.closed) return
      if (view.registrationRequired) this.setData({ screen: 'register' })
      else this.enter()
    } catch (error) {
      this.finished = true
      await delay
      if (!this.closed) this.setData({ screen: 'error', error: '暂时无法连接，请检查网络后重试。' })
    } finally {
      this.connecting = false
    }
  },

  onRetry () {
    this.connect(false)
  },

  enter () {
    wx.switchTab({ url: '/pages/needs/list/index', fail: () => {
      this.setData({ screen: 'error', error: '首页未打开，请重试。', submitting: false })
    } })
  },

  onRole (event) {
    if (this.data.submitting) return
    const role = event.currentTarget.dataset.role
    if (role !== this.data.role) this.setData({ role, clientSelected: role === 'client', accepted: false, avatar: '' })
  },

  onField (event) {
    this.setData({ [event.currentTarget.dataset.field]: event.detail.value })
  },

  onAvatar (event) {
    const avatar = selectedAvatar(event)
    if (avatar && !this.data.submitting) this.setData({ avatar })
  },

  onAccept (event) {
    this.setData({ accepted: event.detail.value.includes('public') })
  },

  async onRegister () {
    const { role, company, nickname, direction, avatar, accepted, submitting } = this.data
    if (submitting || this.data.screen !== 'register') return
    const client = role === 'client'
    const name = (client ? company : nickname).trim()
    const warn = title => wx.showToast({ title, icon: 'none' })
    if (!role) return warn('请先选择身份')
    if (!name) return warn(client ? '请填写企业名称' : '请填写展示名称')
    if (!client && !direction.trim()) return warn('请填写期望方向')
    if (!accepted) return warn('请先阅读并确认试用协议与隐私说明')
    this.setData({ submitting: true })
    const result = await store.execute('register', { role, name, direction: client ? '' : direction.trim(), accepted, policy: PRIVACY_VERSION })
    if (!result) return this.setData({ submitting: false })
    if (avatar && !result.existing && !await saveAvatar(avatar)) {
      wx.showModal({ title: '注册成功，头像暂未保存', content: '进入「我的」点头像，可以重新上传。', showCancel: false, complete: () => this.enter() })
      return
    }
    this.enter()
  }
})
