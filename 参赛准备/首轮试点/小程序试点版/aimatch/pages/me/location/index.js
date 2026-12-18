const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')
const geo = require('../../../utils/geo.js')

const TRAVEL_RANGES = [5, 10, 30, 50, 100, 200]

Page(live({
  data: {
    city: '',
    role: 'client',
    locationVisible: true,
    onsiteMeeting: true,
    canVisit: true,
    travelKm: 30,
    travelRanges: TRAVEL_RANGES,
    locationLabel: '尚未读取位置',
    submitting: false
  },

  onShow () {
    if (this.initialized) return
    this.initialized = true
    const me = store.getMe()
    const client = me.role === 'client'
    const entity = client ? store.getCompany(me.company_id) : store.getProvider(me.provider_id)
    this.location = entity && entity.location && entity.location.source === 'wx' ? entity.location : null
    this.setData({
      role: me.role,
      city: (entity && entity.city) || '',
      locationVisible: entity ? !!entity.locationVisible : true,
      onsiteMeeting: entity ? !!entity.onsiteMeeting : true,
      canVisit: entity ? !!entity.canVisit : false,
      travelKm: entity && entity.travelKm ? entity.travelKm : 30,
      locationLabel: this.location ? '已读取当前位置' : entity && entity.location ? '示例位置，仅供演示' : '尚未读取位置'
    })
    wx.setNavigationBarTitle({ title: '线下见面与位置' })
  },

  onCity (e) {
    this.setData({ city: e.detail.value })
  },

  onToggleVisible () {
    this.setData({ locationVisible: !this.data.locationVisible })
  },

  onToggleOnsite () {
    if (this.data.role === 'client') {
      this.setData({ onsiteMeeting: !this.data.onsiteMeeting })
      return
    }
    this.setData({ canVisit: !this.data.canVisit })
  },

  onTravelRange (e) {
    this.setData({ travelKm: Number(e.currentTarget.dataset.km) })
  },

  async onReadLocation () {
    try {
      this.location = await geo.currentLocation()
      this.setData({ locationLabel: '已读取当前位置' })
      wx.showToast({ title: '定位成功', icon: 'success' })
    } catch (error) {
      wx.showModal({ title: '无法获取位置', content: '请允许微信使用位置信息，并在小程序隐私保护指引中开启定位权限。', showCancel: false })
    }
  },

  async onSave () {
    if (this.data.submitting) return
    if (!this.data.city.trim()) {
      wx.showToast({ icon: 'none', title: '请填写所在城市' })
      return
    }
    if (this.data.locationVisible && !this.location) {
      wx.showToast({ icon: 'none', title: '开启附近展示前，请先读取位置' })
      return
    }
    this.setData({ submitting: true })
    const result = await store.execute('setLocation', {
      city: this.data.city.trim(),
      location: this.location,
      visible: this.data.locationVisible,
      onsiteMeeting: this.data.onsiteMeeting,
      onsite: this.data.canVisit,
      travelKm: this.data.travelKm
    })
    if (!result) return this.setData({ submitting: false })
    wx.showToast({ title: '设置已保存', icon: 'success' })
    setTimeout(() => wx.navigateBack(), 500)
  }
}))
