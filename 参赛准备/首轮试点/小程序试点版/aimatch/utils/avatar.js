const store = require('./store.js')

const maxBytes = 256 * 1024

function selectedAvatar (event) {
  const detail = event.detail || {}
  if (detail.avatarUrl) return detail.avatarUrl
  if (!/cancel/i.test(detail.errMsg || '')) {
    wx.showModal({ title: '选取头像失败', content: '微信未返回图片，请重新选择或换一张图片。', showCancel: false })
  }
  return ''
}

function readImage (filePath) {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().readFile({ filePath, encoding: 'base64',
      success: result => resolve(result.data), fail: reject })
  })
}

async function resizeImage (filePath) {
  const canvas = wx.createOffscreenCanvas({ type: '2d', width: 320, height: 320 })
  const source = canvas.createImage()
  await new Promise((resolve, reject) => {
    source.onload = resolve
    source.onerror = reject
    source.src = filePath
  })
  const side = Math.min(source.width, source.height)
  const context = canvas.getContext('2d')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, 320, 320)
  context.drawImage(source, (source.width - side) / 2, (source.height - side) / 2, side, side, 0, 0, 320, 320)
  return canvas.toDataURL('image/jpeg', 0.82).split(',')[1]
}

function imageError (image) {
  if (!image) return '图片读取失败，请重新选择'
  const bytes = image.length * 3 / 4 - (image.endsWith('==') ? 2 : image.endsWith('=') ? 1 : 0)
  if (bytes > maxBytes) return '图片过大，请裁剪后再试'
  if (!image.startsWith('/9j/') && !image.startsWith('iVBORw0KGgo')) return '请选择 JPG 或 PNG 图片'
  return ''
}

async function prepareImage (filePath) {
  let compressedPath
  try {
    const compressed = await new Promise((resolve, reject) => wx.compressImage({
      src: filePath, quality: 78, compressedWidth: 320, compressedHeight: 320, success: resolve, fail: reject
    }))
    compressedPath = compressed.tempFilePath
  } catch (error) {
    compressedPath = ''
  }
  let message = '图片读取失败，请重新选择'
  for (const path of new Set([compressedPath, filePath])) {
    if (!path) continue
    let image
    try {
      image = await readImage(path)
    } catch (error) {
      continue
    }
    message = imageError(image)
    if (!message) return image
  }
  if (wx.createOffscreenCanvas) {
    try {
      const image = await resizeImage(filePath)
      if (!imageError(image)) return image
    } catch (error) {
      console.warn('头像转码未完成')
    }
  }
  wx.showModal({ title: '头像处理失败', content: message, showCancel: false })
  return null
}

async function saveAvatar (filePath) {
  if (!filePath) return null
  const image = await prepareImage(filePath)
  return image ? store.execute('setAvatar', { image }) : null
}

module.exports = { saveAvatar, selectedAvatar }
