const cloud = require('wx-server-sdk')
const room = require('./utils/room.js')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

exports.main = async event => {
  const { OPENID } = cloud.getWXContext()
  const { CLIENT_OPENID, PROVIDER_OPENID } = process.env
  if (!OPENID) return { error: '请用微信小程序打开' }
  if (CLIENT_OPENID && CLIENT_OPENID === PROVIDER_OPENID) return { error: '请配置两个不同的微信账号' }
  const role = OPENID === CLIENT_OPENID ? 'client' : OPENID === PROVIDER_OPENID ? 'provider' : ''
  if (!role) return { error: '该账号未获联调权限', openid: OPENID }
  const { action, data, revision } = event
  const doc = database => database.collection('aimatch_rooms').doc('pilot_v1')
  try {
    if (action === 'sync') {
      const { data: record } = await doc(db).get()
      if (!record) throw new Error('pilot document missing')
      const state = record.room || room.fresh(true)
      return revision === state.revision && !event.origin
        ? { unchanged: true }
        : { view: room.snapshot(state, role, event.origin) }
    }
    return await db.runTransaction(async transaction => {
      const ref = doc(transaction)
      const { data: record } = await ref.get()
      if (!record) throw new Error('pilot document missing')
      const state = record.room || room.fresh(true)
      let value
      try {
        value = room.apply(state, role, action, data || {})
      } catch (err) {
        return { error: err.message }
      }
      state.revision++
      if (Buffer.byteLength(JSON.stringify(state)) > 300000) return { error: '联调数据已满，请管理员归档' }
      await ref.set({ data: { room: state } })
      return { value, view: room.snapshot(state, role, event.origin) }
    })
  } catch (err) {
    console.error('aimatch', err.message)
    return { error: '请检查云数据库配置后重试' }
  }
}
