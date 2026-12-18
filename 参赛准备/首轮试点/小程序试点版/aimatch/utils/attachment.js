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

module.exports = { attachment, access, pdfInfo, validatePart, formatSize, pdfLimit, partBytes, inlineLimit }
