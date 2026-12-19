const live = require('../../utils/live.js')
const store = require('../../utils/store.js')
const { collectProjects } = require('../../utils/projects.js')
const { workspaceKey, readWorkspace, saveEntry } = require('../../utils/workspace.js')

const groups = { all: '全部', saved: '感兴趣', talking: '已沟通', working: '合作中', done: '已结束' }
const levels = ['未标记', '重点跟进', '待沟通', '暂缓']

function buildRows (me, isClient) {
  const local = readWorkspace(me)
  const threads = store.getConvs()
  const trials = collectProjects(threads, isClient)
  const items = new Map()
  const ensure = id => {
    if (!items.has(id)) items.set(id, { id, saved: false, threads: [] })
    return items.get(id)
  }
  const saved = isClient ? me.savedTalents : store.favNeeds().map(item => item.id)
  for (const id of saved || []) ensure(id).saved = true
  for (const thread of threads) {
    if (!thread.messages.length) continue
    const row = ensure(isClient ? thread.provider_id : thread.need_id)
    const trial = trials.filter(item => item.cid === thread.id).sort((first, second) => second.id - first.id)[0]
    const active = ['working', 'submitted', 'revision'].includes(trial?.state)
    const ended = ['accepted', 'rated', 'stopped', 'declined'].includes(trial?.state) || (!trial && thread.withdrawn)
    row.threads.push({ id: thread.id, title: thread.needTitle, active, ended,
      label: thread.blocked ? '已暂停沟通' : trial?.label || (ended ? '招募已结束' : '已沟通') })
  }
  const rows = []
  for (const row of items.values()) {
    const item = isClient ? store.getProvider(row.id) : store.getNeed(row.id)
    if (!item) continue
    const active = row.threads.some(thread => thread.active)
    const ended = row.threads.length ? row.threads.every(thread => thread.ended) : !isClient && !item.isOpen
    const group = active ? 'working' : ended ? 'done' : row.threads.length ? 'talking' : 'saved'
    const notes = local['track:' + row.id] || {}
    rows.push({ ...row, group, status: groups[group], level: levels[notes.level] ? notes.level : 0, note: notes.note || '',
      name: isClient ? item.name : item.title, subtitle: isClient ? item.role : item.company,
      price: isClient ? item.price || '面议' : item.budget, skills: (item.techLabels || []).join('、') || '待沟通',
      service: (item.provisionLabels || []).join('、') || '待确认', availability: isClient ? item.availability : item.statusLabel,
      proof: isClient ? `${item.caseCount} 个案例 · ${item.completed || 0} 次验收 · ${item.partnerCount || 0} 家合作企业` : item.categoryLabel })
  }
  return rows.sort((first, second) => Number(second.level === 1) - Number(first.level === 1))
}

Page(live({
  data: { group: 'all', tabs: [], list: [], levels, selected: [], comparison: [], editing: '', note: '', level: 0 },

  onShow () {
    const me = store.getMe()
    const key = workspaceKey(me)
    if (key !== this.owner) {
      this.owner = key
      this.setData({ group: 'all', selected: [], editing: '', note: '', level: 0 })
    }
    wx.setNavigationBarTitle({ title: this.data.isClient ? '人才跟进' : '我的项目' })
    this.rows = buildRows(me, this.data.isClient)
    this.display(this.data.group, this.data.selected)
  },

  async onPullDownRefresh () {
    try { await this.onShow() } finally { wx.stopPullDownRefresh() }
  },

  display (group, selected) {
    const matches = (row, key) => key === 'all' || (key === 'saved' ? row.saved : row.group === key)
    const tabs = Object.keys(groups).map(key => ({ key, label: groups[key], count: this.rows.filter(row => matches(row, key)).length }))
    const comparison = this.rows.filter(row => selected.includes(row.id))
    const list = this.rows.filter(row => matches(row, group)).map(row => ({ ...row, chosen: selected.includes(row.id) }))
    this.setData({ tabs, list, group, comparison, selected: comparison.map(row => row.id) })
  },

  changeGroup (event) { this.display(event.currentTarget.dataset.key, this.data.selected) },

  select (event) {
    const id = event.currentTarget.dataset.id
    if (!this.data.isClient || !this.rows.some(row => row.id === id)) return
    const selected = this.data.selected
    if (!selected.includes(id) && selected.length >= 2) return wx.showToast({ title: '请先移除一人', icon: 'none' })
    this.display(this.data.group, selected.includes(id) ? selected.filter(value => value !== id) : selected.concat(id))
  },

  edit (event) {
    const row = this.data.list.find(item => item.id === event.currentTarget.dataset.id)
    if (row) this.setData({ editing: row.id, note: row.note, level: row.level })
  },
  input (event) { this.setData({ note: event.detail.value }) },
  mark (event) { this.setData({ level: Number(event.detail.value) }) },
  cancel () { this.setData({ editing: '', note: '', level: 0 }) },
  save () {
    const { editing, note, level } = this.data
    const me = store.getMe()
    if (this.owner !== workspaceKey(me) || !this.rows.some(item => item.id === editing) || !levels[level]) return
    if (!saveEntry(me, 'track:' + editing, { note: note.trim().slice(0, 200), level })) return
    this.cancel()
    this.rows = buildRows(me, this.data.isClient)
    this.display(this.data.group, this.data.selected)
  },
  open (event) {
    const id = event.currentTarget.dataset.id
    if (!this.rows.some(item => item.id === id)) return
    wx.navigateTo({ url: (this.data.isClient ? '/pages/provider/index?id=' : '/pages/needs/detail/index?id=') + encodeURIComponent(id) })
  },
  chat (event) {
    const cid = event.currentTarget.dataset.id
    if (this.rows.some(row => row.threads.some(thread => thread.id === cid))) wx.navigateTo({ url: '/pages/chat/index?cid=' + encodeURIComponent(cid) })
  },
  browse () { wx.switchTab({ url: '/pages/needs/list/index' }) }
}, true))
