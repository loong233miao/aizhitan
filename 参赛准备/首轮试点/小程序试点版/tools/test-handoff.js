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
  await chat.onSendTrial()
  assert.equal(chat.data.canInvite, false)
  await refresh('provider')
  const id = chat.data.progress.id
  await chat.onAcceptTrial({ currentTarget: { dataset: { id } } })
  const perform = async (step, note, stars) => {
    chat.openStep({ currentTarget: { dataset: { id, step } } })
    chat.onStepNote({ detail: { value: note } })
    if (stars) chat.onStars({ currentTarget: { dataset: { value: stars } } })
    await chat.submitStep()
    assert.equal(chat.data.sheetType, '')
  }
  await perform('deliver', '模拟第一版')
  await refresh('client')
  assert.equal(store.getConvs().find(item => item.id === cid).phaseLabel, '待验收')
  await perform('revise', '模拟第九题应转人工')
  await refresh('provider')
  await perform('deliver', '模拟第二版已说明依据')
  await refresh('client')
  await perform('accept', '测试人员已复核模拟答案')
  await perform('rate', '模拟记录，非客户评价', 4)
  assert.equal(chat.data.canInvite, true)
  const latest = memory.get('aimatch_pilot_v1').convs.find(item => item.id === cid)
  const card = latest.messages.find(item => item.id === id)
  assert.equal(card.payload.round, 2)
  assert.equal(card.payload.stars, 4)
  assert.equal(card.payload.phase, 'rated')
  assert.deepEqual(latest.messages.filter(item => item.payload.trialId === id).map(item => item.payload.phase), ['submitted', 'revision', 'submitted', 'accepted', 'rated'])
  assert.equal(memory.has('aimatch_demo_v3'), false)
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
