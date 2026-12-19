const documentId = 'beta_v1'
const schema = 'aizhitan-beta-v1'

function capacity (state) {
  const size = Buffer.byteLength(JSON.stringify(state))
  if (size > 300000) return 'full'
  if (size >= 285000) return 'critical'
  return size >= 240000 ? 'warning' : 'normal'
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

module.exports = { open, read, capacity, material }
