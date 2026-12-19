const assert = require('node:assert/strict')
const { test, before } = require('node:test')
const memory = new Map()
require('./verification-fixture').localFixture(memory)
global.wx = {
  getStorageSync: key => memory.get(key),
  setStorageSync: (key, value) => memory.set(key, structuredClone(value)),
  showToast: () => {}
}
const store = require('../aimatch/utils/store')
const search = require('../aimatch/utils/search')
const switchTo = role => store.execute('switchRole', { role })
before(async () => {
  assert.equal(store.online, false, '仅供本机离线测试')
  await store.sync()
})

function cards (route, fields) {
  let page
  global.Page = options => { page = options }
  const entry = require.resolve('../aimatch/pages/' + (route === 'providers/list' ? 'needs/list' : route) + '/index.js')
  delete require.cache[entry]
  require(entry)
  page.data = { ...page.data, ready: true, isClient: store.getMe().role === 'client', ...fields }
  page.setData = patch => Object.assign(page.data, patch)
  page.refresh()
  return page.data.list
}

function list (route, fields) {
  return cards(route, fields).map(item => item.id)
}

test('短句仍给出五个标签', () => {
  assert.equal(search.describe('药盒批号漏印').length, 5)
  assert.ok(list('providers/list', { kw: '药盒批号漏印' }).includes('p1'))
})

test('网页和视频可以按技能或公开项目标题查找，不要求重复填写场景', () => {
  const rows = [
    { techs: ['web_dev'], city: '南昌', provisions: ['remote'] },
    { techs: ['aigc_video'], city: '长沙' },
    { title: '制作产品官网', scenes: [] },
    { cases: [{ title: '产品短视频剪辑' }] },
    { needs: [{ title: '企业官网开发' }] }
  ]
  const find = keyword => search.rank(keyword, rows, item => item.title).map(item => rows.indexOf(item)).sort()
  assert.deepEqual(find('网页制作'), [0, 2, 4])
  assert.deepEqual(find('视频剪辑'), [1, 3])
  assert.deepEqual(find('南昌远程网页制作'), [0])
  assert.deepEqual(find('南昌到厂网页制作'), [])
  assert.deepEqual(find('网页制作火星材质'), [])
  assert.deepEqual(rows[2].scenes, [])
})

test('全角技术词可搜索，明确的技术要求不会被场景推测替代', () => {
  const rows = [
    { city: '南昌', techs: ['ocr'], scenes: ['label_qc'] },
    { city: '南昌', techs: ['vision'], scenes: ['label_qc'] },
    { city: '上海', cases: [{ techs: ['ocr'], scenes: ['label_qc'] }] },
    { techs: ['plc'] }, { techs: ['mes'] }, { title: '采购单接入 ERP' }
  ]
  const find = keyword => search.rank(keyword, rows, item => [item.city, item.title]).map(item => rows.indexOf(item))
  assert.deepEqual(find('南昌 ＯＣＲ'), [0])
  assert.deepEqual(find('药盒 OCR'), [0, 2])
  assert.deepEqual(find('ＰＬＣ 对接'), [3])
  assert.deepEqual(find('MES'), [4])
  assert.deepEqual(find('ERP对接'), [5])
  assert.deepEqual(find('药盒批号'), [0, 1, 2])
})

test('人才卡片优先展示符合明确技术和业务方向的案例', () => {
  const cases = [{ scenes: ['label_qc'], techs: ['vision'] }, { scenes: ['label_qc'], techs: ['ocr'] }, { techs: ['web_dev'] }]
  assert.equal(search.leadCase({ cases }, '药盒 OCR'), cases[1])
  assert.equal(search.leadCase({ cases }, 'ＯＣＲ'), cases[1])
  assert.equal(search.leadCase({ cases }, '网页制作'), cases[2])
  assert.equal(search.leadCase({ cases }, ''), cases[0])
})

for (const [scene, keyword, label, other] of [['video', 'AI 视频制作', '样片', '网页制作'], ['web', '帮我做一个企业官网', '网页预览', '短视频']]) {
  test(label + '：小型定制按描述匹配、双向检索、案例和试做邀约', async () => {
    await switchTo('client')
    assert.ok(list('providers/list', { kw: keyword }).includes('demo_' + scene))
    let form
    global.Page = options => { form = options }
    const source = require.resolve('../aimatch/pages/needs/publish/index.js')
    delete require.cache[source]
    require(source)
    form.setData = patch => Object.assign(form.data, patch)
    form.onLoad({ category: 'small' })
    await form.onShow()
    form.onTitle({ detail: { value: keyword } })
    form.onDesc({ detail: { value: '提供已授权的图文素材，请交付一版预览，并说明修改次数与费用。' } })
    form.onProv({ currentTarget: { dataset: { v: 'remote' } } })
    assert.equal(form.data.descLen, form.data.desc.length)
    assert.equal(form.data.category, 'small')
    assert.ok(form.data.provList.find(item => item.value === 'remote').on)
    form.setData({ budgetMin: '500', budgetMax: '999' })
    wx.redirectTo = () => {}
    wx.pageScrollTo = () => {}
    form.onPreview()
    await form.onSubmit()
    const proposal = store.myNeeds().find(item => item.scenes.includes(scene))
    assert.equal(proposal.budget, '500–999 元')
    await switchTo('provider')
    assert.ok(list('needs/list', { kw: keyword }).includes(proposal.id))
    assert.ok(!list('needs/list', { kw: other }).includes(proposal.id))
    const example = store.getCase('preview_' + scene)
    const saved = await store.execute('addCase', example)
    const thread = await store.execute('withCase', { needId: proposal.id, caseId: saved.id, note: '先核对授权' })
    const cid = thread.id
    await switchTo('client')
    assert.equal(store.getConv(cid).messages.at(-1).caseInfo.resultLabel, '样稿预览')
    assert.ok(list('providers/list', { kw: keyword }).includes('p1'))
    assert.equal(search.leadCase(store.getProvider('p1'), keyword).id, saved.id)
    await store.execute('trial', { cid, samples: label, date: '周五', criteria: '按约定交付预览' })
    await switchTo('provider')
    const invitation = store.getConv(cid).messages.at(-1)
    assert.ok(store.getConv(cid).lastText.includes(label + '邀请'))
    assert.equal(invitation.text, '约' + label)
    await store.execute('answer', { cid, msgId: invitation.id, accept: true })
    await switchTo('client')
    assert.equal(store.getConv(cid).messages.at(-1).text, '已接受' + label + '邀请')
    assert.equal(store.getConv(cid).messages.at(-2).trial.status, 'confirmed')
  })
}
test('长句按可寄样条件找到同类案例', () => {
  const result = list('providers/list', { kw: '我们厂的药盒批号偶尔少印一位，想找能先寄样试测的团队' })
  assert.deepEqual(result.slice().sort(), ['p1', 'p6'])
})
test('首页和附近人才都优先展示搜索对应的项目，求职端能按系统名称找在招需求', async () => {
  await switchTo('client')
  for (const route of ['providers/list', 'nearby']) {
    const person = cards(route, { kw: '视频剪辑', kind: route === 'nearby' ? 'providers' : 'all' }).find(item => item.id === 'p1')
    assert.ok(person.leadCase.scenes.includes('video'))
  }
  assert.ok(list('providers/list', { kw: 'ＰＬＣ对接' }).includes('p2'))
  assert.ok(!list('providers/list', { kw: 'ＰＬＣ对接' }).includes('p4'))
  assert.ok(list('providers/list', { kw: '对接ERP' }).includes('p4'))
  await switchTo('provider')
  assert.ok(list('needs/list', { kw: 'ＥＲＰ对接' }).includes('n2'))
  assert.ok(!list('needs/list', { kw: 'PLC对接' }).includes('n2'))
  await switchTo('client')
})
test('保留城市、交付方式和未识别的专有词约束', () => {
  assert.deepEqual(list('providers/list', { kw: '南昌药盒批号漏印可寄样' }), ['p6'])
  assert.deepEqual(list('providers/list', { kw: '南昌药盒批号漏印需上门' }), [])
  assert.deepEqual(list('providers/list', { kw: '药盒批号火星材质' }), [])
  assert.deepEqual(list('providers/list', { kw: '不存在的专有名词' }), [])
})
test('双方能从附近列表找到对方，同角色排除自己', async () => {
  await switchTo('client')
  assert.ok(list('nearby', { kind: 'providers' }).includes('p1'))
  assert.ok(!list('nearby', { kind: 'companies' }).includes('co1'))
  await switchTo('provider')
  assert.ok(list('nearby', { kind: 'companies' }).includes('co1'))
  assert.ok(!list('nearby', { kind: 'providers' }).includes('p1'))
})
test('单机切换角色：发布、带案例联系、已读回执、邀约、确认、关闭', async () => {
  await switchTo('client')
  const proposal = await store.execute('addNeed', {
    title: '药盒喷码批号漏印复核', industry: 'print', budget: '面议', start: '时间待定',
    desc: '仅用模拟样品验证药盒喷码批号是否有缺位，先约定复核方法再安排试测。',
    scenes: ['label_qc'], techs: ['ocr'], provisions: ['sample']
  })
  await switchTo('provider')
  assert.ok(store.getNeeds({ scenes: ['label_qc'] }).some(item => item.id === proposal.id))
  const thread = await store.execute('withCase', { needId: proposal.id, caseId: 'ca1', note: '先确认判定口径' })
  const cid = thread.id
  await switchTo('client')
  const card = store.getConv(cid).messages.at(-1)
  assert.equal(card.kind, 'case')
  await store.execute('markRead', { cid, throughId: card.id })
  await store.execute('trial', { cid, samples: '模拟合格样和缺位样', date: '待双方确认', criteria: '逐件记录漏检与误检' })
  await switchTo('provider')
  const conversation = store.getConv(cid)
  assert.ok(conversation.messages.find(item => item.id === card.id).read)
  const invitation = conversation.messages.at(-1)
  assert.equal(invitation.trial.status, 'pending')
  await store.execute('answer', { cid, msgId: invitation.id, accept: true })
  await switchTo('client')
  assert.equal(store.getConv(cid).stage, 'sample')
  assert.equal(store.getConv(cid).messages.find(item => item.id === invitation.id).trial.status, 'confirmed')
  await store.execute('setNeedStatus', { needId: proposal.id, status: 'closed' })
  assert.ok(!store.getNeeds({}).some(item => item.id === proposal.id))
})
