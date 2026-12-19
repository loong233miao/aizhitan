const accounts = require('./accounts.js')
const media = require('./attachment.js')
const storage = require('./storage.js')

function available (env) {
  return env.AIMATCH_ASR === '1' && !!(env.TENCENTCLOUD_SECRETID && env.TENCENTCLOUD_SECRETKEY && env.TENCENTCLOUD_SESSIONTOKEN)
}

async function recognize (env, content, length) {
  const { Client } = require('tencentcloud-sdk-nodejs-asr').asr.v20190614
  const client = new Client({
    credential: { secretId: env.TENCENTCLOUD_SECRETID, secretKey: env.TENCENTCLOUD_SECRETKEY, token: env.TENCENTCLOUD_SESSIONTOKEN },
    region: 'ap-guangzhou',
    profile: { httpProfile: { reqTimeout: 12 } }
  })
  const response = await client.SentenceRecognition({
    EngSerViceType: '16k_zh', SourceType: 1, VoiceFormat: 'mp3', Data: content, DataLen: length
  })
  if (typeof response.Result !== 'string') throw new Error('识别结果异常')
  return response.Result.trim()
}

async function handle (db, env, key, legacyRole, data) {
  if (!available(env)) return { error: '暂未启用转文字，仍可播放语音' }
  const denied = { error: '语音不可访问' }
  if (typeof data.cid !== 'string' || !Number.isInteger(data.msgId)) return denied
  try {
    const audio = await db.runTransaction(async connection => {
      const collection = connection.collection('aimatch_rooms')
      const { state, commit } = await storage.open(connection, env.AIMATCH_STORAGE)
      const account = state && accounts.resolve(state, key, legacyRole)
      if (!account || (state.restrictedUsers || []).includes(account.id)) return denied
      const view = accounts.snapshot(state, account)
      const thread = view.convs.find(item => item.id === data.cid)
      const message = thread && thread.messages.find(item => item.id === data.msgId)
      if (!message || message.kind !== 'attachment' || message.payload.type !== 'voice') return denied
      const fileRef = media.access(view, data)
      const { data: file } = await collection.doc(fileRef).get()
      if (!file || file.cid !== data.cid || file.msgId !== data.msgId || file.parts) return denied
      const { bytes } = media.attachment({ ...message.payload, content: file.content }, fileRef)
      if (message.payload.bytes !== bytes) return denied
      const now = Date.now()
      const day = Math.floor((now + 8 * 3600000) / 86400000)
      const usage = state.asrUsage && state.asrUsage.day === day ? state.asrUsage : { day, total: 0, users: {} }
      const user = usage.users[account.id] || { count: 0, last: 0 }
      if (usage.total >= 50 || user.count >= 10) return { error: '今天的转文字次数已用完' }
      if (now - user.last < 3000) return { error: '请稍后再试' }
      usage.total++
      usage.users[account.id] = { count: user.count + 1, last: now }
      state.asrUsage = usage
      if (env.AIMATCH_STORAGE === 'isolated-v2') state.revision++
      await commit(state)
      return { content: file.content, bytes }
    })
    if (audio.error) return audio
    const text = await module.exports.recognize(env, audio.content, audio.bytes)
    return { text }
  } catch {
    return { error: '转文字暂不可用，请直接播放语音' }
  }
}

module.exports = { handle, recognize }
