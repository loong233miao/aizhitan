const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')
const { contactFields, contactValue } = require('../../../utils/resume.js')

Page(live({
  data: { fields: [], editing: null, value: '', saving: false, error: '' },

  onLoad (query = {}) {
    this.key = query.key
  },

  onShow () {
    const summary = store.getMe().contactSummary || {}
    const fields = contactFields.map(item => ({ ...item, masked: summary[item.key] || '' }))
    const editing = fields.find(item => item.key === this.key) || null
    this.setData({ fields, editing })
    if (editing) wx.setNavigationBarTitle({ title: (editing.masked ? '更换' : '填写') + editing.label })
  },

  onEdit (event) {
    wx.navigateTo({ url: '/pages/me/contact/index?key=' + event.currentTarget.dataset.key })
  },

  onInput (event) {
    this.setData({ value: event.detail.value, error: '' })
  },

  onDelete () {
    if (this.data.saving || !this.data.editing.masked) return
    wx.showModal({ title: '删除' + this.data.editing.label + '？', content: '删除后如需使用，请重新填写。',
      confirmText: '删除', confirmColor: '#bd4141', success: result => { if (result.confirm) this.submit('') } })
  },

  onSave () {
    const { editing, value } = this.data
    try {
      const checked = contactValue(editing.key, value)
      if (!checked) throw new Error('请填写' + editing.label)
      return this.submit(checked)
    } catch (error) {
      this.setData({ error: error.message })
    }
  },

  async submit (value) {
    if (this.data.saving) return
    this.setData({ saving: true })
    const result = await store.execute('setContact', { key: this.data.editing.key, value })
    if (!result) return this.setData({ saving: false })
    this.setData({ value: '' })
    wx.navigateBack()
    wx.showToast({ title: value ? '已保存' : '已删除', icon: 'success' })
  }
}))
