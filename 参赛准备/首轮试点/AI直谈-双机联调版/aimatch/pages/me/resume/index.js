const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')
const { TECHS, avaColor } = require('../../../config/constants.js')
const { degrees, experience, resumeFields } = require('../../../utils/resume.js')
const { selectedAvatar, saveAvatar } = require('../../../utils/avatar.js')

const sections = {
  basic: { title: '个人信息' },
  intent: { title: '求职意向与报价' },
  exp: { title: '个人优势', max: 1000, hint: '你能帮企业解决什么问题？可以写熟悉的业务、技术和做过的项目。' },
  skills: { title: '专业技能' },
  work: { title: '工作与实习经历', max: 1000, hint: '按时间分段填写单位、岗位、负责的工作和成果。' },
  education: { title: '教育经历' },
  honors: { title: '所获荣誉', max: 600, hint: '可按年份分行填写比赛名称、奖项和个人贡献。' },
  certificates: { title: '资格证书', max: 400, hint: '填写证书名称、发证机构和取得年份，无需填写证件号码。' }
}

function overview (form, profile) {
  const titles = {
    exp: form.exp,
    intent: [form.role, form.quote ? form.quote + ' 元起' : '面议'].filter(Boolean).join(' · '),
    meeting: profile.canVisit ? '可线下见面' + (profile.travelKm ? ' · ' + profile.travelKm + ' km 内可上门' : '') : '暂不约线下见面',
    skills: profile.techLabels.join('、'),
    work: form.work, education: profile.education, honors: form.honors, certificates: form.certificates
  }
  return Object.keys(titles).map(key => ({ key, title: key === 'meeting' ? '线下见面与上门' : sections[key].title, text: titles[key] }))
}

function choices (items) {
  return items.map(item => item || '暂不填写')
}

function skills (selected) {
  return TECHS.map(option => ({ ...option, on: selected.includes(option.value) }))
}

Page(live({
  data: {
    form: null, skills: [], degrees: choices(degrees), experience: choices(experience),
    degreeIndex: 0, yearsIndex: 0, saving: false, uploading: false, section: '', editor: null,
    cards: [], projects: [], me: {}, summary: '', contactLine: '', avatarColor: '', graduationYears: [], graduationIndex: 0,
    progress: 0, nextSection: '', nextLabel: '', firstResume: false
  },

  onLoad (query = {}) {
    const section = Object.keys(sections).includes(query.section) ? query.section : ''
    if (section) {
      this.setData({ section, editor: sections[section] })
      wx.setNavigationBarTitle({ title: sections[section].title })
    }
  },

  onShow () {
    if (this.data.isClient) {
      wx.showToast({ title: '仅求职者可编辑简历', icon: 'none' })
      wx.navigateBack()
      return
    }
    const me = store.getMe()
    const profile = store.getProvider(me.provider_id)
    const contacts = me.contactSummary || {}
    const contactLine = [contacts.phone, contacts.wechat, contacts.email].filter(Boolean).join('  ·  ')
    this.setData({ me, contactLine, avatarColor: avaColor(me.color) })
    if (this.data.form && (this.data.section || this.dirty)) return
    const years = (profile.years || '').replace(/\s/g, '')
    const previousPrice = /^(\d+)K\s*起$/.exec(profile.price)
    const form = {
      name: profile.pilot ? '' : profile.name, role: profile.pilot ? '' : profile.role,
      city: profile.city || '', school: profile.school || '', major: profile.major || '',
      degree: profile.degree || '', years: experience.includes(years) ? years : '',
      graduation: profile.graduation || '', work: profile.work || '', honors: profile.honors || '', certificates: profile.certificates || '',
      exp: profile.exp || '', quote: profile.quote || (previousPrice ? previousPrice[1] + '000' : ''),
      techs: profile.techs || [], remote: profile.provisions.includes('remote'), visible: !!profile.visible
    }
    const graduationYears = ['暂不填写']
    for (let year = new Date().getFullYear() + 12; year >= 1950; year--) graduationYears.push(String(year))
    const tasks = [['basic', '个人信息', form.name && form.city], ['intent', '求职意向', form.role], ['exp', '个人优势', form.exp],
      ['skills', '专业技能', form.techs.length], ['education', '教育经历', form.school || form.degree], ['projects', '项目经历', profile.caseCount]]
    const missing = tasks.filter(task => !task[2])
    this.setData({ form, skills: skills(form.techs), degreeIndex: degrees.indexOf(form.degree), yearsIndex: experience.indexOf(form.years),
      summary: [form.years, form.degree, form.graduation && form.graduation + ' 届', form.city].filter(Boolean).join(' · '),
      firstResume: !form.name || !form.role, cards: overview(form, profile), projects: profile.cases,
      progress: Math.round(100 * (1 - missing.length / tasks.length)), nextSection: missing.length ? missing[0][0] : '',
      nextLabel: missing.length ? missing[0][1] : '', graduationYears, graduationIndex: Math.max(0, graduationYears.indexOf(form.graduation)) }, () => {
      if (this.data.section === 'intent') wx.pageScrollTo({ selector: '#intent', duration: 0 })
    })
  },

  onOpen (event) {
    const section = event.currentTarget.dataset.section
    if (section === 'meeting') return wx.navigateTo({ url: '/pages/me/location/index' })
    if (section === 'projects') return wx.navigateTo({ url: '/pages/me/case/index' })
    if (section === 'contact') return wx.navigateTo({ url: '/pages/me/contact/index' })
    wx.navigateTo({ url: '/pages/me/resume/index?section=' + section })
  },

  onPrivacy () {
    if (this.data.isClient || this.privacyBusy) return
    const restricted = !this.data.me.resumePrivate
    this.privacyBusy = true
    wx.showModal({ title: restricted ? '仅向授权企业展示详情？' : '向所有可见企业公开详情？',
      content: restricted ? '学校、专业、毕业年份、实习、荣誉和证书将隐藏。可在聊天中单独授权企业。基本资料、个人优势、技能和项目案例仍展示。' : '这些详细信息会重新向企业展示，单独授权名单将清空。联系方式仍需双方同意交换。',
      confirmText: restricted ? '开启保护' : '确认公开', confirmColor: '#007c74',
      success: async choice => {
        if (!choice.confirm) return
        const saved = await store.execute('resumePrivacy', { restricted })
        if (saved) this.setData({ me: store.getMe() })
      }, complete: () => { this.privacyBusy = false } })
  },

  onPreview () {
    wx.navigateTo({ url: '/pages/provider/index?id=' + this.data.me.provider_id })
  },

  async onAvatar (event) {
    if (!store.online || this.data.uploading || this.data.saving) return
    const path = selectedAvatar(event)
    if (!path) return
    this.setData({ uploading: true })
    try {
      if (await saveAvatar(path)) {
        this.setData({ me: store.getMe() })
        wx.showToast({ title: '头像已保存', icon: 'success' })
      }
    } finally {
      this.setData({ uploading: false })
    }
  },

  onField (event) {
    this.dirty = true
    const key = event.currentTarget.dataset.key
    this.setData({ ['form.' + key]: event.detail.value })
  },

  onChoice (event) {
    const key = event.currentTarget.dataset.key
    const index = Number(event.detail.value)
    const values = key === 'degree' ? degrees : key === 'graduation' ? this.data.graduationYears : experience
    this.setData({ ['form.' + key]: index ? values[index] : '', [key + 'Index']: index })
  },

  onSkill (event) {
    const value = event.currentTarget.dataset.value
    const selected = this.data.form.techs
    const next = selected.includes(value) ? selected.filter(item => item !== value) : selected.concat(value)
    this.setData({ 'form.techs': next, skills: skills(next) })
  },

  async onSave () {
    if (this.data.saving || this.data.uploading || this.data.isClient || !this.data.form) return
    const form = this.data.form
    try {
      resumeFields(form)
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' })
      wx.pageScrollTo({ scrollTop: 0, duration: 200 })
      return
    }
    this.setData({ saving: true })
    const result = await store.execute('updateResume', form)
    if (!result) return this.setData({ saving: false })
    wx.showToast({ title: '简历已保存', icon: 'success' })
    wx.navigateBack()
  }
}))
