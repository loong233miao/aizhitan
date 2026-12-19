const crypto = require('crypto')
const media = require('./attachment.js')
const accounts = require('./accounts.js')
const uploadLifetime = 30 * 60 * 1000

function doc (database, ref) {
  return database.collection('aimatch_rooms').doc(ref)
}

function partId (ref, index) {
  return ref + '_' + index
}

function checkSender (state, account, cid) {
  if ((state.restrictedUsers || []).includes(account.id)) throw new Error('账号已限制操作')
  if (!accounts.snapshot(state, account).convs.some(item => item.id === cid && !item.blocked)) throw new Error('会话不可访问')
}

async function pending (transaction, account, data) {
  if (!/^att_[a-f0-9]{24}$/.test(data.ref || '')) throw new Error('请重新选择 PDF')
  const { data: file } = await doc(transaction, data.ref).get()
  if (!file || file.owner !== account.id || file.cid !== data.cid || file.msgId) throw new Error('文件不可用或已发送')
  return file
}

async function transfer (transaction, state, account, action, data) {
  const cleanup = action === 'cleanExpiredPdf'
  if (!cleanup && action !== 'cancelPdf') checkSender(state, account, data.cid)
  if (action === 'startPdf') {
    const info = media.pdfInfo(data.name, data.bytes)
    const ref = 'att_' + crypto.randomBytes(12).toString('hex')
    await doc(transaction, ref).set({ data: { ...info, owner: account.id, cid: data.cid, next: 0, created: Date.now() } })
    return { ref }
  }
  if (cleanup) {
    if (!/^att_[a-f0-9]{24}$/.test(data.ref || '') || typeof data.cid !== 'string') throw new Error('文件标识不可用')
    const { data: current } = await doc(transaction, data.ref).get()
    if (!current || current.msgId || current.owner !== account.id || current.cid !== data.cid) return { finished: true }
    if (!Number.isSafeInteger(current.created) || Date.now() - current.created <= uploadLifetime) return { finished: false }
  }
  const file = await pending(transaction, account, data)
  if (cleanup || action === 'cancelPdf') {
    if (!Number.isInteger(file.next) || file.next < 0 || file.next > media.pdfInfo(file.name, file.bytes).parts ||
      state.convs.some(thread => thread.messages.some(message => message.kind === 'attachment' && message.payload?.ref === data.ref))) {
      throw new Error('文件状态异常，请管理员核对')
    }
    for (let index = 0; index < file.next; index++) await doc(transaction, partId(data.ref, index)).remove()
    await doc(transaction, data.ref).remove()
    return cleanup ? { finished: true } : { cancelled: true }
  }
  if (Date.now() - file.created > uploadLifetime) throw new Error('传输超时，请重选文件')
  if (action === 'finishPdf') {
    if (file.next !== file.parts) throw new Error('文件尚未传输完成')
    return { cid: file.cid, name: file.name, bytes: file.bytes, type: 'file', ref: data.ref, segmented: true }
  }
  if (data.index !== file.next || file.next >= file.parts) throw new Error('分段顺序不正确')
  media.validatePart(data.content, data.index, file.bytes)
  if (Buffer.from(data.content, 'base64').toString('base64') !== data.content) throw new Error('PDF 数据损坏')
  await doc(transaction, partId(data.ref, file.next)).set({ data: { content: data.content } })
  file.next++
  delete file._id
  await doc(transaction, data.ref).set({ data: file })
  return { next: file.next }
}

async function read (database, ref, file, index) {
  if (!Number.isInteger(index) || index < 0 || index >= file.parts) throw new Error('请选择有效分段')
  const { data: part } = await doc(database, partId(ref, index)).get()
  media.validatePart(part.content, index, file.bytes)
  return { content: part.content }
}

module.exports = { transfer, read }
