const { env } = require('../config/cloud.js')
const room = require('./room.js')
const seed = require('./seed.js')
const addDemoPreviews = require('./demo-previews.js')
const online = !!env
const key = 'aimatch_demo_v3'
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
      const old = wx.getStorageSync('aimatch_db_v2')
      state = room.fresh(false, old && old.version === 2 ? old : undefined)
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
          item.city = item.city || example.city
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
          if (item.provisions && example.provisions.includes('onsite') && !item.provisions.includes('onsite')) {
            item.provisions.push('onsite')
            changed = true
          }
        }
      }
    }
    if (changed) wx.setStorageSync(key, state)
    view = room.snapshot(state, state.me.role, nearbyOrigin)
  }
  started = true
}

function local (action, data) {
  const next = action === 'reset' ? room.fresh(false) : JSON.parse(JSON.stringify(state))
  if (action === 'reset') addDemoPreviews(next)
  let result = { ok: true }
  if (action === 'switchRole') {
    if (!['provider', 'client'].includes(data.role)) throw new Error('请选择身份')
    next.me.role = data.role
  } else if (action !== 'reset') {
    result = room.apply(next, next.me.role, action, data)
  }
  next.revision = state.revision + 1
  const nextView = room.snapshot(next, next.me.role, nearbyOrigin)
  wx.setStorageSync(key, next)
  state = next
  view = nextView
  return result
}

async function remote (action, data) {
  const response = await wx.cloud.callFunction({ name: 'aimatch', data: { action, data, revision: view ? view.revision : 0, origin: nearbyOrigin } })
  const result = response.result
  if (!result || result.error) {
    if (result && result.openid) {
      wx.showModal({ title: '配置体验账号', content: '请将本账号 OpenID 填入云函数环境变量\n' + result.openid,
        confirmText: '复制', success: r => { if (r.confirm) wx.setClipboardData({ data: result.openid }) } })
    }
    throw new Error((result && result.error) || '请检查云函数部署')
  }
  if (result.view) view = result.view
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
    else view = room.snapshot(state, state.me.role, nearbyOrigin)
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
    wx.showToast({ icon: 'none', title: e.message || '操作未完成，请重试' })
    return null
  }
}

module.exports = { online, init, read: () => view, execute, sync }
