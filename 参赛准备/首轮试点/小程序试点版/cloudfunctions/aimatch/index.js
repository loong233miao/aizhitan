const cloud = require('wx-server-sdk')
const storage = require('./utils/storage.js')
const accounts = require('./utils/accounts.js')
const crypto = require('crypto')
const media = require('./utils/attachment.js')
const pdf = require('./utils/pdf.js')
const proof = require('./utils/proof.js')
const trust = require('./utils/trust.js')
const asr = require('./utils/asr.js')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const avatarId = /^av_[a-f0-9]{24}$/
const photo = (database, id) => database.collection('aimatch_rooms').doc(id)

exports.main = async event => {
  const { OPENID } = cloud.getWXContext()
  const { CLIENT_OPENID, PROVIDER_OPENID } = process.env
  if (!OPENID) return { error: '请用微信小程序打开' }
  if (CLIENT_OPENID && CLIENT_OPENID === PROVIDER_OPENID) return { error: '请配置两个不同的微信账号' }
  const legacyRole = OPENID === CLIENT_OPENID ? 'client' : OPENID === PROVIDER_OPENID ? 'provider' : ''
  const key = accounts.accountKey(OPENID)
  const reviewers = (process.env.AIMATCH_REVIEWERS || '').split(',').map(item => item.trim()).filter(Boolean)
  const reviewEnabled = reviewers.length > 0 || process.env.AIMATCH_DESK_REVIEW === '1'
  const authorize = account => account && { ...account, reviewer: reviewers.includes(OPENID), reviewEnabled }
  const { action, revision } = event
  const data = event.data || {}
  if (action === 'transcribeVoice') {
    return asr.handle(db, process.env, key, legacyRole, data)
  }
  const mode = process.env.AIMATCH_STORAGE
  const snapshot = (state, account, level = storage.capacity(state, mode)) => {
    const view = accounts.snapshot(state, account, event.origin)
    view.me.capacity = level
    return view
  }
  let avatar = ''
  let mime = ''
  try {
    if (['sync', 'getAvatar', 'revealContact', 'getAttachment', 'reviewProof'].includes(action)) {
      const state = await storage.read(db, mode)
      const account = authorize(accounts.resolve(state, key, legacyRole))
      if (!account) return { registrationRequired: true }
      if (action === 'reviewProof') {
        if (!account.reviewer || (state.restrictedUsers || []).includes(account.id)) return { error: '无审核权限' }
        try {
          const row = proof.pending(state, data.id, account.id)
          const material = (await photo(db, row.proofRef).get()).data
          return { value: proof.inspect(row, material, account.id) }
        } catch { return { error: '材料不可用，请刷新后重试或退回补交' } }
      }
      if (action === 'getAttachment') {
        try {
          const ref = media.access(accounts.snapshot(state, account), data)
          const { data: file } = await photo(db, ref).get()
          if (!file || file.cid !== data.cid || file.msgId !== data.msgId) throw new Error('附件不存在')
          if (file.parts) return { value: await pdf.read(db, ref, file, data.index) }
          return { value: { content: file.content } }
        } catch (error) {
          return { error: '附件不可访问' }
        }
      }
      if (action === 'revealContact') {
        try {
          return { value: accounts.apply(state, account, action, data) }
        } catch (error) {
          return { error: error.message }
        }
      }
      if (action === 'getAvatar') {
        const view = accounts.snapshot(state, account)
        const owner = [...view.companies, ...view.providers].find(profile => profile.avatar === data.id)
        if (!owner || !avatarId.test(data.id)) return { error: '头像不可用' }
        const { data: picture } = await photo(db, data.id).get()
        if (!picture || picture.owner !== owner.id) return { error: '头像不可用' }
        return { image: picture.image, mime: picture.mime }
      }
      if (revision === state.revision && !event.origin && (!event.viewer || event.viewer === account.id) &&
        !!event.reviewer === account.reviewer && !!event.reviewEnabled === account.reviewEnabled) return { unchanged: true }
      return { view: snapshot(state, account) }
    }
    if (action === 'setAvatar' && data.remove !== true) {
      if (typeof data.image !== 'string' || data.image.length > 349528) return { error: '头像过大，请换一张图片' }
      const image = Buffer.from(data.image, 'base64')
      const jpeg = image.subarray(0, 3).toString('hex') === 'ffd8ff' && image.subarray(-2).toString('hex') === 'ffd9'
      const png = image.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
      if (image.length < 64 || image.length > 256 * 1024 || image.toString('base64') !== data.image || (!jpeg && !png)) return { error: '请选择有效的 JPG 或 PNG 头像' }
      avatar = 'av_' + crypto.randomBytes(12).toString('hex')
      mime = jpeg ? 'image/jpeg' : 'image/png'
    }
    const result = await db.runTransaction(async transaction => {
      const { state, commit } = await storage.open(transaction, mode)
      let account = authorize(accounts.resolve(state, key, legacyRole))
      let value
      let attachment
      let previousAvatar = ''
      if (['startPdf', 'uploadPdfPart', 'cancelPdf', 'cleanExpiredPdf'].includes(action)) {
        if (!account) return { registrationRequired: true }
        try {
          return { value: await pdf.transfer(transaction, state, account, action, data) }
        } catch (error) {
          if (error.code || error.errCode) throw error
          return { error: error.message }
        }
      }
      let material
      const pendingRefs = (state.verifications || []).map(item => item.proofRef).filter(ref => trust.proofPattern.test(ref || ''))
      try {
        if (action === 'register') {
          if (account) return { view: accounts.snapshot(state, account), value: { existing: true } }
          account = authorize(accounts.register(state, key, data))
          value = { registered: true }
        } else {
          if (!account) return { registrationRequired: true }
          if (['setAvatar', 'clearPrivate', 'closeAccount'].includes(action)) {
            const profiles = account.role === 'client' ? state.companies : state.providers
            previousAvatar = profiles.find(profile => profile.id === account.id).avatar || ''
          }
          if (action === 'sendAttachment') attachment = media.attachment(data, 'att_' + crypto.randomBytes(12).toString('hex'))
          if (action === 'finishPdf') attachment = await pdf.transfer(transaction, state, account, action, data)
          let input = action === 'setAvatar' ? { avatar } : attachment || data
          if (action === 'applyVerification') {
            if (!account.reviewEnabled) throw new Error('测试环境尚未配置审核员')
            material = proof.prepare(data)
            input = { ...data, proofRef: 'vrp_' + crypto.randomBytes(12).toString('hex') }
          }
          if (action === 'reviewVerification') {
            if (!account.reviewer) throw new Error('无审核权限')
            input = { ...data, proofVerified: false }
            if (data.status === 'approved') {
              const row = proof.pending(state, data.id, account.id)
              const file = (await photo(transaction, row.proofRef).get()).data
              input.proofVerified = data.receipt === proof.inspect(row, file, account.id).receipt
            }
          }
          if (['acceptPolicy', 'requestExit', 'closeAccount'].includes(action)) {
            value = accounts.manage(state, key, account, action, input)
            if (!value.closed) account = authorize(accounts.resolve(state, key, legacyRole))
          } else value = accounts.apply(state, account, action === 'finishPdf' ? 'sendAttachment' : action, input)
        }
      } catch (err) {
        return { error: err.message }
      }
      state.deskVersion = 2
      state.revision++
      const level = storage.capacity(state, mode)
      if (level === 'full') return { error: '体验数据已满，请管理员归档' }
      if (attachment) {
        const thread = state.convs.find(item => item.id === attachment.cid)
        const storage = attachment.segmented ? { parts: Math.ceil(attachment.bytes / media.partBytes), bytes: attachment.bytes } : { content: data.content }
        await photo(transaction, attachment.ref).set({ data: { cid: thread.id, msgId: thread.messages.length, ...storage } })
      }
      if (avatar) await photo(transaction, avatar).set({ data: { owner: account.id, mime, image: data.image } })
      if (avatarId.test(previousAvatar)) await photo(transaction, previousAvatar).remove()
      if (material) {
        const row = state.verifications.find(item => item.owner === account.id && item.type === material.type)
        await photo(transaction, row.proofRef).set({ data: { ...material, application: row.id, owner: account.id } })
      }
      for (const refId of pendingRefs) {
        if (!state.verifications.some(item => item.proofRef === refId)) await photo(transaction, refId).remove()
      }
      await commit(state)
      if (value?.closed) return { value, registrationRequired: true }
      return { value, view: snapshot(state, account, level) }
    })
    return result
  } catch (err) {
    console.error('aimatch', 'transaction failed')
    if (action === 'setAvatar') return { error: '头像保存失败，请重新进入后确认' }
    return { error: '请检查云数据库配置后重试' }
  }
}
