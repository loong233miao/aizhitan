const fileInput = document.getElementById('file')
const use = document.getElementById('use')
const message = document.getElementById('message')
const partBytes = 384 * 1024

function base64 (blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result.split(',')[1])
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

fileInput.onchange = async () => {
  use.disabled = true
  const file = fileInput.files[0]
  if (!file) return (message.textContent = '尚未选择文件')
  if (file.size > 10485760 || file.size < 16) return (message.textContent = '文件为空或超过 10 MB，请重新选择。')
  if (!/^.+\.pdf$/i.test(file.name) || file.name.length > 80 || /[\\/:*?"<>|\x00-\x1f\u202a-\u202e]/.test(file.name)) return (message.textContent = '请选择文件名不超过 80 字的 PDF。')
  try {
    const header = await base64(file.slice(0, 5))
    if (file !== fileInput.files[0]) return
    if (header !== 'JVBERi0=') return (message.textContent = '文件内容不是 PDF，请重新选择。')
    message.textContent = file.name + ' · ' + Math.ceil(file.size / 1024) + ' KB'
    use.disabled = false
  } catch { message.textContent = '无法读取该文件，请重新选择。' }
}

use.onclick = async () => {
  const file = fileInput.files[0]
  const bridge = window.wx && window.wx.miniProgram
  if (!file || use.disabled) return
  if (!bridge || !bridge.postMessage) return (message.textContent = '请从 AI直谈小程序的聊天页面进入。')
  use.disabled = fileInput.disabled = true
  try {
    const parts = Math.ceil(file.size / partBytes)
    for (let index = 0; index < parts; index++) {
      message.textContent = '正在读取 · ' + (index + 1) + ' / ' + parts
      const content = await base64(file.slice(index * partBytes, (index + 1) * partBytes))
      bridge.postMessage({ data: { kind: 'pdf-part', index, content } })
    }
    bridge.postMessage({ data: { kind: 'pdf-ready', name: file.name, bytes: file.size } })
    message.textContent = '请返回聊天确认发送。'
    bridge.navigateBack({ delta: 1 })
  } catch { message.textContent = '文件未发送，请返回聊天重新选择。' }
}
