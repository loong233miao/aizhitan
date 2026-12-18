const { test } = require('node:test')
const assert = require('node:assert/strict')
const remote = require('../cloudfunctions/aimatch/utils/room')
const constants = require('../cloudfunctions/aimatch/config/constants')
const local = require('../aimatch/config/constants')

test('两端小单标签和预算一致，云端初始状态不注入演示档案', () => {
  for (const field of ['BUDGETS', 'RESULTS', 'TAG_GROUPS']) assert.deepEqual(local[field], constants[field])
  const state = remote.fresh(true)
  assert.equal(state.cases.length, 0)
  assert.equal(state.providers.length, 1)
})

for (const [scene, tech, expected] of [['video', 'aigc_video', '样片'], ['web', 'web_dev', '网页预览']]) {
  test('离线调用云函数业务逻辑：' + expected + '、婉拒和重约', () => {
    const state = remote.fresh(true)
    const act = (role, action, input) => remote.apply(state, role, action, input, 1000 + state.revision++)
    const data = { industry: 'business', title: '小单交付流程测试', scenes: [scene], techs: [tech], provisions: ['remote'], budget: '500 元以下', start: '时间待定', desc: '这是已授权素材的单机演示，请先约好预览时间，并核对验收标准。' }
    const needId = act('client', 'addNeed', data).id
    const caseId = act('provider', 'addCase', { ...data, result: 'preview', what: '演示任务', mine: '制作预览' }).id
    const cid = act('provider', 'withCase', { needId, caseId }).id
    const invitation = { cid, samples: expected, criteria: '仅展示已授权内容' }
    act('client', 'trial', invitation)
    const messages = state.convs[0].messages
    assert.equal(messages.at(-1).text, '约' + expected)
    assert.throws(() => act('client', 'trial', invitation), /已有待确认/)
    act('provider', 'answer', { cid, msgId: messages.at(-1).id, accept: false })
    assert.equal(messages.at(-1).text, '已婉拒本次' + expected + '邀请')
    act('client', 'trial', invitation)
    act('provider', 'answer', { cid, msgId: messages.at(-1).id, accept: true })
    assert.equal(messages.at(-1).text, '已接受' + expected + '邀请')
  })
}
