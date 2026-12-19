const { env } = require('../config/cloud.js')

function workspaceKey (me) {
  const owner = me.role === 'client' ? me.company_id : me.provider_id
  if (!owner) throw new Error('账号不可用')
  return `aimatch_workspace:${env || 'local'}:${me.role}:${owner}`
}

function readWorkspace (me) {
  try {
    const data = wx.getStorageSync(workspaceKey(me))
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  } catch { return {} }
}

function saveEntry (me, id, patch) {
  try {
    const key = workspaceKey(me)
    const data = wx.getStorageSync(key) || {}
    const entry = { ...data[id], ...patch }
    for (const field of Object.keys(entry)) if (!entry[field]) delete entry[field]
    if (Object.keys(entry).length) data[id] = entry
    else delete data[id]
    wx.setStorageSync(key, data)
    return true
  } catch {
    wx.showToast({ title: '本机保存失败，请检查存储', icon: 'none' })
    return false
  }
}

module.exports = { workspaceKey, readWorkspace, saveEntry }
