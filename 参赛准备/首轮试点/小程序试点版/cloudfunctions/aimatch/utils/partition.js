const pageSize = 40
const maxBytes = 250000
const sections = ['companies', 'providers', 'needs', 'cases', 'convs', 'verifications', 'reports', 'opsLog']

function check (condition) {
  if (!condition) throw new Error('分片数据不完整或版本不一致')
}

function pageKey (id, index) {
  check(typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id))
  return `msg_${id}_${index}`
}

function split (state) {
  const root = { ...state }
  const documents = new Map()
  const order = {}
  const put = (key, data) => {
    check(!documents.has(key) && Buffer.byteLength(JSON.stringify(data)) <= maxBytes)
    documents.set(key, data)
  }
  for (const section of sections) {
    if (state[section] === undefined) continue
    delete root[section]
    check(Array.isArray(state[section]))
    order[section] = state[section].map((record, position) => {
      const key = `${section}_${record.id || position}`
      check(/^[a-zA-Z0-9_-]{1,100}$/.test(key))
      if (section !== 'convs') put(key, { record })
      else {
        const { messages, ...header } = record
        check(Array.isArray(messages))
        put(key, { record: header, count: messages.length })
        for (let offset = 0; offset < messages.length; offset += pageSize) {
          const batch = messages.slice(offset, offset + pageSize)
          check(batch.every((item, index) => item.id === offset + index + 1))
          put(pageKey(header.id, offset / pageSize), { cid: header.id, offset, batch })
        }
      }
      return key
    })
  }
  put('manifest', { schema: 2, order, root })
  return documents
}

async function restore (read) {
  const manifest = await read('manifest')
  check(manifest?.schema === 2 && Number.isSafeInteger(manifest.root?.revision) &&
    ['companies', 'providers', 'needs', 'cases', 'convs'].every(section => Array.isArray(manifest.order?.[section])))
  const state = { ...manifest.root }
  for (const [section, keys] of Object.entries(manifest.order)) {
    check(sections.includes(section) && Array.isArray(keys) && new Set(keys).size === keys.length)
    state[section] = []
    for (const key of keys) {
      check(key.startsWith(section + '_') && /^[a-zA-Z0-9_-]{1,100}$/.test(key))
      const entry = await read(key)
      check(entry?.record && key === `${section}_${entry.record.id || state[section].length}`)
      const record = { ...entry.record }
      if (section === 'convs') {
        check(Number.isSafeInteger(entry.count) && entry.count >= 0)
        record.messages = []
        for (let offset = 0; offset < entry.count; offset += pageSize) {
          const page = await read(pageKey(record.id, offset / pageSize))
          check(page?.cid === record.id && page.offset === offset && Array.isArray(page.batch))
          check(page.batch.length === Math.min(pageSize, entry.count - offset))
          check(page.batch.every((item, index) => item.id === offset + index + 1))
          record.messages.push(...page.batch)
        }
      }
      state[section].push(record)
    }
  }
  return state
}

async function openPartition (transaction) {
  const collection = transaction.collection('aimatch_v2')
  const original = new Map()
  const state = await restore(async key => {
    const { data } = await collection.doc(key).get()
    check(data)
    const { _id, ...body } = data
    original.set(key, JSON.stringify(body))
    return body
  })
  const revision = state.revision
  async function commit (next) {
    check(next.revision === revision + 1)
    const docs = split(next)
    const current = await collection.doc('manifest').get()
    check(current.data?.schema === 2 && current.data.root?.revision === revision)
    for (const [key, data] of docs) {
      if (original.get(key) !== JSON.stringify(data)) await collection.doc(key).set({ data })
    }
    for (const key of original.keys()) if (!docs.has(key)) await collection.doc(key).remove()
  }
  return { state, commit }
}

module.exports = { split, restore, openPartition }
