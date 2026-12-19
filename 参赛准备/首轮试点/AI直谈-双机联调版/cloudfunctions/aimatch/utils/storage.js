const { openPartition } = require('./partition.js')
const room = require('./room.js')
const pilotLimit = 300000

function capacity (state, mode) {
  if (mode === 'isolated-v2') return 'separate'
  const size = Buffer.byteLength(JSON.stringify(state))
  if (size > pilotLimit) return 'full'
  if (size >= pilotLimit * 0.95) return 'critical'
  return size >= pilotLimit * 0.8 ? 'warning' : 'normal'
}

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

module.exports = { open, read, capacity }
