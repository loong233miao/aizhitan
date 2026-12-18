const live = require('../../../utils/live.js')
const store = require('../../../utils/store.js')
const C = require('../../../config/constants.js')
const { projectScenes } = require('../../../utils/search.js')

Page(live({
  data: {
    fields: [
      { key: 'title', label: '项目名称', hint: '如药盒批号核对、产品短片或企业官网', max: 40 },
      { key: 'what', label: '解决了什么问题', hint: '原来的流程和试做方法', max: 200 },
      { key: 'mine', label: '我负责的部分', hint: '如采集样本、训练模型', max: 100 },
      { key: 'metric', label: '验证结果（选填）', hint: '如样品测试结果、成片时长、适配设备', max: 100 },
      { key: 'proof', label: '可提供的材料（选填）', hint: '如脱敏测试报告、已授权样片或网页预览', max: 80 }
    ],
    groups: [
      { key: 'result', label: '项目阶段', options: C.RESULTS },
      { key: 'techs', label: '使用技术（选填）', options: C.TECHS, multi: true }
    ],
    submitting: false
  },

  onLoad () {
    this.values = {}
  },

  onInput (e) {
    this.values[e.currentTarget.dataset.key] = e.detail.value
  },

  onToggle (e) {
    const { group, value } = e.currentTarget.dataset
    const entry = this.data.groups[group]
    const options = entry.options.map(item => Object.assign({}, item, {
      selected: item.value === value ? !item.selected : entry.multi && !!item.selected
    }))
    this.setData({ ['groups[' + group + '].options']: options })
  },

  async onSave () {
    if (this.data.submitting) return
    const record = Object.assign({}, this.values)
    for (const group of this.data.groups) {
      const selected = group.options.filter(o => o.selected).map(o => o.value)
      record[group.key] = group.multi ? selected : selected[0]
    }
    for (const field of this.data.fields.slice(0, 3)) {
      if ((record[field.key] || '').trim().length < 2) {
        wx.showToast({ icon: 'none', title: field.label + '至少填两个字' })
        return
      }
    }
    record.scenes = projectScenes([record.title, record.what, record.mine].join(' '))
    this.setData({ submitting: true })
    const result = await store.execute('addCase', record)
    if (!result) return this.setData({ submitting: false })
    wx.showToast({ title: '案例已添加' })
    wx.navigateBack()
  }
}))
