const { env } = require('../config/cloud.js')
const room = require('./room.js')
const media = require('./attachment.js')
const seed = require('./seed.js')
const addDemoPreviews = require('./demo-previews.js')
const displayView = require('./identities.js')
const { workspaceKey } = require('./workspace.js')
const online = !!env
const key = 'aimatch_pilot_v1'
let state
let view
let started = false
let pending = Promise.resolve()
let nearbyOrigin = null

function init () {
  if (started) return
  if (online) {
    if (!wx.cloud) throw new Error('请使用支持云开发的微信版本')
    wx.cloud.init({ env })
  } else {
    state = wx.getStorageSync(key)
    if (!state) {
      state = room.fresh(false)
      wx.setStorageSync(key, state)
    }
    const defaults = seed.build()
    let changed = addDemoPreviews(state)
    for (const keyName of ['companies', 'providers']) {
      for (const item of state[keyName]) {
        const example = defaults[keyName].find(entry => entry.id === item.id)
        if (!example) continue
        if (!item.location) {
          item.location = example.location
          if (!item.resumeSaved) item.city = item.city || example.city
          changed = true
        }
        if (item.locationVisible === undefined && item.location && item.location.source === 'demo') {
          item.locationVisible = true
          changed = true
        }
        if (keyName === 'companies' && item.onsiteMeeting === undefined) {
          item.onsiteMeeting = !!example.onsiteMeeting
          changed = true
        }
        if (keyName === 'providers') {
          if (!item.travelKm) {
            item.travelKm = example.travelKm || 0
            changed = true
          }
          if (!item.resumeSaved && item.provisions && example.provisions.includes('onsite') && !item.provisions.includes('onsite')) {
            item.provisions.push('onsite')
            changed = true
          }
        }
      }
    }
    if (changed) wx.setStorageSync(key, state)
    view = displayView(room.snapshot(state, state.me.role, nearbyOrigin))
  }
  started = true
}

function local (action, data) {
  if (['applyVerification', 'reviewVerification', 'reviewProof'].includes(action)) throw new Error('本机演示不接收真实凭证，请使用联调版')
  if (action === 'getAttachment') {
    const ref = media.access(view, data)
    const thread = view.convs.find(item => item.id === data.cid)
    if (thread.messages.find(item => item.id === data.msgId).payload.segmented) return { localPath: wx.env.USER_DATA_PATH + '/' + ref + '.pdf' }
    const content = wx.getStorageSync(ref)
    if (!content) throw new Error('本机附件已失效')
    return { content }
  }
  if (action === 'revealContact') return room.apply(state, state.me.role, action, data)
  const next = action === 'reset' ? room.fresh(false) : JSON.parse(JSON.stringify(state))
  if (action === 'reset') addDemoPreviews(next)
  let result = { ok: true }
  if (action === 'switchRole') {
    if (!['provider', 'client'].includes(data.role)) throw new Error('请选择身份')
    next.me.role = data.role
  } else if (action !== 'reset') {
    const file = action === 'sendAttachment' ? media.attachment(data, 'att_' + Date.now().toString(16).padStart(16, '0') + state.revision.toString(16).padStart(8, '0')) : null
    if (action === 'saveLocalPdf') {
      const { ref, cid, bytes, name } = data
      result = room.apply(next, next.me.role, 'sendAttachment', { type: 'file', segmented: true, ref, cid, bytes, name })
    } else result = room.apply(next, next.me.role, action, file || data)
    if (file) wx.setStorageSync(file.ref, data.content)
  }
  next.revision = state.revision + 1
  const nextView = displayView(room.snapshot(next, next.me.role, nearbyOrigin))
  wx.setStorageSync(key, next)
  if (action === 'reset') {
    for (const role of ['client', 'provider']) {
      const localKey = workspaceKey({ ...state.me, role })
      if (wx.getStorageSync(localKey)) wx.removeStorageSync(localKey)
    }
    for (const thread of state.convs) {
      for (const message of thread.messages) {
        if (message.kind !== 'attachment' || !/^att_[a-f0-9]{24}$/.test(message.payload.ref)) continue
        if (message.payload.segmented) wx.getFileSystemManager().unlink({ filePath: wx.env.USER_DATA_PATH + '/' + message.payload.ref + '.pdf', fail () {} })
        else wx.removeStorageSync(message.payload.ref)
      }
    }
  }
  state = next
  view = nextView
  return result
}

async function remote (action, data) {
  const response = await wx.cloud.callFunction({ name: 'aimatch', data: { action, data, revision: view ? view.revision : 0,
    reviewer: !!(view && view.me && view.me.reviewer), reviewEnabled: !!(view && view.me && view.me.reviewEnabled),
    viewer: view && view.me ? view.me.id : '', origin: nearbyOrigin } })
  const result = response.result
  if (['replyText', 'recallText', 'blockPeer', 'reschedule', 'reviewTrial', 'proposeAgreement'].includes(action) && result?.error === '操作无效') throw new Error('操作未完成，请先更新 aimatch 云函数')
  if (action === 'deliverResult' && result?.error === '操作无效') throw new Error('交付未提交，请先更新 aimatch 云函数')
  if (!result || result.error) {
    throw new Error((result && result.error) || '请检查云函数部署')
  }
  if (result.registrationRequired) {
    view = { registrationRequired: true, revision: 0 }
    nearbyOrigin = null
    if (action === 'closeAccount' && result.value?.closed) return result.value
    if (action !== 'sync') throw new Error('请先完成注册')
    return
  }
  if (action === 'clearPrivate') nearbyOrigin = null
  if (result.view) view = displayView(result.view)
  if (!view) throw new Error('请重新进入小程序')
  return result.value || { ok: true }
}

function enqueue (fn) {
  const task = pending.then(fn)
  pending = task.catch(() => {})
  return task
}

function sync (origin) {
  return enqueue(async () => {
    init()
    if (origin) nearbyOrigin = origin
    if (online) await remote('sync', {})
    else view = displayView(room.snapshot(state, state.me.role, nearbyOrigin))
    return view
  })
}

async function execute (action, data = {}) {
  try {
    return await enqueue(() => {
      init()
      if (!online) return local(action, data)
      if (!view) throw new Error('请先连接云环境')
      return remote(action, data)
    })
  } catch (e) {
    if (action === 'setAvatar') {
      wx.showModal({ title: '头像未保存', content: e.message || '请检查网络后重试', showCancel: false })
      return null
    }
    wx.showToast({ icon: 'none', title: e.message || '操作未完成，请重试' })
    return null
  }
}

module.exports = { online, init, read: () => view, execute, sync }
