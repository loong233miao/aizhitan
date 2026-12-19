const { env } = require('../config/cloud.js')

function preferenceKey (me) {
  const id = me.role === 'client' ? me.company_id : me.provider_id
  return `aimatch_ranking:${env || 'local'}:${me.role}:${id}`
}

function personalized (me) {
  try { return wx.getStorageSync(preferenceKey(me)) !== 'off' } catch { return false }
}

function setPersonalized (me, enabled) {
  wx.setStorageSync(preferenceKey(me), enabled ? 'on' : 'off')
}

module.exports = { personalized, setPersonalized, preferenceKey }
