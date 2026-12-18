const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const room = require('../cloudfunctions/aimatch/utils/room')

test('云函数入口模拟：两个虚构微信身份独立同步、重试与读回', async () => {
  const record = {}
  const db = {
    runTransaction: callback => callback(db),
    collection (name) {
      assert.equal(name, 'aimatch_rooms')
      return { doc: id => {
        assert.equal(id, 'pilot_v1')
        return {
          get: async () => ({ data: structuredClone(record) }),
          set: async ({ data }) => Object.assign(record, structuredClone(data))
        }
      } }
    }
  }
  const source = fs.readFileSync(path.join(__dirname, '../cloudfunctions/aimatch/index.js'), 'utf8')
  function device (identity) {
    const sdk = { init () {}, database: () => db, getWXContext: () => ({ OPENID: identity }) }
    const sandbox = {
      Buffer, console, exports: {}, process: { env: { CLIENT_OPENID: 'mock-A', PROVIDER_OPENID: 'mock-B' } },
      require: moduleName => moduleName === 'wx-server-sdk' ? sdk : room
    }
    vm.runInNewContext(source, sandbox)
    return (action, data, revision) => sandbox.exports.main({ action, data, revision })
  }
  const client = device('mock-A')
  const provider = device('mock-B')
  assert.equal((await client('sync')).view.me.role, 'client')
  assert.equal((await provider('sync')).view.me.role, 'provider')
  const request = await client('addNeed', {
    industry: 'business', title: '模拟客服试答任务', scenes: ['support'], techs: ['rag'], provisions: ['remote'],
    desc: '仅供验证的虚构客服试答流程，按公开的十题标准复核输出与拒答情况。', budget: '面议', start: '时间待定'
  })
  const needId = request.value.id
  const contact = await provider('direct', { needId })
  const cid = contact.value.id
  const invitation = await client('trial', { cid, samples: '十题', criteria: '逐条确认出处和转人工' })
  const versionBeforeAnswer = invitation.view.revision
  const msgId = invitation.view.convs[0].messages[0].id
  await provider('answer', { cid, msgId, accept: true })
  const submit = { cid, msgId, step: 'deliver', note: '按十题记录核对', version: 0 }
  const delivery = await provider('milestone', submit)
  assert.match((await provider('milestone', submit)).error, /进度/)
  const inbox = (await client('sync', {}, versionBeforeAnswer)).view
  assert.equal(inbox.revision, delivery.view.revision)
  assert.equal(inbox.convs[0].messages.at(-1).mine, false)
  await client('milestone', { cid, msgId, step: 'accept', note: '已模拟验收', version: 1 })
  await client('milestone', { cid, msgId, step: 'rate', note: '模拟评价', stars: 4, version: 2 })
  const reconnected = device('mock-B')
  const synced = (await reconnected('sync')).view
  const card = synced.convs[0].messages[0].payload
  assert.equal(card.phase, 'rated')
  assert.equal(card.stars, 4)
  assert.equal((await reconnected('sync', {}, synced.revision)).unchanged, true)
})
