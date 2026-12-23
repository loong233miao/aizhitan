const store = require('./store.js')
const incomingMessage = require('./incoming-message.js')

module.exports = function live (page, poll = false, { messageBanner = false } = {}) {
  const render = page.onShow
  const hide = function () {
    // 清掉定时器拦不住已发出的请求。页面再打开时，要丢掉上次的响应。
    this._generation = (this._generation || 0) + 1
    clearTimeout(this._timer)
  }
  page.onHide = function () {
    hide.call(this)
    if (messageBanner) incomingMessage.clear(this)
    if (this.onLeave) this.onLeave(false)
  }
  page.onUnload = function () {
    hide.call(this)
    if (messageBanner) incomingMessage.clear(this)
    if (this.onLeave) this.onLeave(true)
  }
  page.onShow = async function () {
    hide.call(this)
    const generation = this._generation
    const update = async first => {
      try {
        const view = await store.sync()
        if (generation !== this._generation) return
        if (view.registrationRequired) {
          if (messageBanner) incomingMessage.clear(this)
          wx.reLaunch({ url: '/pages/welcome/index?register=1' })
          return
        }
        if (first || view.revision !== this._revision) {
          this._revision = view.revision
          this.setData({ online: store.online, isClient: view.me.role === 'client', ready: true })
          if (render) render.call(this)
          getApp().syncBadge()
        }
        if (messageBanner && store.online) incomingMessage.update(this, view)
        this._failed = false
      } catch (e) {
        if (generation !== this._generation) return
        if (messageBanner && this.data.messageNotice) this.setData({ messageNotice: null })
        if (first || !this._failed) wx.showToast({ icon: 'none', title: e.message || '连接失败，请重新进入' })
        this._failed = true
        if (!this.data.ready) return
      }
      if (generation === this._generation && poll && store.online) {
        this._timer = setTimeout(() => update(false), this._failed ? 15000 : 5000)
      }
    }
    return update(true)
  }
  return page
}
