const documentId = 'beta_v1'
const schema = 'aizhitan-beta-v1'

function capacity (state) {
  const size = Buffer.byteLength(JSON.stringify(state))
  if (size > 300000) return 'full'
  if (size >= 285000) return 'critical'
  return size >= 240000 ? 'warning' : 'normal'
}

function receipt (account, action, input, now = Date.now()) {
  const { requestId } = input
  if (typeof requestId !== 'string' || !/^[a-z0-9]{6,12}-[a-z0-9]{10}$/.test(requestId)) throw new Error('请求标识无效，请重试')
  const recent = (account.receipts || []).filter(item => item.at >= now - 300000)
  // 写入成功后手机可能没收到响应。重试同一笔时复用原 ID，避免重复发消息或需求。
  const prior = recent.find(item => item.key === requestId)
  const fingerprint = require('crypto').createHash('sha256').update(JSON.stringify([action, input])).digest('hex')
  if (prior && prior.fingerprint !== fingerprint) throw new Error('提交内容已变化，请刷新后重试')
  return { previous: prior?.id, save (id) {
    account.receipts = [{ key: requestId, fingerprint, id, at: now }, ...recent.slice(0, 7)]
  } }
}

function empty () {
  return { revision: 1, deskVersion: 2, me: {}, accounts: {}, companies: [], providers: [], needs: [], cases: [], convs: [],
    verifications: [], reports: [], shortlists: {}, privateContacts: {}, restrictedUsers: [], opsLog: [] }
}

function material (connection, id) {
  if (!/^(?:av|vrp|att)_[a-f0-9]{24}(?:_\d{1,2})?$/.test(id)) throw new Error('材料编号无效')
  return connection.collection('aimatch_rooms').doc('beta_' + id)
}

async function open (connection) {
  const reference = connection.collection('aimatch_rooms').doc(documentId)
  const { data } = await reference.get()
  if (data && (data.schema !== schema || !data.room?.accounts || !Number.isSafeInteger(data.room.revision) ||
    !['companies', 'providers', 'needs', 'cases', 'convs'].every(field => Array.isArray(data.room[field])))) {
    throw new Error('内测数据版本不匹配')
  }
  const state = data ? data.room : empty()
  const revision = state.revision
  return { state, commit: next => {
    if (next.revision !== revision + 1) throw new Error('请刷新后重试')
    return reference.set({ data: { schema, room: next } })
  } }
}

async function read (database) {
  return (await open(database)).state
}

module.exports = { open, read, capacity, material, receipt }
