const { test } = require('node:test')
const assert = require('node:assert/strict')
const { split, restore } = require('../cloudfunctions/aimatch/utils/partition')
const storage = require('../cloudfunctions/aimatch/utils/storage')
const room = require('../cloudfunctions/aimatch/utils/room')
const accounts = require('../cloudfunctions/aimatch/utils/accounts')

function fixture () {
  const state = room.fresh(true)
  const operate = (role, action, input) => room.apply(state, role, action, input, ++state.revision * 11000)
  const needId = operate('client', 'addNeed', { category: 'small', title: '模拟多页消息项目', negotiable: true,
    desc: '使用模拟数据核对网站的页面内容及在不同设备上的显示效果。' }).id
  const cid = operate('provider', 'direct', { needId }).id
  for (let index = 0; index < 201; index++) operate('provider', 'send', { cid, text: String(index) + '测'.repeat(495) })
  operate('client', 'trial', { cid, samples: '网页样稿', criteria: '电脑和手机显示正常' })
  operate('provider', 'answer', { cid, msgId: 202, accept: true })
  operate('provider', 'deliverResult', { cid, msgId: 202, step: 'deliver', version: 0, note: '模拟交付', url: 'https://preview.example.com/test' })
  accounts.register(state, 'other', { role: 'provider', name: '模拟第三人', direction: '设计', accepted: true })
  return { state, cid }
}

function database (state) {
  let docs = structuredClone(split(state))
  const writes = []
  function connection (documents, failAt) {
    return { collection (name) {
      assert.equal(name, 'aimatch_v2')
      return { doc: key => ({
        get: async () => ({ data: structuredClone(documents.get(key)) }),
        set: async ({ data }) => {
          if (key === failAt) throw new Error('模拟写入失败')
          documents.set(key, structuredClone(data))
          writes.push(key)
        },
        remove: async () => documents.delete(key)
      }) }
    } }
  }
  return {
    writes, inspect: () => structuredClone(docs),
    async runTransaction (callback, failAt) {
      const staging = structuredClone(docs)
      const result = await callback(connection(staging, failAt))
      docs = staging
      return result
    }
  }
}

test('拆分超过旧容量的虚构试点，双端视图和任务版本可还原，第三人无权看到聊天', async () => {
  const { state } = fixture()
  assert.ok(Buffer.byteLength(JSON.stringify(state)) > 300000)
  const db = database(state)
  const restored = await storage.read(db, 'isolated-v2')
  assert.deepEqual(restored, state)
  assert.equal([...db.inspect().keys()].filter(key => key.startsWith('msg_')).length, 6)
  for (const role of ['client', 'provider']) assert.deepEqual(room.snapshot(restored, role), room.snapshot(state, role))
  assert.equal(accounts.snapshot(restored, restored.accounts.other).convs.length, 0)
  await assert.rejects(storage.read(db, 'unexpected'), /未知数据版本/)
})

test('隔离恢复演练：备份独立于写入，连续多页交付不改旧快照，模拟并发只允许一个版本提交', async () => {
  const { state, cid } = fixture()
  const db = database(state)
  const backup = db.inspect()
  await db.runTransaction(async tx => {
    const pending = await Promise.all(Array.from({ length: 10 }, () => storage.open(tx, 'isolated-v2')))
    for (const [index, session] of pending.entries()) {
      room.apply(session.state, 'client', 'milestone', { cid, msgId: 202, step: 'accept', version: 1, note: '模拟验收' + index })
      session.state.revision++
      if (index === 0) await session.commit(session.state)
      else await assert.rejects(session.commit(session.state), /版本不一致/)
    }
  })
  const updated = await storage.read(db, 'isolated-v2')
  assert.equal(updated.revision, state.revision + 1)
  assert.equal(updated.convs[0].messages.at(-1).payload.phase, 'accepted')
  assert.equal(updated.convs[0].messages.length, state.convs[0].messages.length + 1)
  const recovered = await restore(key => structuredClone(backup.get(key)))
  assert.deepEqual(recovered, state)
  assert.deepEqual(await storage.read(database(recovered), 'isolated-v2'), state)
})

test('缺页、错会话、错消息序号和重复标识均拒绝还原', async () => {
  const { state, cid } = fixture()
  const key = `msg_${cid}_1`
  for (const corrupt of [docs => docs.delete(key), docs => { docs.get(key).cid = 'other' },
    docs => { docs.get(key).batch[0].id = 1 }, docs => { delete docs.get('manifest').order.needs }]) {
    const docs = structuredClone(split(state))
    corrupt(docs)
    await assert.rejects(restore(id => docs.get(id)), /分片/)
  }
  state.convs.push(state.convs[0])
  assert.throws(() => split(state), /分片/)
})

test('分片写入异常整体回退；同一版本重复提交失败，正常追加只更新末页、会话头和索引', async () => {
  const { state, cid } = fixture()
  const db = database(state)
  const before = db.inspect()
  const append = session => {
    room.apply(session.state, 'client', 'send', { cid, text: '新增内容' })
    session.state.revision++
    return session.commit(session.state)
  }
  await assert.rejects(db.runTransaction(async tx => append(await storage.open(tx, 'isolated-v2')), 'manifest'), /模拟写入失败/)
  assert.deepEqual(db.inspect(), before)
  db.writes.length = 0
  await db.runTransaction(async tx => {
    const first = await storage.open(tx, 'isolated-v2')
    const stale = await storage.open(tx, 'isolated-v2')
    await append(first)
    await assert.rejects(append(stale), /版本不一致/)
  })
  assert.deepEqual(db.writes.sort(), [`convs_${cid}`, 'manifest', `msg_${cid}_5`].sort())
  const restored = await storage.read(db, 'isolated-v2')
  assert.equal(restored.convs[0].messages.length, 205)
  assert.equal(restored.revision, state.revision + 1)
  assert.deepEqual(await restore(key => before.get(key)), state)
})
