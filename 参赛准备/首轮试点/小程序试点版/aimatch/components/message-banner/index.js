Component({
  properties: {
    offset: Number,
    notice: {
      type: Object,
      value: null,
      observer (notice) {
        clearTimeout(this.dismissTimer)
        this.setData({ visible: Boolean(notice) })
        if (notice) this.dismissTimer = setTimeout(() => this.dismiss(), 7000)
      }
    }
  },
  data: { visible: false },
  lifetimes: {
    detached () { clearTimeout(this.dismissTimer) }
  },
  methods: {
    dismiss () {
      clearTimeout(this.dismissTimer)
      this.setData({ visible: false })
    },
    open () {
      if (!this.data.visible || !this.data.notice) return
      const { cid } = this.data.notice
      this.dismiss()
      wx.navigateTo({
        url: '/pages/chat/index?cid=' + encodeURIComponent(cid),
        fail: () => wx.showToast({ title: '请从「消息」打开会话', icon: 'none' })
      })
    }
  }
})
