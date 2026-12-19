const pdfLimit = 10 * 1024 * 1024
const partBytes = 384 * 1024
const inlineLimit = 512 * 1024

function formatSize (bytes) {
  return bytes < 1048576 ? Math.ceil(bytes / 1024) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB'
}

function validName (name) {
  if (typeof name !== 'string' || !name.trim() || name.length > 80 || /[\\/:*?"<>|\x00-\x1f\u202a-\u202e]/.test(name)) throw new Error('请使用简短文件名')
}

function pdfInfo (name, bytes) {
  validName(name)
  if (!/^.+\.pdf$/i.test(name)) throw new Error('请选取 PDF 文件')
  if (!Number.isInteger(bytes) || bytes < 16 || bytes > pdfLimit) throw new Error('PDF 不能为空或超过 10 MB')
  return { name, bytes, parts: Math.ceil(bytes / partBytes) }
}

function validatePart (content, index, bytes) {
  const size = Math.min(partBytes, bytes - index * partBytes)
  if (!Number.isInteger(index) || index < 0 || size <= 0 || typeof content !== 'string' || content.length !== Math.ceil(size / 3) * 4 ||
    !/^[a-zA-Z0-9+/]+={0,2}$/.test(content) || content.length / 4 * 3 - (content.endsWith('==') ? 2 : content.endsWith('=') ? 1 : 0) !== size) throw new Error('PDF 分段不完整，请重新选择')
  if (index === 0 && !content.startsWith('JVBERi0')) throw new Error('文件不是有效的 PDF')
}

function attachment (data, ref) {
  const { name, type, content, cid, duration } = data
  if (typeof content !== 'string' || content.length > Math.ceil(inlineLimit / 3) * 4 || content.length % 4 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(content)) throw new Error('附件无法读取或超过单次传输限制')
  const bytes = content.length / 4 * 3 - (content.endsWith('==') ? 2 : content.endsWith('=') ? 1 : 0)
  if (bytes < 16 || bytes > inlineLimit) throw new Error('附件为空或超过单次传输限制')
  validName(name)
  const ext = name.split('.').pop().toLowerCase()
  const valid = (type === 'image' && ((ext === 'jpg' && content.startsWith('/9j/')) || (ext === 'png' && content.startsWith('iVBORw0KGgo')))) ||
    (type === 'voice' && ext === 'mp3' && /^(SUQz|\/[+/][A-Za-z0-9+/])/.test(content)) ||
    (type === 'file' && ext === 'pdf' && content.startsWith('JVBERi0'))
  if (!valid) throw new Error('仅支持 JPG、PNG、PDF 和录制的语音')
  return { cid, name, type, ref, bytes, duration }
}

function access (view, data) {
  const thread = view.convs.find(item => item.id === data.cid)
  const message = thread && thread.messages.find(item => item.kind === 'attachment' && item.id === data.msgId)
  if (!message || !/^att_[a-f0-9]{24}$/.test(message.payload.ref)) throw new Error('附件不可访问')
  return message.payload.ref
}

function previewUrl (value = '') {
  if (typeof value !== 'string') throw new Error('请填写 HTTPS 预览链接')
  const url = value.trim()
  if (!url) return ''
  const match = /^https:\/\/([^/?#]+)(?:[/?#].*)?$/i.exec(url)
  const host = match && match[1]
  if (!host || url.length > 500 || /[\s\x00-\x1f\x7f\\<>"\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(url) ||
    host.length > 253 || !/\.[a-z]{2,63}$/i.test(host) || host.split('.').some(part => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part))) {
    throw new Error('请使用 HTTPS 域名链接，最多 500 字')
  }
  return url
}

function delivery (thread, card, input) {
  const { files = [] } = input
  if (!Array.isArray(files) || files.length > 5) throw new Error('每版最多选择 5 份附件')
  const url = previewUrl(input.url)
  if (!files.length && !url) throw new Error('请选择本次交付材料')
  const ids = files.map(file => {
    const message = file && thread.messages.find(item => item.id === file.id)
    if (!message || !Number.isSafeInteger(file.id) || file.id <= card.id || message.kind !== 'attachment' || message.mine !== false ||
      !['image', 'file'].includes(message.payload.type) || !/^att_[a-f0-9]{24}$/.test(message.payload.ref) || message.payload.ref !== file.ref) {
      throw new Error('请选择本次邀请后本人在该会话发送的图片或 PDF')
    }
    return file.id
  })
  if (new Set(ids).size !== ids.length) throw new Error('不能重复选择同一份材料')
  return { ids, url }
}

module.exports = { attachment, access, pdfInfo, validatePart, formatSize, pdfLimit, partBytes, inlineLimit, delivery, previewUrl }
