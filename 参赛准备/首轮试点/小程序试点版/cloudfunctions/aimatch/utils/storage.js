const { openPartition } = require('./partition.js')
const room = require('./room.js')

async function open (connection, mode) {
  if (mode === 'isolated-v2') return openPartition(connection)
  if (mode && mode !== 'pilot') throw new Error('未知数据版本')
  const ref = connection.collection('aimatch_rooms').doc('pilot_v1')
  const { data: record } = await ref.get()
  if (!record) throw new Error('pilot document missing')
  return { state: record.room || room.fresh(true), commit: state => ref.set({ data: { room: state } }) }
}

async function read (database, mode) {
  if (mode === 'isolated-v2') return database.runTransaction(async transaction => (await open(transaction, mode)).state)
  return (await open(database, mode)).state
}

module.exports = { open, read }
