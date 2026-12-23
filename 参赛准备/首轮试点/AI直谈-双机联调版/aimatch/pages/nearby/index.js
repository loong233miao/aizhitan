const live = require('../../utils/live.js')
const store = require('../../utils/store.js')
const geo = require('../../utils/geo.js')
const search = require('../../utils/search.js')

const RADII = [5, 10, 30, 50, 100]

Page(live({
  data: {
    messageNotice: null,
    kind: 'providers',
    radius: 30,
    radiusOptions: RADII.map(km => ({ km, label: km + ' km' })),
    list: [],
    onsiteOnly: false,
    kw: '',
    queryHints: [],
    originLabel: ''
  },

  onShow () {
    this.setData({ kind: this.data.isClient ? 'providers' : 'companies' })
    wx.setNavigationBarTitle({ title: this.data.isClient ? '附近人才' : '附近企业' })
    this.refresh()
  },

  refresh () {
    const me = store.getMe()
    const own = me.role === 'client'
      ? store.getCompany(me.company_id)
      : store.getProvider(me.provider_id)
    const origin = this.origin || (own && own.location)
    this.setData({
      originLabel: !origin ? '未设置位置' : origin.source === 'demo' ? '示例位置' : this.origin ? '当前位置' : '已保存位置'
    })

    const list = this.data.kind === 'providers'
      ? store.getProviders('all').filter(item => {
          if (item.communicationPaused || (me.role === 'provider' && item.id === me.provider_id)) return false
          if (!item.locationVisible || item.distanceKm === null || item.distanceKm > this.data.radius) return false
          if (this.data.onsiteOnly && (!item.canVisit || item.distanceKm > (item.travelKm || 0))) return false
          return true
        }).map(item => Object.assign({}, item, {
          distanceLabel: Math.max(1, Math.round(item.distanceKm)) + ' km'
        }))
      : store.getCompanies('').filter(item => {
          if (item.communicationPaused || (me.role === 'client' && item.id === me.company_id)) return false
          if (!item.locationVisible || item.distanceKm === null || item.distanceKm > this.data.radius) return false
          return !this.data.onsiteOnly || item.onsiteMeeting
        }).map(item => Object.assign({}, item, {
          distanceLabel: Math.max(1, Math.round(item.distanceKm)) + ' km'
        }))

    const keyword = (this.data.kw || '').trim()
    const results = search.rank(keyword, list, item => this.data.kind === 'providers'
      ? [item.name, item.role, item.org, item.city, item.exp, item.techLabels, item.sceneLabels, item.cases.map(project => [project.title, project.what, project.mine, project.techLabels])]
      : [item.name, item.city, item.intro, item.industryLabel, item.needs.map(need => [need.title, need.desc, need.sceneLabels, need.techLabels])])

    results.sort((a, b) => a.distanceKm - b.distanceKm)
    if (this.data.kind === 'providers') {
      for (const person of results) person.leadCase = search.leadCase(person, keyword)
    }
    this.setData({ list: results, queryHints: search.describe(keyword) })
  },

  async onLocate () {
    try {
      const origin = await geo.currentLocation()
      this.origin = origin
      await store.sync(origin)
      this.setData({ originLabel: '当前位置' }, () => this.refresh())
    } catch (error) {
      wx.showToast({ icon: 'none', title: '定位未开启，可到设置中允许定位' })
    }
  },

  onRadius (e) {
    this.setData({ radius: Number(e.currentTarget.dataset.km) }, () => this.refresh())
  },

  onOnsite () {
    this.setData({ onsiteOnly: !this.data.onsiteOnly }, () => this.refresh())
  },

  onSearch (e) {
    this.setData({ kw: e.detail.value }, () => this.refresh())
  },

  onOpen (e) {
    const url = this.data.kind === 'providers'
      ? '/pages/provider/index?id=' + e.currentTarget.dataset.id
      : '/pages/company/index?id=' + e.currentTarget.dataset.id
    wx.navigateTo({ url })
  }
}, true, { messageBanner: true }))
