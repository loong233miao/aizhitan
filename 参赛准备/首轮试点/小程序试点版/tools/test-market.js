const { test } = require('node:test')
const assert = require('node:assert/strict')
const room = require('../cloudfunctions/aimatch/utils/room')
const displayView = require('../aimatch/utils/identities')
const store = require('../aimatch/utils/store')
const { draftKey, readDraft } = require('../aimatch/utils/proposal')
const memory = new Map()
const { verified } = require('./verification-fixture')
const localRoom = require('../aimatch/utils/room')
async function resetVerified (context) {
  const fresh = localRoom.fresh
  const replacement = context.mock.method(localRoom, 'fresh', () => verified(fresh(false)))
  await store.execute('reset')
  replacement.mock.restore()
}
global.wx = {
  getStorageSync: key => memory.get(key),
  setStorageSync: (key, value) => memory.set(key, structuredClone(value)),
  removeStorageSync: key => memory.delete(key),
  showToast () {}, redirectTo () {}, pageScrollTo () {}, setNavigationBarTitle () {},
  showModal: options => options.success({ confirm: false })
}
global.getApp = () => ({ syncBadge () {} })

function page (route) {
  let screen
  global.Page = options => { screen = options }
  const entry = require.resolve('../aimatch/pages/' + route + '/index.js')
  delete require.cache[entry]
  require(entry)
  screen.setData = (patch, callback) => {
    Object.assign(screen.data, patch)
    if (callback) callback()
  }
  return screen
}

test('简历校验失败不替换资料，首次保存不带入模拟信息，更新不丢案例和位置设置', () => {
  const state = room.fresh(true)
  const proposed = { name: ' 小禾 ', role: 'AI 应用开发', degree: '本科', years: '在校生', techs: ['rag'], remote: true }
  for (const patch of [{ name: '  ' }, { role: '' }, { quote: '8.3' }, { techs: ['unknown'] }, { exp: '字'.repeat(1001) }]) {
    const previous = structuredClone(state.providers)
    assert.throws(() => room.apply(state, 'provider', 'updateResume', { ...proposed, ...patch }))
    assert.deepEqual(state.providers, previous)
  }
  room.apply(state, 'provider', 'updateResume', { ...proposed, id: 'p2', cases: ['fake'], locationVisible: true })
  const clientView = () => displayView(room.snapshot(state, 'client')).providers[0]
  assert.equal(clientView().id, 'p1')
  assert.equal(clientView().name, '小禾')
  assert.equal(clientView().pilot, undefined)
  assert.equal(clientView().city, '')
  assert.equal(clientView().price, '面议')
  assert.equal(clientView().locationVisible, false)
  assert.deepEqual(clientView().cases, [])
  assert.deepEqual(clientView().provisions, ['remote'])
  const example = room.apply(state, 'provider', 'addCase', { title: '客服助手', result: 'preview', what: '知识问答', mine: '数据整理', scenes: ['support'], techs: ['rag'] })
  room.apply(state, 'provider', 'setLocation', { city: '南昌', location: { latitude: 28, longitude: 115 }, visible: false, onsite: true, travelKm: 30 })
  room.apply(state, 'provider', 'updateResume', { ...proposed, city: '南昌', remote: false, visible: true, exp: '字'.repeat(1000) })
  assert.deepEqual(clientView().cases, [example.id])
  assert.deepEqual(clientView().provisions, ['onsite'])
  assert.equal(clientView().location, undefined)
  assert.equal(clientView().visible, true)
  assert.equal(clientView().exp.length, 1000)
})

test('聊天从补填、取消确认到同意交换和停止共享，只有点击复制才写入剪贴板', async context => {
  const screens = []
  const dialogs = []
  const copies = []
  let consent = true
  let actionIndex = 0
  wx.navigateTo = options => screens.push(options.url)
  wx.setClipboardData = options => copies.push(options.data)
  wx.showActionSheet = options => options.success({ tapIndex: actionIndex })
  context.mock.method(wx, 'showModal', options => {
    dialogs.push(options)
    options.success({ confirm: consent })
  })
  context.after(async () => {
    delete wx.navigateTo
    delete wx.setClipboardData
    delete wx.showActionSheet
    await store.execute('reset')
  })
  await store.execute('reset')
  const need = await store.execute('addNeed', { title: '企业介绍页面开发', category: 'small', negotiable: true,
    desc: '制作一个手机和电脑均可访问的企业展示网站，交付源码和说明。' })
  await store.execute('switchRole', { role: 'provider' })
  const { id: cid } = await store.execute('direct', { needId: need.id })
  const chat = page('chat')
  chat.onLoad({ cid })
  await chat.onShow()
  const tap = (id = 0, decision) => chat.onContact({ currentTarget: { dataset: { key: 'wechat', id, decision, source: decision ? 'card' : 'toolbar' } } })
  await tap()
  assert.equal(screens.pop(), '/pages/me/contact/index?key=wechat')
  await store.execute('setContact', { key: 'wechat', value: 'demo_person' })
  await chat.onShow()
  consent = false
  await tap()
  assert.equal(chat.data.msgs.length, 0)
  consent = true
  await Promise.all([tap(), tap()])
  assert.equal(chat.data.msgs.length, 1)
  assert.equal(chat.data.exchanges[0].title, '微信已申请')
  assert.equal(chat.data.exchanges[1].title, '换手机号')
  const id = chat.data.msgs[0].id
  await tap(id)
  assert.equal(chat.data.scrollTo, 'm' + id)
  await store.execute('switchRole', { role: 'client' })
  await store.execute('setContact', { key: 'wechat', value: 'demo_company' })
  await chat.onShow()
  assert.equal(chat.data.exchanges[0].title, '微信待确认')
  await tap(id, 'accept')
  assert.equal(chat.data.exchanges[0].title, '查看微信号')
  assert.equal(chat.data.msgs[0].contact.status, 'accepted')
  consent = false
  await tap(id)
  assert.equal(dialogs.at(-1).content, 'demo_person')
  assert.equal(copies.length, 0)
  consent = true
  await tap(id)
  assert.deepEqual(copies, ['demo_person'])
  assert.doesNotMatch(JSON.stringify(chat.data), /demo_company|demo_person/)
  actionIndex = 1
  await tap(id)
  assert.equal(chat.data.msgs[0].contact.status, 'revoked')
  assert.equal(chat.data.exchanges[0].title, '换微信号')
})

test('简历分项入口、联系方式编辑回显和企业资料草稿互不覆盖', async context => {
  const routes = []
  wx.navigateTo = options => routes.push(options.url)
  wx.navigateBack = () => routes.pop()
  context.after(async () => {
    delete wx.navigateTo
    delete wx.navigateBack
    await store.execute('reset')
  })
  await store.sync()
  const company = page('me/company')
  await company.onShow()
  company.onName({ detail: { value: '未保存的名称' } })
  company.onContact()
  const list = page('me/contact')
  list.onLoad()
  await list.onShow()
  list.onEdit({ currentTarget: { dataset: { key: 'phone' } } })
  assert.equal(routes.at(-1), '/pages/me/contact/index?key=phone')
  const field = page('me/contact')
  field.onLoad({ key: 'phone' })
  await field.onShow()
  field.onInput({ detail: { value: 'abc' } })
  await field.onSave()
  assert.match(field.data.error, /手机号/)
  field.onInput({ detail: { value: '13800000001' } })
  await field.onSave()
  await list.onShow()
  assert.equal(list.data.fields[0].masked, '138 **** 0001')
  assert.equal(field.data.value, '')
  await company.onShow()
  assert.equal(company.data.name, '未保存的名称')
  await store.execute('switchRole', { role: 'provider' })
  const overview = page('me/resume')
  overview.onLoad()
  await overview.onShow()
  assert.equal(overview.data.contactLine, '')
  for (const [section, path] of [['meeting', 'me/location/index'], ['contact', 'me/contact/index'], ['education', 'me/resume/index?section=education'], ['projects', 'me/case/index']]) {
    overview.onOpen({ currentTarget: { dataset: { section } } })
    assert.equal(routes.at(-1), '/pages/' + path)
  }
  const caption = page('me/resume')
  caption.onLoad({ section: 'honors' })
  await caption.onShow()
  caption.setData({ form: { ...caption.data.form, honors: '模拟创新竞赛奖' } })
  await caption.onSave()
  await overview.onShow()
  assert.equal(overview.data.cards.find(item => item.key === 'honors').text, '模拟创新竞赛奖')
  assert.equal(store.getProvider(store.getMe().provider_id).honors, '模拟创新竞赛奖')
})

test('求职者入口跳到意向段，保存后能重新编辑，企业能搜索并预览', async context => {
  const links = []
  wx.navigateTo = options => links.push(options.url)
  wx.navigateBack = () => links.pop()
  context.after(async () => {
    delete wx.navigateTo
    delete wx.navigateBack
    await store.execute('reset')
  })
  const scroll = context.mock.method(wx, 'pageScrollTo', () => {})
  await store.sync()
  await store.execute('switchRole', { role: 'provider' })
  const mine = page('me')
  await mine.onShow()
  mine.onIntent()
  assert.equal(links[0], '/pages/me/resume/index?section=intent')
  const editor = page('me/resume')
  editor.onLoad({ section: 'intent' })
  const update = editor.setData.bind(editor)
  editor.setData = (patch, callback) => {
    for (const key of Object.keys(patch)) {
      if (key.startsWith('form.')) editor.data.form[key.slice(5)] = patch[key]
      else update({ [key]: patch[key] })
    }
    if (callback) callback()
  }
  await editor.onShow()
  assert.equal(scroll.mock.calls.at(-1).arguments[0].selector, '#intent')
  const input = (key, value) => ({ currentTarget: { dataset: { key } }, detail: { value } })
  editor.onField(input('name', '在线简历测试员'))
  editor.onField(input('role', '数据清洗'))
  editor.onField(input('school', '模拟信息大学'))
  editor.onChoice(input('degree', editor.data.degrees.indexOf('本科')))
  editor.onSkill({ currentTarget: { dataset: { value: 'web_dev' } } })
  await editor.onShow()
  assert.equal(editor.data.form.role, '数据清洗')
  await editor.onSave()
  assert.equal(links.length, 0)
  const reopened = page('me/resume')
  await reopened.onShow()
  assert.equal(reopened.data.form.name, '在线简历测试员')
  assert.equal(reopened.data.form.degree, '本科')
  assert.equal(reopened.data.skills.find(option => option.value === 'web_dev').on, true)
  await store.execute('switchRole', { role: 'client' })
  const home = page('needs/list')
  await home.onShow()
  home.setData({ kw: '模拟信息大学' })
  home.refresh()
  assert.equal(home.data.list[0].name, '在线简历测试员')
  const preview = page('provider')
  preview.onLoad({ id: home.data.list[0].id })
  await preview.onShow()
  assert.equal(preview.data.own, false)
  assert.equal(preview.data.p.education, '模拟信息大学 · 本科')
  preview.onEditResume()
  assert.equal(links.length, 0)
})

test('合作标签从草稿、发布预览到筛选、收藏和补改，不改已有需求正文或状态', async context => {
  await store.sync()
  await store.execute('switchRole', { role: 'client' })
  const companyId = store.getMe().company_id
  const key = draftKey(companyId)
  wx.navigateBack = () => {}
  context.after(async () => {
    delete wx.navigateBack
    wx.removeStorageSync(key)
    await store.execute('reset')
  })
  await store.execute('updateCompany', { name: '标签测试公司', size: '20-50 人', financing: '天使轮', city: '南昌' })
  const term = (key, value) => ({ currentTarget: { dataset: { key, value } } })
  const form = page('needs/publish')
  form.onLoad({ category: 'small' })
  await form.onShow()
  form.setData({ title: '项目条件验证需求', desc: '模拟一个数据整理需求，确认标签在不同页面中一致展示。', budgetMin: '100', budgetMax: '200' })
  form.onTerm(term('settlement', '周结'))
  form.onTerm(term('settlement', '月结'))
  form.onTerm(term('education', '本科及以上'))
  form.onTerm(term('weekly', '2天/周'))
  form.onTech({ currentTarget: { dataset: { v: 'python' } } })
  form.saveDraft()
  const restored = page('needs/publish')
  restored.onLoad({})
  await restored.onShow()
  restored.onPreview()
  assert.deepEqual(restored.data.preview.tags, ['小型 AI 定制', '月结', '本科及以上', '2天/周', 'Python'])
  await restored.onSubmit()
  const need = store.myNeeds().find(item => item.title === form.data.title)
  assert.equal(need.companyInfo, '天使轮 · 20-50 人')
  assert.equal(need.budget, '100–200 元')
  await store.execute('switchRole', { role: 'provider' })
  const list = page('needs/list')
  await list.onShow()
  const choose = (group, value) => list.onPick({ currentTarget: { dataset: { g: group, v: value } } })
  list.openSheet()
  choose('settlement', '日结')
  choose('settlement', '月结')
  choose('weekly', '2天/周')
  list.onApply()
  assert.equal(list.data.selCount, 3)
  assert.deepEqual(list.data.list.map(item => item.id), [need.id])
  list.openSheet()
  choose('settlement', '月结')
  list.onApply()
  assert.equal(list.data.list.length, 0)
  list.clearFilters()
  list.onSearch({ detail: { value: '月结' } })
  assert.equal(list.data.list[0].id, need.id)
  await store.execute('toggleFav', { needId: need.id })
  await store.execute('switchRole', { role: 'client' })
  await store.execute('setNeedStatus', { needId: need.id, status: 'closed' })
  wx.setStorageSync(key, { ...form.proposal(), title: '另一个未发布的草稿' })
  const editor = page('needs/publish')
  editor.onLoad({ editTags: need.id })
  await editor.onShow()
  editor.onTerm(term('weekly', '2天/周'))
  editor.onTerm(term('settlement', '日结'))
  await editor.saveTags()
  assert.equal(readDraft(companyId).title, '另一个未发布的草稿')
  await store.execute('switchRole', { role: 'provider' })
  const saved = store.favNeeds().find(item => item.id === need.id)
  assert.deepEqual(saved.cardLabels, ['日结', '本科及以上', 'Python'])
  assert.equal(saved.isOpen, false)
  assert.equal(saved.desc, need.desc)
  assert.equal(saved.budget, need.budget)
})

test('旧项目无默认承诺，只有发布方能改标签且拒绝未知条件', () => {
  const state = room.fresh(false)
  const own = state.needs.find(item => item.company_id === state.me.company_id)
  const other = state.needs.find(item => item.company_id !== state.me.company_id)
  const edit = { needId: own.id, terms: { experience: '经验不限' }, techs: ['mysql'], provisions: ['remote'] }
  assert.equal(own.terms, undefined)
  assert.throws(() => room.apply(state, 'provider', 'updateNeedTags', edit), /自己/)
  assert.throws(() => room.apply(state, 'client', 'updateNeedTags', { ...edit, needId: other.id }), /自己/)
  assert.throws(() => room.apply(state, 'client', 'updateNeedTags', { ...edit, terms: { settlement: '随意' } }), /标签/)
  assert.throws(() => room.apply(state, 'client', 'updateNeedTags', { ...edit, terms: { wrong: '月结' } }), /标签/)
  room.apply(state, 'client', 'updateNeedTags', edit)
  assert.deepEqual(own.terms, edit.terms)
  room.apply(state, 'client', 'updateNeedTags', { ...edit, terms: {} })
  assert.deepEqual(own.terms, {})
})

test('企业改名同步到已有项目和对话，求职者不继承模拟履历', () => {
  const state = verified(room.fresh(true))
  const view = role => displayView(room.snapshot(state, role))
  assert.equal(view('client').me.name, '南昌云印包装公司')
  assert.equal(view('provider').me.name, '联调开发者')
  assert.deepEqual(view('client').providers[0].techs, [])
  const fields = { title: '试做售后问题解答', industry: 'business', scenes: ['support'], techs: ['rag'],
    provisions: ['remote'], budget: '面议', start: '时间待定', desc: '仅用虚构规则验收模拟任务，核对每道题的答复和出处。' }
  const need = room.apply(state, 'client', 'addNeed', fields)
  const example = room.apply(state, 'provider', 'addCase', { ...fields, result: 'preview', what: '客服试答', mine: '核对规则' })
  room.apply(state, 'provider', 'withCase', { needId: need.id, caseId: example.id })
  const name = '测试项目公司'
  room.apply(state, 'client', 'updateCompany', { name, city: '南昌', industry: 'business', size: '', intro: '' })
  assert.equal(view('client').me.name, name)
  assert.equal(view('provider').needs[0].publisher.name, name)
  assert.equal(view('provider').needs[0].verificationPaused, true)
  assert.equal(view('provider').needs[0].status, 'closed')
  assert.equal(view('client').me.canPostEnterprise, false)
  assert.throws(() => room.apply(state, 'client', 'setNeedStatus', { needId: need.id, status: 'open' }), /认证/)
  assert.equal(view('provider').convs[0].counterpart.name, name)
  assert.equal(view('client').convs[0].counterpart.name, '联调开发者')
  assert.deepEqual(view('client').providers[0].techs, ['rag'])
})

test('双机联调：零案例也可从找人才邀请，双方共用会话，不重复发邀请', async context => {
  const state = verified(room.fresh(true))
  const client = () => displayView(room.snapshot(state, 'client'))
  const provider = () => displayView(room.snapshot(state, 'provider'))
  const candidate = client().providers[0]
  const links = []
  context.mock.method(store, 'sync', async () => client())
  context.mock.method(store, 'getProvider', () => ({ ...candidate, caseCount: 0 }))
  context.mock.method(store, 'myNeeds', () => client().needs)
  context.mock.method(store, 'execute', async (action, data) => room.apply(state, 'client', action, data))
  context.mock.method(wx, 'showModal', options => { assert.equal(options.confirmText, '去发需求') })
  wx.navigateTo = options => links.push(options.url)
  context.after(() => { delete wx.navigateTo })
  const list = page('needs/list')
  list.setData({ isClient: true })
  list.onInvite({ currentTarget: { dataset: { id: candidate.id } } })
  const route = new URL(links.pop(), 'https://test.invalid')
  const profile = page('provider')
  profile.onLoad(Object.fromEntries(route.searchParams))
  await profile.onShow()
  assert.equal(wx.showModal.mock.callCount(), 1)
  assert.equal(state.convs.length, 0)
  const need = room.apply(state, 'client', 'addNeed', {
    title: '客服试答沟通测试', industry: 'business', scenes: ['support'], techs: ['rag'],
    provisions: ['remote'], budget: '面议', start: '时间待定', desc: '用公开的虚构样例测试企业邀请和求职者回复的完整流程。'
  })
  await profile.onShow()
  profile.onContact()
  assert.equal(profile.data.sheetShow, true)
  assert.equal(profile.data.pickedId, need.id)
  await profile.onSend()
  const inbox = provider().convs[0]
  assert.equal(inbox.unread, 1)
  assert.equal(inbox.messages[0].mine, false)
  assert.equal(links.pop(), '/pages/chat/index?cid=' + inbox.id)
  room.apply(state, 'provider', 'send', { cid: inbox.id, text: '收到邀请' })
  profile.onContact()
  await profile.onSend()
  assert.equal(client().convs.length, 1)
  assert.equal(client().convs[0].messages.length, 2)
  assert.equal(client().convs[0].messages[1].text, '收到邀请')
  assert.equal(links.pop(), '/pages/chat/index?cid=' + inbox.id)
})

test('两类需求：旧草稿保留原文和条件，切换类型不覆盖输入，只确认一次', async () => {
  assert.equal(store.online, false)
  await store.sync()
  const legacy = { title: '包装批号复核需求', desc: '将包装上的批号与生产记录逐条对照，输出需要人工复核的清单。',
    industry: 'print', scenes: ['label_qc'], techs: ['ocr'], provisions: ['sample'], budget: '面议', start: '时间待定' }
  wx.setStorageSync(draftKey(store.getMe().company_id), legacy)
  const form = page('needs/publish')
  form.onLoad({})
  await form.onShow()
  const before = store.myNeeds().length
  assert.deepEqual(form.data.categories.map(item => item.label), ['企业 AI 定制', '小型 AI 定制'])
  assert.equal(form.data.category, 'enterprise')
  form.onCategory({ currentTarget: { dataset: { v: 'small' } } })
  assert.equal(form.data.desc, legacy.desc)
  form.saveDraft()
  const opened = page('needs/publish')
  opened.onLoad({})
  await opened.onShow()
  assert.equal(opened.data.category, 'small')
  assert.equal(opened.data.industry, undefined)
  opened.onPreview()
  assert.ok(opened.data.preview.tags.includes('小型 AI 定制'))
  assert.deepEqual(opened.data.preview.proposal.provisions, ['sample'])
  opened.onEdit()
  await opened.onSubmit()
  assert.equal(store.myNeeds().length, before)
  opened.onPreview()
  await Promise.all([opened.onSubmit(), opened.onSubmit()])
  assert.equal(store.myNeeds().length, before + 1)
  assert.equal(readDraft(store.getMe().company_id), null)
})

test('未认证企业预览后转到认证页并保留草稿，改为小型需求可直接发布', async context => {
  await store.execute('reset')
  const routes = []
  wx.navigateTo = options => routes.push(options.url)
  context.after(() => { delete wx.navigateTo; wx.removeStorageSync(draftKey(store.getMe().company_id)) })
  const form = page('needs/publish')
  form.onLoad({ category: 'enterprise' })
  await form.onShow()
  form.setData({ title: '产品介绍短片制作', desc: '用授权的产品图片生成短片，先交分镜、再交付完整视频。', negotiable: true })
  form.saveDraft()
  const before = store.myNeeds().length
  form.onPreview()
  await form.onSubmit()
  assert.deepEqual(routes, ['/pages/me/trust/index'])
  assert.equal(store.myNeeds().length, before)
  assert.equal(readDraft(store.getMe().company_id).title, form.data.title)
  await form.onShow()
  assert.equal(form.data.preview.proposal.title, form.data.title)
  form.onEdit()
  form.onCategory({ currentTarget: { dataset: { v: 'small' } } })
  form.onPreview()
  await form.onSubmit()
  assert.equal(store.myNeeds().length, before + 1)
  assert.equal(routes.length, 1)
})

test('已认证企业的两类入口均可不选行业和场景发布，列表、预览和对方筛选一致', async context => {
  await resetVerified(context)
  await store.execute('switchRole', { role: 'client' })
  for (const category of ['enterprise', 'small']) {
    const form = page('needs/publish')
    form.onLoad({ category })
    await form.onShow()
    assert.equal(form.data.title, '')
    assert.equal(form.data.category, category)
    form.setData({ title: '按清单整理会议材料', desc: '根据会议纪要整理出任务清单，按负责人和预期完成时间分组。', negotiable: true })
    form.onPreview()
    assert.deepEqual(form.data.preview.proposal.scenes, [])
    await form.onSubmit()
    const id = store.myNeeds().find(need => need.title === form.data.title && need.category === category).id
    await store.execute('switchRole', { role: 'provider' })
    const list = page('needs/list')
    await list.onShow()
    assert.deepEqual(list.data.filters.map(item => item.key), ['all', 'enterprise', 'small'])
    list.onFilter({ currentTarget: { dataset: { k: category } } })
    assert.ok(list.data.list.some(item => item.id === id))
    assert.ok(list.data.list.every(item => item.category === category))
    await store.execute('switchRole', { role: 'client' })
  }
})

test('自定义预算与长描述从输入到云端一致，拒绝倒置、非整数和超长输入', async () => {
  await store.execute('switchRole', { role: 'client' })
  const form = page('needs/publish')
  form.onLoad({ category: 'small' })
  await form.onShow()
  form.setData({ title: '整理会议录音和重点', desc: '复核'.repeat(1000) })
  const input = (field, value) => form.onBudget({ currentTarget: { dataset: { field } }, detail: { value } })
  input('budgetMin', '1370')
  for (const invalid of ['', '0', '1280', '1500.5', '-3', 'xyz']) {
    input('budgetMax', invalid)
    form.onPreview()
    assert.equal(form.data.preview, null)
  }
  input('budgetMax', '2350')
  form.onPreview()
  const data = form.data.preview.proposal
  assert.equal(data.budget, '1370–2350 元')
  assert.equal(data.industry, undefined)
  assert.equal(data.start, undefined)
  const state = room.fresh(true)
  room.apply(state, 'client', 'addNeed', data)
  assert.equal(state.needs[0].budget, data.budget)
  assert.equal(state.needs[0].desc.length, 2000)
  for (const patch of [{ desc: data.desc + '超' }, { budgetMax: '1000' }, { budgetMin: '-1' }, { category: 'unknown' }]) {
    assert.throws(() => room.apply(state, 'client', 'addNeed', { ...data, ...patch }))
  }
  form.onEdit()
  form.onNegotiable({ detail: { value: true } })
  form.onPreview()
  assert.equal(form.data.preview.proposal.budget, '面议')
})

test('发布人可从管理列表撤销、详情恢复，取消不改状态，原聊天仍在', async context => {
  await store.execute('switchRole', { role: 'client' })
  const need = store.myNeeds().find(item => item.isOpen)
  const invitation = await store.execute('inviteProvider', { needId: need.id, providerId: 'p1' })
  const press = { currentTarget: { dataset: { id: need.id } } }
  let confirm = false
  const modal = context.mock.method(wx, 'showModal', options => options.success({ confirm }))
  const list = page('me/needs')
  await list.onShow()
  await list.onToggle(press)
  assert.equal(modal.mock.calls[0].arguments[0].confirmText, '撤销需求')
  assert.ok(store.getNeed(need.id).isOpen)
  confirm = true
  await list.onToggle(press)
  assert.ok(!list.data.list.find(item => item.id === need.id).isOpen)
  assert.ok(!store.getNeeds().some(item => item.id === need.id))
  assert.equal(store.getNeed(need.id).statusLabel, '已撤销')
  assert.ok(store.getConv(invitation.id))
  const detail = page('needs/detail')
  detail.onLoad({ id: need.id })
  await detail.onShow()
  await detail.onToggle()
  assert.ok(detail.data.need.isOpen)
  const manage = page('me/needs')
  await manage.onShow()
  await manage.onToggle(press)
  assert.ok(!manage.data.list.find(item => item.id === need.id).isOpen)
  await store.execute('switchRole', { role: 'provider' })
  await detail.onShow()
  await detail.onToggle()
  assert.equal(modal.mock.callCount(), 4)
  assert.ok(!store.getNeeds().some(item => item.id === need.id))
  assert.ok(await store.execute('send', { cid: invitation.id, text: '已有沟通可继续' }))
  await store.execute('switchRole', { role: 'client' })
  await manage.onShow()
  await manage.onToggle(press)
  assert.ok(store.getNeeds().some(item => item.id === need.id))
})

test('企业选址需确认并保存，求职者从企业资质打开公开地图，撤下后不可再导航', async context => {
  await store.execute('reset')
  context.mock.timers.enable({ apis: ['setTimeout'] })
  const site = { name: '测试厂东门', address: '模拟园区东侧', latitude: 28.68, longitude: 115.86 }
  const opened = []
  wx.chooseLocation = options => options.success(site)
  wx.openLocation = options => opened.push(options)
  wx.navigateBack = () => {}
  context.after(async () => {
    delete wx.chooseLocation
    delete wx.openLocation
    delete wx.navigateBack
    await store.execute('reset')
  })
  const editor = page('me/company')
  await editor.onShow()
  editor.onName({ detail: { value: '模拟测试工厂' } })
  editor.onChooseSite()
  assert.equal(editor.data.publicSite, null)
  context.mock.method(wx, 'showModal', options => options.success({ confirm: true }))
  editor.onChooseSite()
  assert.equal(store.getCompany('co1').publicSite, undefined)
  await editor.onSave()
  await store.execute('switchRole', { role: 'provider' })
  const profile = page('company')
  profile.onLoad({ id: 'co1' })
  await profile.onShow()
  assert.equal(profile.data.own, false)
  assert.equal(profile.data.co.verificationLabel, '暂未认证')
  assert.deepEqual(profile.data.co.publicSite, site)
  assert.equal(profile.data.co.location, undefined)
  profile.onMap()
  assert.equal(opened[0].latitude, site.latitude)
  assert.equal(opened[0].address, site.address)
  await store.execute('switchRole', { role: 'client' })
  const edit = page('me/company')
  await edit.onShow()
  edit.onRemoveSite()
  await edit.onSave()
  await store.execute('switchRole', { role: 'provider' })
  await profile.onShow()
  profile.onMap()
  assert.equal(opened.length, 1)
  assert.equal(profile.data.co.publicSite, undefined)
})

test('企业查看简历展示四项教育资料和本人全部项目，受保护的字段与未填写分开', async context => {
  await store.execute('reset')
  context.after(() => store.execute('reset'))
  const profile = page('provider')
  profile.onLoad({ id: 'p1' })
  await profile.onShow()
  assert.equal(profile.data.p.educationRows.length, 4)
  assert.ok(profile.data.p.educationRows.every(row => !row.protected && !row.value))
  await store.execute('switchRole', { role: 'provider' })
  await store.execute('updateResume', { name: '测试人才', role: '应用开发', degree: '本科', school: '示例学院', major: '软件工程', graduation: '2029' })
  await store.execute('switchRole', { role: 'client' })
  await profile.onShow()
  assert.deepEqual(profile.data.p.educationRows.map(row => row.value), ['本科', '示例学院', '软件工程', '2029 年'])
  assert.ok(profile.data.p.caseCount >= 2)
  assert.ok(profile.data.p.cases.every(item => item.provider_id === 'p1'))
  await store.execute('switchRole', { role: 'provider' })
  await store.execute('resumePrivacy', { restricted: true })
  await store.execute('switchRole', { role: 'client' })
  await profile.onShow()
  assert.equal(profile.data.p.educationRows[0].value, '本科')
  assert.ok(profile.data.p.educationRows.slice(1).every(row => row.protected && !row.value))
  assert.doesNotMatch(JSON.stringify(profile.data.p), /示例学院|软件工程/)
})

test('企业从指定项目找人只续聊该项目；求职者可从聊天查看企业', async context => {
  await store.execute('switchRole', { role: 'client' })
  const create = async title => store.execute('addNeed', { category: 'small', title, negotiable: true,
    desc: '只验证企业选择不同项目时的会话分流，不提交个人信息。' })
  const first = await create('整理会议材料第一期')
  const second = await create('整理会议材料第二期')
  const thread = await store.execute('inviteProvider', { needId: first.id, providerId: 'p1' })
  const links = []
  wx.navigateTo = options => links.push(options.url)
  context.after(() => { delete wx.navigateTo })
  const talent = page('needs/list')
  await talent.onShow()
  const pick = id => talent.onProject({ detail: { value: talent.data.projects.findIndex(item => item.id === id) } })
  pick(first.id)
  assert.equal(talent.data.list.find(item => item.id === 'p1').chatId, thread.id)
  pick(second.id)
  assert.equal(talent.data.list.find(item => item.id === 'p1').chatId, '')
  talent.onInvite({ currentTarget: { dataset: { id: 'p1' } } })
  assert.ok(links.pop().endsWith('&needId=' + second.id))
  const chat = page('chat')
  chat.setData({ isClient: true, conv: store.getConv(thread.id) })
  chat.onProfile()
  assert.equal(links.pop(), '/pages/provider/index?id=p1')
  await store.execute('switchRole', { role: 'provider' })
  chat.setData({ isClient: false, conv: store.getConv(thread.id) })
  chat.onProfile()
  assert.equal(links.pop(), '/pages/company/index?id=co1')
})

test('消息页按项目及未读筛选，切换身份不保留上一方筛选', async context => {
  await store.execute('switchRole', { role: 'client' })
  const inbox = page('messages/list')
  const app = { syncBadge () {} }
  context.mock.method(global, 'getApp', () => app)
  await inbox.onShow()
  const total = inbox.data.list.length
  const unread = inbox.data.list.filter(item => item.unread > 0)
  assert.ok(unread.length && total > unread.length)
  inbox.onUnread()
  assert.equal(inbox.data.list.length, unread.length)
  app.focusNeed = unread[0].need_id
  await inbox.onShow()
  assert.ok(inbox.data.list.every(item => item.need_id === app.focusNeed || item.need_id === unread[0].need_id))
  assert.equal(inbox.data.filterTitle, unread[0].needTitle)
  inbox.showAll()
  assert.equal(inbox.data.list.length, total)
  inbox.onUnread()
  await store.execute('switchRole', { role: 'provider' })
  await inbox.onShow()
  assert.equal(inbox.data.unreadOnly, false)
  assert.equal(inbox.data.filterTitle, '')
})

test('求职者筛选远程项目、清空条件，企业可筛选个人和团队', async () => {
  await store.execute('switchRole', { role: 'provider' })
  const list = page('needs/list')
  await list.onShow()
  const total = list.data.list.length
  list.toggleShortcut({ currentTarget: { dataset: { v: 'remote' } } })
  assert.ok(list.data.list.length && list.data.list.every(item => item.provisions.includes('remote')))
  list.clearFilters()
  assert.equal(list.data.list.length, total)
  assert.equal(list.data.draftTitle, '')
  await store.execute('switchRole', { role: 'client' })
  const talent = page('needs/list')
  await talent.onShow()
  for (const kind of ['person', 'team']) {
    talent.onKind({ currentTarget: { dataset: { kind } } })
    assert.ok(talent.data.list.length && talent.data.list.every(item => item.team === (kind === 'team')))
  }
  const profile = page('provider')
  profile.onLoad({ id: 'p1', invite: '1' })
  await profile.onShow()
  assert.equal(profile.data.own, false)
  assert.equal(profile.data.sheetShow, true)
})

test('同一个原生首页：企业只看人才，求职者只看在招项目，切换后清筛选和附近入口', async context => {
  const config = require('../aimatch/app.json')
  assert.deepEqual(config.tabBar.list.map(item => item.text), ['推荐', '消息', '我的'])
  assert.equal(config.pages[0], 'pages/welcome/index')
  assert.equal(config.tabBar.list[0].pagePath, 'pages/needs/list/index')
  const tabs = []
  global.App = app => context.mock.method(global, 'getApp', () => app)
  wx.setTabBarItem = item => tabs.push(item)
  context.after(() => { delete global.App; delete wx.setTabBarItem })
  require('../aimatch/app.js')
  const home = page('needs/list')
  const nearby = page('nearby')
  for (const role of ['client', 'provider', 'client']) {
    await store.execute('switchRole', { role })
    await home.onShow()
    await nearby.onShow()
    assert.equal(home.data.kw, '')
    assert.equal(home.data.fkey, 'all')
    assert.equal(tabs.at(-1).text, role === 'client' ? '找人才' : '找项目')
    assert.equal(nearby.data.kind, role === 'client' ? 'providers' : 'companies')
    assert.ok(home.data.list.length > 0)
    assert.ok(home.data.list.every(item => role === 'client' ? item.role && !item.company_id : item.company_id && item.isOpen))
    home.setData({ kw: '上一个身份的关键词', fkey: 'remote' })
  }
})

test('消息搜索和待跟进不会遗漏已读邀约，企业可筛选收藏的人才', async () => {
  await store.execute('reset')
  const home = page('needs/list')
  await home.onShow()
  await home.onBookmark({ currentTarget: { dataset: { id: 'p1' } } })
  home.onKind({ currentTarget: { dataset: { kind: 'saved' } } })
  assert.deepEqual(home.data.list.map(item => item.id), ['p1'])
  const request = await store.execute('addNeed', { category: 'small', title: '橙子企业网站制作', negotiable: true,
    desc: '制作一个手机和电脑均可访问的企业展示网站，交付源码和说明。' })
  const { id: cid } = await store.execute('inviteProvider', { needId: request.id, providerId: 'p1' })
  await store.execute('trial', { cid, samples: '样稿', criteria: '手机和电脑均可访问' })
  await store.execute('switchRole', { role: 'provider' })
  await store.execute('markRead', { cid, throughId: 2 })
  const inbox = page('messages/list')
  await inbox.onShow()
  inbox.onQuery({ detail: { value: '橙子' } })
  inbox.onFollow()
  assert.equal(inbox.data.list.length, 1)
  assert.equal(inbox.data.list[0].follow, '待确认邀约')
  assert.equal(inbox.data.unreadCount, 0)
  inbox.onUnread()
  assert.equal(inbox.data.list.length, 0)
  inbox.showAll()
  assert.equal(inbox.data.query, '')
  await store.execute('reset')
})

test('消息页按项目、联系人和历史内容检索，筛选图片、PDF 和交付，不把原始负载带入列表', async context => {
  await resetVerified(context)
  const tap = dataset => ({ currentTarget: { dataset } })
  const inbox = page('messages/list')
  const query = value => inbox.onQuery({ detail: { value } })
  const filter = kind => inbox.onKind(tap({ kind }))
  const { id: needId } = await store.execute('addNeed', { category: 'small', title: '蓝莓官网设计', negotiable: true,
    desc: '制作一份适配手机和电脑端的官网预览，提供演示说明和页面。' })
  const { id: cid } = await store.execute('inviteProvider', { needId, providerId: 'p1' })
  await store.execute('trial', { cid, samples: '蓝莓首页', criteria: '确保窄屏导航清晰' })
  const msgId = store.getConv(cid).messages.at(-1).id
  await store.execute('switchRole', { role: 'provider' })
  await store.execute('answer', { cid, msgId, accept: true })
  const files = []
  for (const [type, name, header] of [['image', '手机示意.jpg', 'ffd8ff'], ['file', '交付清单.pdf', '255044462d']]) {
    const content = Buffer.concat([Buffer.from(header, 'hex'), Buffer.alloc(40)]).toString('base64')
    await store.execute('sendAttachment', { cid, type, name, content })
    const record = store.getConv(cid).messages.at(-1)
    files.push({ id: record.id, ref: record.payload.ref })
  }
  await store.execute('deliverResult', { cid, msgId, version: 0, step: 'deliver', note: '模拟说明'.repeat(30) + '按要求更新了窄屏导航', files, url: 'https://preview.example.com/unlisted' })
  for (let index = 0; index < 5; index++) await store.execute('send', { cid, text: '第' + index + '次确认 ＡＩ 排期' })
  await store.execute('send', { cid, text: '最后一条无关消息' })
  await store.execute('switchRole', { role: 'client' })
  const before = store.getConv(cid).unread
  await inbox.onShow()
  query(store.getCase('ca7').title)
  assert.ok(inbox.data.list.some(row => row.matches.some(hit => hit.label === '案例' && hit.text.includes('药包标签'))))
  query('ai 排期')
  const current = () => inbox.data.list.find(row => row.id === cid)
  assert.equal(current().matchCount, 5)
  assert.equal(current().matches.length, 3)
  assert.match(current().matches[0].text, /第4次/)
  inbox.moreMatches(tap({ id: cid }))
  assert.equal(current().matches.length, 5)
  query('窄屏导航')
  assert.equal(current().matchCount, 2)
  filter('delivery')
  assert.equal(current().matchCount, 1)
  assert.match(current().matches[0].label, /第 1 版/)
  assert.match(current().matches[0].text, /窄屏导航/)
  query('蓝莓官网')
  filter('image')
  assert.equal(current().matches[0].id, files[0].id)
  filter('file')
  assert.equal(current().matches[0].id, files[1].id)
  query(current().counterpart.name)
  assert.equal(current().matches[0].id, files[1].id)
  query('交付清单')
  assert.equal(current().matchCount, 1)
  inbox.clearQuery()
  assert.equal(inbox.data.kind, 'file')
  assert.equal(current().matches[0].id, files[1].id)
  assert.doesNotMatch(JSON.stringify(inbox.data), /att_|preview\.example|unlisted|最后一条无关消息/)
  assert.equal(store.getConv(cid).unread, before)
  inbox.showAll()
  query('unlisted')
  assert.equal(current(), undefined)
  query(files[0].ref)
  assert.equal(current(), undefined)
  filter('delivery')
  await store.execute('switchRole', { role: 'provider' })
  await inbox.onShow()
  assert.equal(inbox.data.query, '')
  assert.equal(inbox.data.kind, 'all')
  await store.execute('reset')
})

test('从搜索结果定位原消息，刷新保持定位，不误读后续消息，失效入口不跳最新', async () => {
  await store.execute('reset')
  const { id: needId } = await store.execute('addNeed', { category: 'small', title: '蓝莓搜索定位', negotiable: true,
    desc: '制作一份适配手机和电脑端的官网预览，提供演示说明和页面。' })
  const { id: cid } = await store.execute('inviteProvider', { needId, providerId: 'p1' })
  await store.execute('send', { cid, text: '请核对橙色封面' })
  const messageId = store.getConv(cid).messages.at(-1).id
  await store.execute('send', { cid, text: '还有一条未读' })
  await store.execute('switchRole', { role: 'provider' })
  const unread = store.getConv(cid).unread
  const inbox = page('messages/list')
  await inbox.onShow()
  inbox.onQuery({ detail: { value: '橙色封面' } })
  const previous = wx.navigateTo
  const routes = []
  wx.navigateTo = options => routes.push(options.url)
  try {
    const open = target => inbox.onOpen({ currentTarget: { dataset: { id: cid, message: target } } })
    open(messageId + 1)
    open(messageId)
    assert.deepEqual(routes, ['/pages/chat/index?cid=' + cid + '&messageId=' + messageId])
  } finally { wx.navigateTo = previous }
  const missing = page('chat')
  missing.onLoad({ cid, messageId: '999999' })
  await missing.onShow()
  await store.sync()
  assert.equal(missing.data.messageMissing, true)
  assert.equal(missing.data.conv, null)
  assert.equal(store.getConv(cid).unread, unread)
  const chat = page('chat')
  chat.onLoad({ cid, messageId: String(messageId) })
  await chat.onShow()
  await store.sync()
  chat.refresh()
  assert.equal(chat.data.scrollTo, 'm' + messageId)
  assert.equal(chat.data.highlightId, messageId)
  assert.equal(store.getConv(cid).unread, unread)
  chat.showLatest()
  await store.sync()
  assert.equal(store.getConv(cid).unread, 0)
  assert.equal(chat.data.highlightId, 0)
  assert.equal(chat.data.scrollTo, 'm' + (messageId + 1))
  await store.execute('reset')
})

test('置顶、文字草稿与跟进备注按身份隔离，两名候选人可比较且发送后清草稿', async () => {
  await store.execute('reset')
  const tap = id => ({ currentTarget: { dataset: { id } } })
  const inbox = page('messages/list')
  await inbox.onShow()
  inbox.togglePin(tap('c3'))
  assert.equal(inbox.data.list[0].id, 'c3')
  const open = async () => {
    const chat = page('chat')
    chat.onLoad({ cid: 'c1' })
    await chat.onShow()
    return chat
  }
  const chat = await open()
  chat.setDraft('本机草稿')
  chat.onUnload()
  await inbox.onShow()
  assert.ok(inbox.data.list.find(row => row.id === 'c1').hasDraft)
  const pipeline = page('pipeline')
  await pipeline.onShow()
  pipeline.select(tap('p1'))
  pipeline.select(tap('p6'))
  pipeline.select(tap('p5'))
  assert.equal(pipeline.data.comparison.length, 2)
  pipeline.edit(tap('p6'))
  pipeline.mark({ detail: { value: '1' } })
  pipeline.input({ detail: { value: '确认排期' } })
  pipeline.save()
  assert.equal(pipeline.data.list[0].note, '确认排期')
  await store.execute('switchRole', { role: 'provider' })
  await pipeline.onShow()
  assert.equal(pipeline.data.comparison.length, 0)
  assert.doesNotMatch(JSON.stringify(pipeline.data), /确认排期/)
  assert.equal((await open()).data.draft, '')
  await store.execute('switchRole', { role: 'client' })
  const restored = await open()
  assert.equal(restored.data.draft, '本机草稿')
  await restored.onSend()
  assert.equal((await open()).data.draft, '')
  await store.execute('reset')
  await inbox.onShow()
  assert.ok(!inbox.data.list.some(row => row.pinned))
})

test('交付日期不猜年份，逾期只标记待交付；费用按实际填写计算，不覆盖原验收标准', () => {
  const { deadline } = require('../aimatch/utils/projects')
  const { quoteSummary, trialSuggestion } = require('../aimatch/utils/brief')
  assert.equal(deadline('12 月 19 日', 'working', '2026-12-19'), null)
  assert.equal(deadline('2026-02-29', 'working', '2026-12-19'), null)
  assert.equal(deadline('2026-12-18', 'submitted', '2026-12-19'), null)
  assert.equal(deadline('2026-12-18', 'revision', '2026-12-19').label, '已逾期 1 天')
  assert.equal(deadline('2027-01-01', 'working', '2026-12-31').label, '明天交付')
  assert.match(quoteSummary(['１０００', '100', '50', '3'], { budgetMax: '1200' }), /合计 1250 元。超出预算上限 50 元/)
  assert.match(quoteSummary(['100', '', '20', '']), /120 个月/)
  assert.match(quoteSummary(['200', '', '', '']), /未设置预算上限/)
  assert.equal(trialSuggestion({ title: '制作网页', desc: '建议验收：电脑和手机显示正常\n其他要求' }).criteria, '电脑和手机显示正常')
})

test('表情按光标插入和删除，空白不发送，快捷短语和发送后按钮状态正确', async () => {
  await store.execute('reset')
  const chat = page('chat')
  const thread = store.getConvs()[0]
  chat.onLoad({ cid: thread.id })
  await chat.onShow()
  const count = chat.data.msgs.length
  const tap = data => ({ currentTarget: { dataset: data } })
  assert.equal(new Set(chat.data.emojiGroups.flatMap(group => group.items)).size, 72)
  chat.onInput({ detail: { value: '　 ' } })
  assert.equal(chat.data.canSend, false)
  await chat.onSend()
  assert.equal(chat.data.msgs.length, count)
  chat.toggleMore()
  assert.equal(chat.data.moreOpen, true)
  chat.toggleEmoji()
  assert.equal(chat.data.moreOpen, false)
  chat.onInput({ detail: { value: '你好', cursor: 1 } })
  chat.editEmoji(tap({ symbol: '😊' }))
  assert.equal(chat.data.draft, '你😊好')
  chat.editEmoji(tap({}))
  assert.equal(chat.data.draft, '你好')
  chat.onInput({ detail: { value: '字'.repeat(499) } })
  chat.editEmoji(tap({ symbol: '😊' }))
  assert.equal(chat.data.draft.length, 499)
  chat.onInput({ detail: { value: '' } })
  chat.changeEmojiGroup(tap({ index: 2 }))
  chat.editEmoji(tap({ symbol: '🎯' }))
  assert.equal(chat.data.canSend, true)
  await Promise.all([chat.onSend(), chat.onSend()])
  assert.equal(chat.data.msgs.at(-1).text, '🎯')
  assert.equal(chat.data.msgs.length, count + 1)
  assert.equal(chat.data.canSend, false)
  chat.onQuick(tap({ t: '收到' }))
  assert.equal(chat.data.canSend, true)
  assert.equal(chat.data.emojiOpen, false)
  chat.onUnload()
  await store.execute('reset')
})

test('本机选择页拒绝缺段或重复回传，返回当前聊天仍须确认，取消不发送', async context => {
  await store.execute('reset')
  const chat = page('chat')
  chat.route = 'pages/chat/index'
  chat.onLoad({ cid: store.getConvs()[0].id })
  await chat.onShow()
  const count = chat.data.msgs.length
  const config = require('../aimatch/config/pdf')
  const previous = config.pickerUrl
  config.pickerUrl = 'https://example.invalid/pdf/index.html'
  const selector = page('pdf-picker')
  const stack = [chat, selector]
  global.getCurrentPages = () => stack
  context.after(() => { config.pickerUrl = previous; delete global.getCurrentPages })
  const modal = context.mock.method(wx, 'showModal', options => options.success({ confirm: false }))
  selector.onLoad()
  assert.equal(selector.data.src, config.pickerUrl)
  const file = Buffer.from('%PDF-1.7\n模拟浏览器选择\n%%EOF')
  const complete = { kind: 'pdf-ready', name: '说明.pdf', bytes: file.length }
  const part = { kind: 'pdf-part', index: 0, content: file.toString('base64') }
  selector.onReceive({ detail: { data: [complete] } })
  assert.equal(chat.pendingPdf, undefined)
  selector.onReceive({ detail: { data: [part, complete] } })
  assert.equal(chat.pendingPdf.name, '说明.pdf')
  assert.equal(modal.mock.callCount(), 0)
  stack.pop()
  await chat.onShow()
  assert.equal(modal.mock.callCount(), 1)
  assert.equal(chat.pendingPdf, null)
  selector.onReceive({ detail: { data: [part, complete] } })
  assert.equal(modal.mock.callCount(), 1)
  assert.equal(chat.data.msgs.length, count)
  chat.onUnload()
})

test('本机大 PDF 分段写入小程序文件目录，确认前不传，打开和重置正确', async context => {
  await store.execute('reset')
  const chat = page('chat')
  chat.onLoad({ cid: store.getConvs()[0].id })
  await chat.onShow()
  const original = Buffer.alloc(1048576 + 11, 32)
  original.write('%PDF-1.6\n')
  original.write('%%EOF', original.length - 5)
  let consent = false
  let selected = ''
  let received = Buffer.alloc(0)
  const files = {
    readFile: options => options.success({ data: original.subarray(options.position, options.position + options.length).toString('base64') }),
    writeFile: options => { received = Buffer.from(options.data, 'base64'); options.success() },
    appendFile: options => { received = Buffer.concat([received, Buffer.from(options.data, 'base64')]); options.success() },
    unlink: options => { if (options.filePath === selected) received = Buffer.alloc(0) }
  }
  Object.assign(wx, { env: { USER_DATA_PATH: 'test' }, getFileSystemManager: () => files,
    showActionSheet: options => options.success({ tapIndex: 0 }),
    chooseMessageFile: options => options.success({ tempFiles: [{ path: 'local', name: '项目.pdf', size: original.length }] }),
    openDocument: options => { selected = options.filePath; options.success() } })
  context.mock.method(wx, 'showModal', options => options.success({ confirm: consent }))
  context.after(() => { for (const name of ['env', 'getFileSystemManager', 'showActionSheet', 'chooseMessageFile', 'openDocument']) delete wx[name] })
  const send = () => chat.onMedia({ currentTarget: { dataset: { type: 'file' } } })
  await send()
  assert.equal(received.length, 0)
  consent = true
  await send()
  const last = chat.data.msgs.at(-1)
  assert.equal(last.media.size, '1.0 MB')
  assert.equal(last.media.name, '项目.pdf')
  assert.equal(chat.data.transfer, '')
  await chat.openMedia({ currentTarget: { dataset: { id: last.id } } })
  assert.match(selected, /^test\/att_[a-f0-9]{24}\.pdf$/)
  assert.ok(received.equals(original))
  chat.onUnload()
  assert.ok(received.equals(original))
  await store.execute('reset')
  assert.equal(received.length, 0)
})

test('聊天选择地点与 PDF，取消不发送，确认可在对方会话查看', async context => {
  await store.execute('reset')
  const chat = page('chat')
  const thread = store.getConvs()[0]
  chat.onLoad({ cid: thread.id })
  await chat.onShow()
  const count = chat.data.msgs.length
  let consent = false
  let opened = ''
  const content = Buffer.from('%PDF-1.4\nDocument test for AI\n%%EOF').toString('base64')
  const files = { readFile: options => options.success({ data: content }), writeFile: options => options.success(), unlink () {} }
  Object.assign(wx, { env: { USER_DATA_PATH: 'test' }, getFileSystemManager: () => files,
    chooseLocation: options => options.success({ latitude: 28, longitude: 115, name: '测试地点' }),
    chooseMessageFile: options => options.success({ tempFiles: [{ path: 'example', name: '文档.pdf', size: 30 }] }),
    openDocument: options => { opened = options.fileType; options.success() } })
  context.mock.method(wx, 'showModal', options => options.success({ confirm: consent }))
  context.after(async () => {
    for (const name of ['env', 'getFileSystemManager', 'chooseLocation', 'chooseMessageFile', 'openDocument']) delete wx[name]
    await store.execute('reset')
  })
  const send = type => chat.onMedia({ currentTarget: { dataset: { type } } })
  await send('place')
  assert.equal(chat.data.msgs.length, count)
  consent = true
  await send('place')
  assert.equal(chat.data.msgs.at(-1).media.name, '测试地点')
  await send('file')
  assert.equal(chat.data.msgs.at(-1).media.name, '文档.pdf')
  await chat.openMedia({ currentTarget: { dataset: { id: chat.data.msgs.at(-1).id } } })
  assert.equal(opened, 'pdf')
  assert.equal(store.getConv(thread.id).messages.length, count + 2)
  chat.onUnload()
})

async function voiceChat (context) {
  await store.execute('reset')
  const chat = page('chat')
  const thread = store.getConvs()[0]
  chat.onLoad({ cid: thread.id })
  await chat.onShow()
  const messages = () => store.getConv(thread.id).messages
  const manager = {
    stops: 0, reads: 0,
    onStart (callback) { this.started = callback },
    onStop (callback) { this.stopped = callback },
    onError (callback) { this.error = callback },
    onInterruptionBegin (callback) { this.interrupt = callback },
    start (options) { this.options = options },
    stop () { this.stops++ },
    finish (duration = 1800) { return this.stopped({ duration, tempFilePath: 'test.mp3', fileSize: 2000 }) }
  }
  wx.getRecorderManager = () => manager
  wx.getFileSystemManager = () => ({ readFile (options) {
    manager.reads++
    options.success({ data: Buffer.concat([Buffer.from('fff360', 'hex'), Buffer.alloc(1997)]).toString('base64') })
  } })
  const online = store.online
  context.after(() => {
    chat.onUnload()
    if (manager.stopped) manager.stopped()
    delete wx.getRecorderManager
    delete wx.getFileSystemManager
    delete wx.cloud
    store.online = online
  })
  chat.toggleVoice()
  const touch = (clientY, identifier = 1) => ({ identifier, clientY })
  const press = () => chat.startVoice({ touches: [touch(600)] })
  const move = clientY => chat.moveVoice({ touches: [touch(clientY)] })
  const release = (clientY = 600, identifier) => chat.endVoice({ changedTouches: [touch(clientY, identifier)] })
  return { chat, press, move, release, manager, messages, count: messages().length }
}

test('按下即显示上滑取消，滑回后松手只发一条语音，保留文字草稿', async context => {
  const { chat, press, move, release, manager, messages, count } = await voiceChat(context)
  const template = require('node:fs').readFileSync(require.resolve('../aimatch/pages/chat/index.wxml'), 'utf8')
  assert.match(template, /wx:if="{{recording}}" class="voice-overlay[\s\S]*?voiceCancel \? '松开取消' : '↑ 上滑取消'/)
  assert.match(template, /catchtouchstart="startVoice" catchtouchmove="moveVoice" catchtouchend="endVoice" catchtouchcancel="cancelVoice"/)
  chat.setDraft('请确认', 1)
  press()
  assert.equal(chat.data.recording, true)
  assert.equal(chat.data.voiceCancel, false)
  assert.equal(manager.options.format, 'mp3')
  manager.started()
  move(545)
  assert.equal(chat.data.voiceCancel, true)
  move(594)
  assert.equal(chat.data.voiceCancel, false)
  await chat.onSend()
  release(600, 2)
  assert.equal(manager.stops, 0)
  assert.equal(messages().length, count)
  release()
  release()
  assert.equal(manager.stops, 1)
  await manager.finish()
  assert.equal(chat.data.recording, false)
  assert.equal(chat.data.draft, '请确认')
  assert.equal(messages().length, count + 1)
  assert.equal(messages().at(-1).payload.type, 'voice')
  assert.equal(messages().at(-1).payload.duration, 2)
  assert.equal(manager.reads, 1)
  chat.toggleVoice()
  assert.equal(chat.data.focusDraft, true)
})

test('上滑、触摸取消、来电和切后台均丢弃语音，文件不读取不上传', async context => {
  const { chat, press, move, release, manager, messages, count } = await voiceChat(context)
  for (const cancel of [() => { move(530); release(530) }, () => release(530), () => chat.cancelVoice(),
    () => manager.interrupt(), () => chat.onHide(), () => chat.onUnload()]) {
    press()
    manager.started()
    cancel()
    await manager.finish()
  }
  assert.equal(manager.stops, 6)
  assert.equal(manager.reads, 0)
  assert.equal(messages().length, count)
})

test('权限弹窗期间松手、录音太短、拒绝权限和到达时长上限均不自动发出', async context => {
  const { chat, press, release, move, manager, messages, count } = await voiceChat(context)
  const notices = []
  context.mock.method(wx, 'showToast', options => notices.push(options.title))
  press()
  release()
  manager.started()
  await manager.finish()
  press()
  manager.started()
  release()
  await manager.finish(100)
  assert.match(notices.at(-1), /太短/)
  press()
  manager.error()
  assert.match(notices.at(-1), /权限/)
  press()
  manager.started()
  await manager.finish(55000)
  assert.equal(chat.data.recording, true)
  move(520)
  await release(520)
  assert.equal(manager.reads, 0)
  assert.equal(messages().length, count)
})

test('转文字只提交已有消息编号；拒绝不转，收起重开不重复计费，结果不发到会话', async context => {
  const { chat, press, release, manager, messages, count } = await voiceChat(context)
  press()
  manager.started()
  release()
  await manager.finish()
  const { id, payload } = messages().at(-1)
  const convert = () => chat.transcribeVoice({ currentTarget: { dataset: { id } } })
  const calls = []
  wx.cloud = { callFunction: async request => { calls.push(request); return { result: { text: '测试语音' } } } }
  store.online = true
  await convert()
  assert.equal(calls.length, 0)
  context.mock.method(wx, 'showModal', options => options.success({ confirm: true }))
  await convert()
  assert.deepEqual(calls[0].data, { action: 'transcribeVoice', data: { cid: chat.cid, msgId: id } })
  assert.equal(chat.data.transcripts[payload.ref].text, '测试语音')
  await convert()
  assert.equal(chat.data.transcripts[payload.ref].hidden, true)
  await convert()
  assert.equal(chat.data.transcripts[payload.ref].hidden, false)
  assert.equal(calls.length, 1)
  assert.equal(messages().length, count + 1)
  assert.equal(chat.data.draft, '')
})

test('一句话需求区分交付物和行业，保留预算范围，不猜测报价和现场条件', () => {
  const brief = require('../aimatch/utils/brief')
  const search = require('../aimatch/utils/search')
  const inspection = brief.analyze('我们厂每天安排三个人检查包装上的生产日期，能不能用 AI 解决？')
  assert.deepEqual(inspection.techs, ['vision', 'ocr'])
  assert.equal(inspection.budget, null)
  assert.match(inspection.criteria, /漏检、误报/)
  assert.equal(brief.analyze(brief.examples[1].text).category, 'small')
  const site = brief.analyze('包装厂想做一个官网，预算为 3000 到 6000 元，无需上门')
  assert.deepEqual(site.budget, { budgetMin: '3000', budgetMax: '6000' })
  assert.deepEqual(site.provisions, [])
  assert.deepEqual(search.projectScenes(brief.description(site, [])), ['web'])
  assert.equal(brief.analyze('客服知识库预算 2 至 3 万').budgetLabel, '20000–30000 元')
  assert.equal(brief.analyze('做个视频，预算 5000 至 3000').budget, null)
  assert.equal(brief.analyze('做个视频，预算 3-5 天完成').budget, null)
  assert.deepEqual(brief.analyze('需要到厂处理单据，不支持远程开发').provisions, ['onsite'])
  assert.deepEqual(brief.analyze('未说明具体任务').techs, [])
})

test('整理先预览再填表；拒绝覆盖保留原稿，采用时保留手填预算、标签和补充回答', async context => {
  await store.execute('reset')
  const form = page('needs/publish')
  await form.onShow()
  form.setData({ title: '已有的标题和草稿', desc: '原文', budgetMin: '2300', budgetMax: '3300' })
  form.onTech({ currentTarget: { dataset: { v: 'python' } } })
  form.saveDraft()
  const draft = readDraft(form.companyId)
  const count = store.myNeeds().length
  form.openAssistant()
  form.onSource({ currentTarget: { dataset: { index: 0 } } })
  await form.onAnalyze({ currentTarget: { dataset: { mode: 'local' } } })
  form.onAnswer({ currentTarget: { dataset: { index: 0 } }, detail: { value: '每分钟一百件' } })
  await form.useAdvice()
  assert.equal(form.data.desc, '原文')
  context.mock.method(wx, 'showModal', options => options.success({ confirm: true }))
  await form.useAdvice()
  assert.equal(form.data.assistant, false)
  assert.equal(form.data.budgetMin, '2300')
  assert.match(form.data.desc, /每分钟一百件/)
  assert.ok(form.projectTags().techs.includes('python'))
  form.onPreview()
  assert.deepEqual(form.data.preview.proposal.scenes, ['label_qc'])
  assert.equal(store.myNeeds().length, count)
  assert.deepEqual(readDraft(form.companyId), draft)
  wx.removeStorageSync(draftKey(form.companyId))
})

test('模型调用须先确认；只传描述、校验返回字段；无效结果回退，修改原文丢弃迟到结果', async context => {
  await store.execute('reset')
  const form = page('needs/publish')
  await form.onShow()
  form.setData({ online: true, title: '不该上传的项目标题', companyName: '不该上传的公司名' })
  form.openAssistant()
  let allowed = false
  context.mock.method(wx, 'showModal', options => options.success({ confirm: allowed }))
  const requests = []
  let response = '不合规的结果'
  wx.cloud = { extend: { AI: { createModel: () => ({ generateText: async request => {
    requests.push(request)
    return { choices: [{ message: { content: response } }] }
  } }) } } }
  context.after(() => { delete wx.cloud })
  const input = value => form.onSource({ currentTarget: { dataset: {} }, detail: { value } })
  const run = () => form.onAnalyze({ currentTarget: { dataset: { mode: 'cloud' } } })
  input('客服机器人接入网站')
  await run()
  assert.equal(requests.length, 0)
  allowed = true
  input('做个客服机器人，手机号13800000001')
  await run()
  assert.equal(requests.length, 0)
  input('客服机器人接入网站')
  await run()
  assert.match(form.data.analysisNote, /改用本机/)
  assert.equal(requests[0].messages[1].content, '客服机器人接入网站')
  assert.doesNotMatch(JSON.stringify(requests), /不该上传/)
  response = JSON.stringify({ title: '客户咨询知识库问答', category: 'enterprise', techs: ['rag', 'unknown'],
    plan: '整理产品手册并提供带引用的问答。', criteria: '分别核验问题答案和来源。', cost: '按资料和接口数量询价。', questions: ['有哪些文档？', '如何交给人工？'], budgetMin: 333 })
  await run()
  assert.match(form.data.analysisNote, /云端 AI/)
  assert.deepEqual(form.data.advice.techs, ['rag'])
  assert.equal(form.data.advice.budget, null)
  const pending = run()
  await Promise.resolve()
  input('我现在想要一个官网')
  await pending
  assert.equal(form.data.advice, null)
  assert.equal(form.data.analyzing, false)
})

test('需求到推荐：选择同类案例，标出上门和起报价问题，不给空简历编造理由', async context => {
  const search = require('../aimatch/utils/search')
  const need = { scenes: ['web'], techs: ['web_dev'], provisions: ['onsite'], budgetMax: 800 }
  const related = { title: '网站示例', scenes: ['web'], techs: ['web_dev'] }
  const profile = { cases: [{ title: '短片', scenes: ['video'] }, related], quote: '1000' }
  const result = search.talentMatch(profile, need)
  assert.equal(result.leadCase.title, '网站示例')
  assert.match(result.reason, /同类项目案例.*网页开发/)
  assert.match(result.check, /到厂.*超预算/)
  assert.equal(search.talentMatch({ canVisit: true }, need).points, 0)
  assert.equal(search.talentMatch({ cases: [] }, need).reason, '')
  await resetVerified(context)
  const form = page('needs/publish')
  await form.onShow()
  form.openAssistant()
  form.onSource({ currentTarget: { dataset: { index: 0 } } })
  await form.onAnalyze({ currentTarget: { dataset: { mode: 'local' } } })
  await form.useAdvice()
  form.onPreview()
  assert.equal(form.data.preview.proposal.budget, '面议')
  const saved = await store.execute('addNeed', form.data.preview.proposal)
  const home = page('needs/list')
  await home.onShow()
  home.onProject({ detail: { value: home.data.projects.findIndex(project => project.id === saved.id) } })
  assert.ok(home.data.matchCount > 0)
  assert.match(home.data.list[0].match.reason, /同类项目案例/)
  assert.equal(home.data.list[0].leadCase.scenes.includes('label_qc'), true)
  home.onProject({ detail: { value: 0 } })
  assert.equal(home.data.list[0].match, null)
})

test('双向推荐依据真实技能和案例排序，不杜撰匹配百分比，无资料时保留原序', () => {
  const search = require('../aimatch/utils/search')
  const skills = { techs: ['rag'], scenes: ['support'] }
  const other = { techs: ['vision'], scenes: ['label_qc'] }
  const entries = [other, skills]
  assert.equal(search.recommend(entries, [skills])[0], skills)
  assert.equal(search.recommend(entries, [{ cases: [skills] }])[0], skills)
  assert.deepEqual(search.recommend(entries, []), [other, skills])
})

test('双向推荐优先同类案例，预算和交付冲突降序但保留，只有同城或远程不加分', () => {
  const { suggestions, talentMatch } = require('../aimatch/utils/search')
  const brief = { title: '想做企业官网', provisions: ['remote'], budgetMax: 800 }
  const skill = { techs: ['web_dev'], provisions: ['remote'] }
  const same = { ...skill, cases: [{ title: '产品官网', scenes: ['web'] }] }
  const over = { ...same, quote: '1200' }
  const unrelated = { city: '南昌', provisions: ['remote'] }
  const people = [unrelated, over, skill, same]
  const ranked = suggestions(people, [brief], 'client')
  assert.equal(ranked[0].item, same)
  assert.equal(ranked.at(-1).item, unrelated)
  assert.equal(ranked.at(-1).match, null)
  assert.match(ranked.find(row => row.item === over).match.check, /预算/)
  assert.equal(talentMatch(unrelated, brief).points, 0)
  assert.equal(talentMatch({ techs: ['ocr'] }, { title: '药盒漏印' }).points, 0)
  const orders = [{ scenes: ['video'] }, brief, { ...brief, budgetMax: 1800 }]
  const results = suggestions(orders, [over], 'provider')
  assert.equal(results[0].item, orders[2])
  assert.match(results[0].match.reason, /同类项目案例/)
  assert.match(results[1].match.check, /预算/)
  assert.deepEqual(suggestions(orders, [], 'provider').map(row => row.item), orders)
  assert.deepEqual(suggestions(orders, [over], 'provider', true).map(row => row.item), orders)
  assert.equal(suggestions([skill], [{ ...brief, status: 'closed' }], 'client')[0].match, null)
})

test('相关技能核验和验收经历仅作辅助，重复合作不刷排名，分数与私有字段不参与', () => {
  const { talentMatch, suggestions } = require('../aimatch/utils/search')
  const need = { title: '新业务试做', desc: '制作一份企业官网', techs: ['web_dev', 'rag'], budgetMax: 800, terms: { period: '1周内' } }
  const sample = { title: '网页样稿', scenes: ['web'], techs: ['web_dev'], result: 'preview' }
  const delivered = { ...sample, result: 'delivered', title: '已有网站' }
  const person = { cases: [sample, delivered], quote: 980, partnerCount: 1, visible: false }
  const match = talentMatch(person, need)
  assert.equal(match.leadCase.title, delivered.title)
  assert.match(match.reason, /同类项目案例.*自述已交付.*平台验收/)
  assert.match(match.check, /未标明.*本周排期.*超预算 180 元/)
  assert.equal(talentMatch({ ...person, verifiedSkill: 'ocr' }, need).points, match.points)
  assert.equal(talentMatch({ ...person, partnerCount: 88, completed: 500, stars: 1, school: '示例', review: '评语' }, need).points, match.points)
  assert.ok(talentMatch({ ...person, verifiedSkill: 'web_dev' }, need).points > match.points)
  assert.equal(talentMatch({ partnerCount: 30, verifiedSkill: 'web_dev' }, need).points, 0)
  assert.equal(talentMatch({ ...person, communicationPaused: true }, need).points, 0)
  const orders = [need, { ...need, companyVerified: true, companyPartners: 2 }]
  assert.equal(suggestions(orders, [person], 'provider')[0].item, orders[1])
  assert.equal(suggestions(orders, [person], 'provider', true)[0].item, need)
})

test('双向屏蔽后推荐列表不再展示对方，旧会话保留，解除后恢复', async context => {
  await resetVerified(context)
  const home = page('needs/list')
  await home.onShow()
  assert.ok(home.data.list.some(row => row.id === 'p1'))
  await store.execute('blockPeer', { cid: 'c1', block: true })
  await home.onShow()
  assert.ok(!home.data.list.some(row => row.id === 'p1'))
  await store.execute('switchRole', { role: 'provider' })
  await home.onShow()
  assert.ok(!home.data.list.some(row => row.company_id === 'co1'))
  assert.ok(store.getConv('c1').blocked)
  await store.execute('switchRole', { role: 'client' })
  await store.execute('blockPeer', { cid: 'c1', block: false })
  await home.onShow()
  assert.ok(home.data.list.some(row => row.id === 'p1'))
})

test('隐私中心注册前不读取个人资料，推荐开关区分身份，删除仅作用于当前企业草稿', async context => {
  await resetVerified(context)
  const privacy = page('privacy')
  privacy.onLoad({ public: '1' })
  privacy.onShow()
  assert.equal(privacy.data.signedIn, false)
  const { setPersonalized } = require('../aimatch/utils/preferences')
  const company = store.getMe()
  const draft = { title: '临时草稿', desc: '', techs: [], provisions: [], scenes: [] }
  memory.set(draftKey(company.company_id), draft)
  memory.set(draftKey('other'), draft)
  context.after(() => { memory.delete(draftKey('other')); setPersonalized(company, true) })
  privacy.onLoad()
  privacy.onShow()
  assert.equal(privacy.data.hasDraft, true)
  privacy.onRemoveDraft()
  assert.ok(readDraft(company.company_id))
  context.mock.method(wx, 'showModal', options => options.success({ confirm: true }))
  privacy.onRemoveDraft()
  assert.equal(readDraft(company.company_id), null)
  assert.ok(readDraft('other'))
  privacy.onRanking({ detail: { value: false } })
  const home = page('needs/list')
  await home.onShow()
  assert.equal(home.data.rankedByProfile, false)
  assert.ok(home.data.list.every(row => !row.suggestion))
  await store.execute('switchRole', { role: 'provider' })
  await home.onShow()
  assert.equal(home.data.rankedByProfile, true)
  privacy.onShow()
  privacy.onRanking({ detail: { value: false } })
  await home.onShow()
  assert.ok(home.data.list.length && home.data.list.every(row => !row.reason))
  privacy.onRanking({ detail: { value: true } })
  await store.execute('reset')
})
