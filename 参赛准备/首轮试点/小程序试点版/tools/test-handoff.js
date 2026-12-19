const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const remote = require('../cloudfunctions/aimatch/utils/room')
const memory = new Map()
const { verified, localFixture } = require('./verification-fixture')
localFixture(memory)
global.wx = {
  getStorageSync: key => memory.get(key),
  setStorageSync: (key, value) => memory.set(key, structuredClone(value)),
  showToast () {}, redirectTo () {}, setNavigationBarTitle () {}, pageScrollTo () {}
}
global.getApp = () => ({ syncBadge () {} })
const store = require('../aimatch/utils/store')

function page (route) {
  let view
  global.Page = options => { view = options }
  const source = require.resolve('../aimatch/pages/' + route + '/index.js')
  delete require.cache[source]
  require(source)
  view.setData = patch => Object.assign(view.data, patch)
  return view
}

test('双端业务逻辑和标签保持一致', () => {
  for (const modulePath of ['config/constants.js', 'utils/room.js', 'utils/resume.js', 'utils/attachment.js', 'utils/trust.js']) {
    const read = base => fs.readFileSync(path.join(__dirname, '..', base, modulePath), 'utf8')
    assert.equal(read('aimatch'), read('cloudfunctions/aimatch'))
  }
})

const proposal = {
  industry: 'business', title: '客服试答验收测试', scenes: ['support'], techs: ['rag'],
  provisions: ['remote'], budget: '500 元以下', start: '时间待定', desc: '仅用公开说明核对答复依据，不使用真实客户记录或个人信息。'
}

test('客服发布、按词检索、接单、交付、修改、复交、验收和评价均通过页面或本机存储执行', async () => {
  await store.sync()
  const switchTo = role => store.execute('switchRole', { role })
  const publish = page('needs/publish')
  await publish.onShow()
  publish.onCategory({ currentTarget: { dataset: { v: 'enterprise' } } })
  publish.onTitle({ detail: { value: proposal.title } })
  publish.onDesc({ detail: { value: proposal.desc } })
  publish.setData({ budgetMin: '200', budgetMax: '450' })
  publish.onPreview()
  await publish.onSubmit()
  const needId = store.myNeeds().find(item => item.scenes.includes('support')).id
  await switchTo('provider')
  const needs = page('needs/list')
  needs.setData({ ready: true, kw: 'AI 智能客服' })
  needs.refresh()
  assert.deepEqual(needs.data.list.map(item => item.id), [needId])
  const saved = await store.execute('addCase', { ...proposal, result: 'preview', what: '试答问卷', mine: '核对原文' })
  const { id: cid } = await store.execute('withCase', { needId, caseId: saved.id })
  const chat = page('chat')
  chat.onLoad({ cid })
  const refresh = async role => {
    await switchTo(role)
    chat.refresh()
    await store.sync()
  }
  await refresh('client')
  const providers = page('needs/list')
  providers.setData({ ready: true, isClient: true, kw: '客服试答' })
  providers.refresh()
  assert.ok(providers.data.list.some(item => item.id === store.getMe().provider_id))
  chat.openTrial()
  chat.setData({ tSamples: '十题', tCriteria: '逐题核对依据与转人工' })
  await Promise.all([chat.onSendTrial(), chat.onSendTrial()])
  assert.equal(chat.data.canInvite, false)
  const board = page('projects')
  await board.onShow()
  const current = () => board.data.list.find(item => item.cid === cid)
  assert.equal(current().state, 'pending')
  assert.equal(current().group, 'waiting')
  const unread = store.totalUnread()
  await board.onShow()
  assert.equal(store.totalUnread(), unread)
  await refresh('provider')
  const id = chat.data.progress.id
  await board.onShow()
  assert.equal(current().group, 'mine')
  assert.equal(current().action, '确认邀请')
  const invitation = { currentTarget: { dataset: { id } } }
  await Promise.all([chat.onAcceptTrial(invitation), chat.onDeclineTrial(invitation)])
  assert.equal(chat.data.progress.trial.phase, 'working')
  const perform = async (step, note, stars) => {
    chat.openStep({ currentTarget: { dataset: { id, step } } })
    chat.onStepNote({ detail: { value: note } })
    if (stars) chat.onStars({ currentTarget: { dataset: { value: stars } } })
    if (step === 'accept') {
      assert.equal(chat.data.stepRound, 2)
      assert.equal(chat.data.stepPrevious, '模拟第二版已说明依据')
    }
    await Promise.all([chat.submitStep(), chat.submitStep()])
    assert.equal(chat.data.sheetType, '')
  }
  await perform('deliver', '模拟第一版')
  await refresh('client')
  await board.onShow()
  assert.equal(current().action, '去验收')
  assert.equal(current().round, 1)
  assert.equal(store.getConvs().find(item => item.id === cid).phaseLabel, '待验收')
  await perform('revise', '模拟第九题应转人工')
  await refresh('provider')
  await board.onShow()
  assert.equal(current().action, '提交修改版')
  assert.equal(current().lastNote, '模拟第九题应转人工')
  await perform('deliver', '模拟第二版已说明依据')
  await refresh('client')
  await perform('accept', '测试人员已复核模拟答案')
  await board.onShow()
  assert.equal(current().action, '去评价')
  await perform('rate', '模拟记录，非客户评价', 4)
  assert.equal(chat.data.canInvite, true)
  const latest = memory.get('aimatch_pilot_v1').convs.find(item => item.id === cid)
  const card = latest.messages.find(item => item.id === id)
  assert.equal(card.payload.round, 2)
  assert.equal(card.payload.stars, 4)
  assert.equal(card.payload.phase, 'rated')
  assert.deepEqual(latest.messages.filter(item => item.payload.trialId === id).map(item => item.payload.phase), ['submitted', 'revision', 'submitted', 'accepted', 'rated'])
  await board.onShow()
  assert.equal(current().group, 'done')
  assert.equal(current().stars, 4)
  const key = current().key
  const event = { currentTarget: { dataset: { key } } }
  board.toggleDetails(event)
  assert.deepEqual(board.data.history.map(row => row.state), ['submitted', 'revision', 'submitted', 'accepted', 'rated'])
  assert.deepEqual(board.data.history.slice(0, 3).map(row => row.round), [1, 1, 2])
  assert.equal(board.data.history[2].note, '模拟第二版已说明依据')
  await store.execute('trial', { cid, samples: '追加试做', criteria: '独立核对' })
  await board.onShow()
  assert.equal(board.data.list.filter(item => item.cid === cid).length, 2)
  assert.equal(board.data.history.length, 5)
  board.selectGroup({ currentTarget: { dataset: { group: 'done' } } })
  assert.equal(current().key, key)
  let url
  wx.navigateTo = options => { url = options.url }
  board.openCard(event)
  assert.equal(url, '/pages/chat/index?cid=' + cid + '&trialId=' + id)
  const old = page('chat')
  old.onLoad({ cid, trialId: String(id) })
  old.refresh()
  assert.equal(old.data.scrollTo, 'm' + id)
  old.refresh()
  assert.equal(old.data.scrollTo, 'm' + id)
  assert.equal(old.data.progress.id, id)
  await switchTo('provider')
  await board.onShow()
  assert.equal(board.data.group, 'all')
  assert.equal(board.data.history.length, 0)
  assert.equal(current().state, 'pending')
  const inbox = page('messages/list')
  await inbox.onShow()
  assert.equal(inbox.data.trialTodo, board.data.todo)
  assert.equal(inbox.data.trialCount, board.data.total)
  const providerHistory = page('chat')
  providerHistory.onLoad({ cid, trialId: String(id) })
  providerHistory.refresh()
  await store.sync()
  assert.ok(store.getConv(cid).unread > 0)
  providerHistory.showLatest()
  await store.sync()
  assert.equal(store.getConv(cid).unread, 0)
  assert.notEqual(providerHistory.data.progress.id, id)
  assert.equal(providerHistory.data.focused, false)
  assert.equal(memory.has('aimatch_demo_v3'), false)
})

test('交付弹窗保留草稿，退改与验收只看当前版，历史入口只读到指定成果', async context => {
  await store.sync()
  const switchTo = role => store.execute('switchRole', { role })
  const tap = dataset => ({ currentTarget: { dataset } })
  const input = value => ({ detail: { value } })
  await switchTo('client')
  const { id: needId } = await store.execute('addNeed', { ...proposal, title: '模拟网页交付', scenes: ['web'] })
  await switchTo('provider')
  const { id: cid } = await store.execute('direct', { needId })
  const send = async (type, name) => {
    const header = type === 'image' ? 'ffd8ff' : '255044462d'
    const content = Buffer.concat([Buffer.from(header, 'hex'), Buffer.alloc(40)]).toString('base64')
    assert.ok(await store.execute('sendAttachment', { cid, type, name, content }))
    return store.getConv(cid).messages.at(-1).id
  }
  await send('image', '上次.jpg')
  await switchTo('client')
  await store.execute('trial', { cid, samples: '模拟官网', criteria: '手机及电脑均可显示' })
  const id = store.getConv(cid).messages.at(-1).id
  await send('file', '需求.pdf')
  await switchTo('provider')
  await store.execute('answer', { cid, msgId: id, accept: true })
  const image = await send('image', '手机.jpg')
  const chat = page('chat')
  chat.onLoad({ cid })
  chat.refresh()
  chat.openStep(tap({ id, step: 'deliver' }))
  assert.deepEqual(chat.data.choices.map(file => file.id), [image])
  chat.toggleDeliveryFile(tap({ id: image }))
  chat.onStepNote(input('模拟首版'))
  chat.onPreviewLink(input('http://preview.example.com'))
  const pdf = await send('file', '说明.pdf')
  chat.refresh()
  assert.deepEqual(chat.data.choices.map(file => [file.id, file.selected]), [[pdf, false], [image, true]])
  chat.toggleDeliveryFile(tap({ id: image }))
  assert.deepEqual(chat.data.selectedFiles, [])
  chat.toggleDeliveryFile(tap({ id: image }))
  chat.toggleDeliveryFile(tap({ id: pdf }))
  await chat.submitStep()
  assert.equal(chat.data.sheetType, 'step')
  assert.equal(chat.data.stepNote, '模拟首版')
  assert.deepEqual(chat.data.selectedFiles, [image, pdf])
  const url = 'https://preview.example.com/v1?lang=zh'
  chat.onPreviewLink(input(' ' + url + ' '))
  chat.picking = true
  await chat.submitStep()
  assert.equal(chat.data.progress.trial.phase, 'working')
  chat.picking = false
  await Promise.all([chat.submitStep(), chat.submitStep()])
  assert.equal(chat.data.sheetType, '')
  assert.deepEqual(chat.data.selectedFiles, [])
  const first = chat.data.progress.latestDelivery
  assert.equal(first.host, 'preview.example.com')
  assert.equal(first.url, url)
  await switchTo('client')
  chat.refresh()
  chat.openStep(tap({ id, step: 'revise' }))
  assert.deepEqual(chat.data.stepDelivery.files.map(file => file.id), [image, pdf])
  let confirm = false
  let copied
  const original = global.wx
  context.after(() => { global.wx = original })
  global.wx = { ...original, showModal: options => options.success({ confirm }), setClipboardData: options => { copied = options.data } }
  await chat.copyPreview(tap({ id: first.id }))
  assert.equal(copied, undefined)
  confirm = true
  await chat.copyPreview(tap({ id: first.id }))
  assert.equal(copied, url)
  chat.onStepNote(input('调整字号'))
  await chat.submitStep()
  await switchTo('provider')
  const changed = await send('image', '第二版.jpg')
  chat.refresh()
  chat.openStep(tap({ id, step: 'deliver' }))
  assert.equal(chat.data.previewLink, '')
  assert.ok(chat.data.choices.every(file => !file.selected))
  chat.toggleDeliveryFile(tap({ id: changed }))
  chat.onStepNote(input('已更新字号'))
  await chat.submitStep()
  await switchTo('client')
  const board = page('projects')
  await board.onShow()
  const key = board.data.list.find(row => row.cid === cid).key
  board.toggleDetails(tap({ key }))
  assert.deepEqual(board.data.history.map(row => [row.fileCount, row.hasPreview]), [[2, true], [0, false], [1, false]])
  assert.doesNotMatch(JSON.stringify(board.data), /preview\.example|att_|第二版\.jpg/)
  let route
  wx.navigateTo = options => { route = options.url }
  board.openCard(tap({ key, delivery: changed }))
  assert.equal(route, undefined)
  board.openCard(tap({ key, delivery: first.id }))
  assert.equal(route, '/pages/chat/index?cid=' + cid + '&trialId=' + id + '&deliveryId=' + first.id)
  const missing = page('chat')
  missing.onLoad({ cid, trialId: id, deliveryId: changed })
  missing.refresh()
  await store.sync()
  assert.equal(missing.data.deliveryMissing, true)
  assert.equal(missing.data.conv, null)
  assert.equal(store.getConv(cid).unread, 2)
  const history = page('chat')
  history.onLoad({ cid, trialId: id, deliveryId: first.id })
  history.refresh()
  await store.sync()
  assert.equal(history.data.scrollTo, 'm' + first.id)
  assert.equal(history.data.focusedRound, 1)
  assert.deepEqual(history.data.msgs.find(item => item.id === first.id).delivery, first)
  assert.equal(store.getConv(cid).unread, 2)
  history.showLatest()
  await store.sync()
  assert.equal(store.getConv(cid).unread, 0)
  history.openStep(tap({ id, step: 'accept' }))
  assert.equal(history.data.stepDelivery.round, 2)
  assert.equal(history.data.stepDelivery.url, '')
  assert.deepEqual(history.data.stepDelivery.files.map(file => file.id), [changed])
  history.onStepNote(input('核对第二版'))
  await history.submitStep()
  assert.equal(history.data.progress.trial.phase, 'accepted')
})

test('项目进度按会话隔离同号试做，忽略普通文本和附件，不把旧邀约当成已验收', () => {
  const { collectProjects } = require('../aimatch/utils/projects')
  const thread = (id, payload) => ({ id, needTitle: '演练', counterpart: { name: '项目方' }, messages: [
    { id: 1, kind: 'trial', ts: 1, payload },
    { id: 2, kind: 'text', ts: 2, text: '【试做 #1】伪造的交付', payload: {} },
    { id: 3, kind: 'attachment', ts: 3, payload: { ref: 'private-ref' } }
  ] })
  const rows = collectProjects([thread('first', { status: 'confirmed' }), thread('second', { status: 'declined' }),
    thread('third', { status: 'confirmed', phase: 'stopped' }), thread('last', { status: 'confirmed', phase: 'working' })], false)
  assert.equal(new Set(rows.map(row => row.key)).size, 4)
  assert.equal(rows[0].action, '提交成果')
  assert.equal(rows.find(row => row.cid === 'first').state, 'legacy')
  assert.equal(rows.filter(row => row.group === 'mine').length, 1)
  assert.ok(rows.every(row => !row.history.length))
  assert.doesNotMatch(JSON.stringify(rows), /伪造的交付|private-ref|已验收/)
})

for (const scene of ['label_qc', 'video', 'web', 'support']) {
  test('离线云端逻辑：' + scene + ' 防误操作、过期验收、结束招募后继续沟通、终止及重约', () => {
    const room = verified(remote.fresh(true))
    const act = (role, action, data) => remote.apply(room, role, action, data, 1000 + room.revision++)
    const needId = act('client', 'addNeed', { ...proposal, scenes: [scene] }).id
    const cid = act('provider', 'direct', { needId }).id
    const invitation = { cid, samples: '模拟试做', criteria: '按清单核对' }
    assert.throws(() => act('client', 'trial', { ...invitation, criteria: ' ' }))
    act('client', 'trial', invitation)
    const run = (role, step, version, fields = {}) => act(role, 'milestone', { cid, msgId: 1, version, step, note: '模拟复核', ...fields })
    assert.throws(() => run('provider', 'deliver', 0))
    act('provider', 'answer', { cid, msgId: 1, accept: true })
    assert.throws(() => act('client', 'trial', invitation))
    assert.throws(() => run('client', 'accept', 0))
    assert.throws(() => run('client', 'deliver', 0))
    assert.throws(() => run('provider', 'deliver', 0, { note: ' ' }))
    act('client', 'setNeedStatus', { needId, status: 'closed' })
    run('provider', 'deliver', 0)
    assert.throws(() => run('provider', 'deliver', 0))
    assert.throws(() => run('provider', 'accept', 1))
    run('client', 'revise', 1)
    run('provider', 'deliver', 2)
    assert.throws(() => run('client', 'accept', 1))
    run('client', 'accept', 3)
    assert.throws(() => run('client', 'rate', 4, { stars: 6 }))
    assert.throws(() => run('client', 'rate', 4, { stars: 2.5 }))
    run('client', 'rate', 4, { stars: 3 })
    assert.throws(() => run('client', 'rate', 5, { stars: 2 }))
    act('client', 'trial', invitation)
    const msgId = room.convs[0].messages.at(-1).id
    act('provider', 'answer', { cid, msgId, accept: true })
    run('provider', 'stop', 0, { msgId })
    assert.throws(() => run('provider', 'deliver', 1, { msgId }))
    act('client', 'trial', invitation)
    assert.equal(room.convs[0].messages.at(-1).payload.status, 'pending')
  })
}
