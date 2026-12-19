const store = require('./store.js')
const voice = require('./chat-voice.js')
const { attachment, pdfInfo, formatSize, validatePart, partBytes, inlineLimit } = require('./attachment.js')
const { pickerUrl } = require('../config/pdf.js')
const { workspaceKey } = require('./workspace.js')

function pendingKey () {
  return workspaceKey(store.getMe()) + ':pendingPdf'
}

function rememberUpload (key, ref, cid) {
  try {
    const pending = wx.getStorageSync(key) || {}
    if (cid) pending[ref] = { cid, time: Date.now() }
    else delete pending[ref]
    if (Object.keys(pending).length) wx.setStorageSync(key, pending)
    else wx.removeStorageSync(key)
  } catch { return false }
  return true
}

async function retryCleanup () {
  if (!store.online || !store.getMe()?.role) return
  const key = pendingKey()
  let pending
  try { pending = wx.getStorageSync(key) || {} } catch { return }
  for (const [ref, item] of Object.entries(pending).filter(([id, entry]) => /^att_[a-f0-9]{24}$/.test(id) &&
    typeof entry?.cid === 'string' && Date.now() - entry.time > 31 * 60 * 1000).slice(0, 3)) {
    if (!store.getMe()?.role || pendingKey() !== key) return
    const result = await store.execute('cleanExpiredPdf', { cid: item.cid, ref })
    if (result?.finished) rememberUpload(key, ref)
  }
}

function invoke (api, options) {
  return new Promise((resolve, reject) => api({ ...options, success: resolve, fail: reject }))
}

function alertFailure (error, message) {
  if (/cancel/i.test(error.errMsg || '')) return
  wx.showModal({ title: '操作未完成', content: error.errMsg ? message : error.message || message, showCancel: false })
}

async function photo (path) {
  const canvas = wx.createOffscreenCanvas({ type: '2d', width: 1, height: 1 })
  const image = canvas.createImage()
  await new Promise((resolve, reject) => {
    image.onload = resolve
    image.onerror = reject
    image.src = path
  })
  for (const max of [1440, 960, 640]) {
    const ratio = Math.min(1, max / Math.max(image.width, image.height))
    canvas.width = Math.max(1, Math.round(image.width * ratio))
    canvas.height = Math.max(1, Math.round(image.height * ratio))
    const context = canvas.getContext('2d')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const content = canvas.toDataURL('image/jpeg', 0.8).split(',')[1]
    if (content.length <= 699052) return content
  }
  throw new Error('图片太大，请裁剪后再传')
}

async function send (page, action, data, description) {
  if (page.disposed || page.data.mediaBusy) return
  const cid = page.cid
  const confirmed = await invoke(wx.showModal, { title: '发给' + page.data.conv.counterpart.name + '？',
    content: description + '\n请确认已获授权，勿发送隐私或机密资料。', confirmText: '发送', confirmColor: '#008780' })
  if (!confirmed.confirm || page.disposed || page.data.mediaBusy || page.cid !== cid) return
  page.setData({ mediaBusy: true, moreOpen: false, emojiOpen: false, transfer: '正在发送…' })
  try {
    const result = action === 'sendPdf' ? await uploadPdf(page, data, cid) : await store.execute(action, { ...data, cid })
    if (result && !page.disposed) page.refresh()
  } finally {
    if (!page.disposed) page.setData({ mediaBusy: false, transfer: '' })
  }
}

async function uploadPdf (page, file, cid) {
  const { name, bytes, parts } = pdfInfo(file.name, file.size)
  const fs = wx.getFileSystemManager()
  const upload = store.online ? await store.execute('startPdf', { cid, name, bytes }) :
    { ref: 'att_' + Date.now().toString(16).padStart(16, '0') + Math.floor(Math.random() * 4294967296).toString(16).padStart(8, '0') }
  if (!upload || !upload.ref) return
  const ref = upload.ref
  const key = store.online && pendingKey()
  if (key) rememberUpload(key, ref, cid)
  const filePath = wx.env.USER_DATA_PATH + '/' + ref + '.pdf'
  let finished
  try {
    for (let index = 0; index < parts; index++) {
      if (page.disposed || page.cid !== cid) return
      page.setData({ transfer: '正在发送 PDF · ' + (index + 1) + '/' + parts })
      const position = index * partBytes
      const content = file.chunks ? file.chunks[index] : (await invoke(fs.readFile.bind(fs), {
        filePath: file.path, encoding: 'base64', position, length: Math.min(partBytes, bytes - position)
      })).data
      validatePart(content, index, bytes)
      if (store.online) {
        const saved = await store.execute('uploadPdfPart', { cid, ref, index, content })
        if (!saved || saved.next !== index + 1) return
      } else {
        await invoke((index ? fs.appendFile : fs.writeFile).bind(fs), { filePath, data: content, encoding: 'base64' })
      }
    }
    if (page.disposed || page.cid !== cid) return
    finished = await store.execute(store.online ? 'finishPdf' : 'saveLocalPdf', { cid, ref, name, bytes })
    return finished
  } finally {
    if (key) {
      if (finished || (await store.execute('cancelPdf', { cid, ref }))?.cancelled) rememberUpload(key, ref)
    } else if (!finished) fs.unlink({ filePath, fail () {} })
  }
}

async function downloadAttachment (page, id, media, generation) {
  const ext = { image: 'jpg', file: 'pdf', voice: 'mp3' }[media.type]
  const filePath = wx.env.USER_DATA_PATH + '/aizt_' + Date.now() + '_' + id + '.' + ext
  const fs = wx.getFileSystemManager()
  const parts = media.segmented ? pdfInfo(media.name, media.bytes).parts : 1
  let saved = false
  try {
    for (let index = 0; index < parts; index++) {
      if (media.segmented) page.setData({ transfer: '正在打开 PDF · ' + (index + 1) + '/' + parts })
      const result = await store.execute('getAttachment', { cid: page.cid, msgId: id, index })
      if (!result || page.disposed || generation !== page._generation) return
      if (!store.online && result.localPath) return result.localPath
      if (media.segmented) validatePart(result.content, index, media.bytes)
      await invoke((index ? fs.appendFile : fs.writeFile).bind(fs), { filePath, data: result.content, encoding: 'base64' })
      if (page.disposed || generation !== page._generation) return
    }
    saved = true
    page.tempFiles.set(media.ref, filePath)
    return filePath
  } finally {
    if (!saved) fs.unlink({ filePath, fail () {} })
    if (!page.disposed && media.segmented) page.setData({ transfer: '' })
  }
}

async function sendFile (page, file) {
  if (file.type === 'file') {
    pdfInfo(file.name, file.size)
    if (file.size > inlineLimit || file.chunks) return send(page, 'sendPdf', file, file.name + ' · ' + formatSize(file.size))
  }
  const data = { type: file.type, name: file.name }
  if (file.type === 'image') data.content = await photo(file.path)
  else {
    const fs = wx.getFileSystemManager()
    const result = await invoke(fs.readFile.bind(fs), { filePath: file.path, encoding: 'base64' })
    data.content = result.data
  }
  const info = attachment(data, '')
  const title = file.type === 'image' ? '所选图片' : file.name
  await send(page, 'sendAttachment', data, title + ' · ' + formatSize(info.bytes))
}

function cleanup (page, unload) {
  if (unload) {
    page.disposed = true
    page.pendingPdf = null
  }
  voice.cancel(page)
  if (page.player) {
    page.player.destroy()
    page.player = null
    if (!unload) page.setData({ playing: 0 })
  }
  if (unload && page.tempFiles) {
    for (const filePath of page.tempFiles.values()) wx.getFileSystemManager().unlink({ filePath, fail () {} })
  }
}

const methods = {
  toggleVoice () {
    if (this.data.recording || this.data.mediaBusy) return
    const voiceMode = !this.data.voiceMode
    if (voiceMode && wx.hideKeyboard) wx.hideKeyboard()
    this.setData({ voiceMode, focusDraft: !voiceMode, moreOpen: false, emojiOpen: false })
  },

  startVoice (event) {
    if (this.player) cleanup(this, false)
    voice.start(this, event)
  },

  moveVoice (event) { voice.move(this, event) },
  endVoice (event) { return voice.end(this, event) },
  cancelVoice () { voice.cancel(this) },
  transcribeVoice (event) { return voice.transcribe(this, Number(event.currentTarget.dataset.id)) },

  toggleMore () {
    if (this.data.recording || (this.data.canSend && !this.data.voiceMode) || this.data.mediaBusy) return
    if (wx.hideKeyboard) wx.hideKeyboard()
    this.setData({ moreOpen: !this.data.moreOpen, emojiOpen: false })
  },

  async confirmLocalPdf () {
    const file = this.pendingPdf
    this.pendingPdf = null
    if (!file || this.disposed || this.cid !== file.cid || this.data.recording || this.data.mediaBusy) return
    try {
      await sendFile(this, { ...file, type: 'file' })
    } catch (error) { alertFailure(error, '请重新选择 PDF 文件') }
  },

  async onMedia (event) {
    const type = event.currentTarget.dataset.type
    if (this.picking || this.openingMedia || this.data.mediaBusy || this.data.recording) return
    this.picking = true
    try {
      if (type === 'place') {
        const { name, address, latitude, longitude } = await invoke(wx.chooseLocation, {})
        await send(this, 'sendPlace', { name: name || '地图选点', address, latitude, longitude }, '发送所选地点及精确坐标：' + (name || address || '地图选点'))
      } else if (type === 'image') {
        const result = await invoke(wx.chooseMedia, { count: 1, mediaType: ['image'], sizeType: ['compressed'] })
        await sendFile(this, { name: '图片.jpg', type, path: result.tempFiles[0].tempFilePath })
      } else if (type === 'file') {
        if (wx.showActionSheet) {
          const choice = await invoke(wx.showActionSheet, { itemList: ['从微信聊天选择', pickerUrl ? '从本机文件选择' : '手机本地 PDF 怎么发？'] })
          if (choice.tapIndex === 1) {
            if (pickerUrl) {
              this.setData({ moreOpen: false })
              return wx.navigateTo({ url: '/pages/pdf-picker/index' })
            }
            const next = await invoke(wx.showModal, { title: '从手机文件发送',
              content: '当前小程序没有开通本机文件选择页。请在手机「文件」里将 PDF 分享到微信文件传输助手，再从微信聊天选择。',
              confirmText: '选微信文件', cancelText: '知道了' })
            if (!next.confirm) return
          }
        }
        const result = await invoke(wx.chooseMessageFile, { count: 1, type: 'file', extension: ['pdf', 'PDF'] })
        await sendFile(this, { ...result.tempFiles[0], type })
      }
    } catch (error) {
      alertFailure(error, type === 'place' ? '地点选择不可用，请检查定位权限与小程序接口权限。' : '选择失败，请检查文件和微信权限。')
    } finally { this.picking = false }
  },

  async openMedia (event) {
    const id = Number(event.currentTarget.dataset.id)
    const message = this.data.msgs.find(item => item.id === id)
    if (!message || !message.media || this.openingMedia || this.data.recording || this.data.mediaBusy) return
    const media = message.media
    this.openingMedia = true
    const generation = this._generation
    try {
      if (message.kind === 'place') {
        await invoke(wx.openLocation, { name: media.name, address: media.address, latitude: media.latitude, longitude: media.longitude, scale: 16 })
        return
      }
      const playing = this.data.playing === id
      if (this.player) cleanup(this, false)
      if (playing) return
      if (!this.tempFiles) this.tempFiles = new Map()
      let filePath = this.tempFiles.get(media.ref)
      if (!filePath) {
        filePath = await downloadAttachment(this, id, media, generation)
        if (!filePath) return
      }
      if (media.type === 'image') await invoke(wx.previewImage, { urls: [filePath] })
      else if (media.type === 'file') await invoke(wx.openDocument, { filePath, fileType: 'pdf', showMenu: false })
      else {
        const player = wx.createInnerAudioContext()
        this.player = player
        player.onEnded(() => { if (this.player === player) cleanup(this, false) })
        player.onError(() => {
          if (this.player === player) cleanup(this, false)
          wx.showToast({ title: '播放失败，请重试', icon: 'none' })
        })
        this.setData({ playing: id })
        player.src = filePath
        player.play()
      }
    } catch (error) { alertFailure(error, '打开失败，请检查网络及文件格式。') }
    finally { this.openingMedia = false }
  }
}

module.exports = { methods, cleanup, retryCleanup }
