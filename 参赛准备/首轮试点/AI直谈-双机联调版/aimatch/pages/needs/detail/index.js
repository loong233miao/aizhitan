const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')

Page(live({
  data: {
    need: null,
    isMine: false,
    btnText: '立即沟通',
    btnOff: false,
    // 带案例联系的弹层
    sheetShow: false,
    cases: [],
    pickedId: '',
    note: ''
  },

  onLoad (q) {
    this.needId = q.id
  },

  onShow () {
    this.renderNeeds()
  },

  onToggle () {
    return store.toggleNeed(this, this.needId)
  },

  onReport () { require('../../../utils/report.js')('need', this.needId) },

  onEditTags () {
    if (this.data.isMine) wx.navigateTo({ url: '/pages/needs/publish/index?editTags=' + this.needId })
  },

  renderNeeds () {
    const need = store.getNeed(this.needId)
    if (!need) {
      wx.showToast({ title: '需求不见了', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 800)
      return
    }
    const me = store.getMe()
    const isMine = !!need.is_mine
    const myCases = isMine ? [] : store.getCasesByProvider(me.provider_id)

    const existing = store.getConvs().find(c => c.need_id === need.id)
    let btnText = existing ? '继续沟通' : '立即沟通'
    let btnOff = false
    if (isMine) {
      btnText = need.chatting > 0 ? '查看沟通 · ' + need.chatting + ' 人' : need.isOpen ? '查看匹配人才' : '管理需求'
    } else if (me.role === 'client') {
      btnText = store.online ? '企业方浏览中' : '切换为求职者沟通'
      btnOff = store.online
    } else if (!need.isOpen && !existing) {
      btnText = need.verificationPaused ? '待认证 · 暂停招募' : need.moderated ? '平台已下架' : '该需求已撤销'
      btnOff = true
    }

    this.setData({ need, isMine, btnText, btnOff, cases: myCases })
    wx.setNavigationBarTitle({ title: '需求详情' })
  },

  async onFav () {
    const r = await store.execute('toggleFav', { needId: this.needId })
    if (!r) return
    wx.showToast({ title: r.fav ? '已收藏' : '已取消收藏', icon: 'none' })
    this.onShow()
  },

  onCompany () {
    const need = this.data.need
    if (need) wx.navigateTo({ url: '/pages/company/index?id=' + need.company_id })
  },

  onMatch () {
    if (!this.data.isMine || !this.data.need.isOpen) return
    getApp().matchNeed = this.needId
    wx.switchTab({ url: '/pages/needs/list/index' })
  },

  async onPrimary () {
    if (this.data.btnOff) return
    if (this.data.isMine) {
      if (!this.data.need.chatting) {
        if (this.data.need.isOpen) return this.onMatch()
        return wx.navigateTo({ url: '/pages/me/needs/index' })
      }
      getApp().focusNeed = this.needId
      wx.switchTab({ url: '/pages/messages/list/index' })
      return
    }
    if (this.data.isClient) {
      if (!await store.execute('switchRole', { role: 'provider' })) return
      await this.onShow()
    }
    if (this.opening) return
    this.opening = true
    const result = await store.execute('direct', { needId: this.needId })
    this.opening = false
    if (result) wx.navigateTo({ url: '/pages/chat/index?cid=' + result.id })
  },

  /* ---------- 带案例联系 ---------- */

  openSheet () {
    this.setData({
      sheetShow: true,
      pickedId: this.data.cases.length ? this.data.cases[0].id : '',
      note: ''
    })
  },

  closeSheet () {
    this.setData({ sheetShow: false })
  },

  noop () {},

  onPickCase (e) {
    this.setData({ pickedId: e.currentTarget.dataset.id })
  },

  onNote (e) {
    this.setData({ note: e.detail.value })
  },

  async onSendCase () {
    if (!this.data.pickedId) {
      wx.showToast({ title: '先选一条案例', icon: 'none' })
      return
    }
    if (this.opening) return
    this.opening = true
    const r = await store.execute('withCase', { needId: this.needId, caseId: this.data.pickedId, note: this.data.note })
    this.opening = false
    if (!r) return
    this.setData({ sheetShow: false })
    wx.navigateTo({ url: '/pages/chat/index?cid=' + r.id })
  }
}, true))
