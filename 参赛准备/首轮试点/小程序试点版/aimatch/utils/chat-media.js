const store = require('./store.js')
const { attachment, pdfInfo, formatSize, validatePart, partBytes, inlineLimit } = require('./attachment.js')
const { pickerUrl } = require('../config/pdf.js')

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
    if (!finished) {
      if (store.online) await store.execute('cancelPdf', { cid, ref })
      else fs.unlink({ filePath, fail () {} })
    }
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
  const data = { type: file.type, name: file.name, duration: file.duration || 0 }
  if (file.type === 'image') data.content = await photo(file.path)
  else {
    if (file.size > inlineLimit) throw new Error('语音过大，请缩短录音')
    const fs = wx.getFileSystemManager()
    const result = await invoke(fs.readFile.bind(fs), { filePath: file.path, encoding: 'base64' })
    data.content = result.data
  }
  const info = attachment(data, '')
  const title = file.type === 'voice' ? '语音 ' + file.duration + ' 秒' : file.type === 'image' ? '所选图片' : file.name
  await send(page, 'sendAttachment', data, title + ' · ' + formatSize(info.bytes))
}

let recordingPage
let recorder

function record (page) {
  if (!recorder) {
    recorder = wx.getRecorderManager()
    recorder.onError(error => {
      const current = recordingPage
      recordingPage = null
      if (!current || current.disposed) return
      current.setData({ recording: false })
      if (!current.discardRecording) alertFailure(error, '请检查微信的麦克风权限后重试。')
    })
    recorder.onStop(async result => {
      const current = recordingPage
      recordingPage = null
      if (!current || current.disposed) return
      current.setData({ recording: false })
      if (current.discardRecording) return
      try {
        if (!result.duration || result.duration < 800) throw new Error('录音太短，请说满 1 秒')
        await sendFile(current, { type: 'voice', name: '语音.mp3', path: result.tempFilePath, size: result.fileSize,
          duration: Math.min(60, Math.round(result.duration / 1000)) })
      } catch (error) { alertFailure(error, '语音读取失败，请重试') }
    })
  }
  if (recordingPage === page) return recorder.stop()
  if (recordingPage) throw new Error('请先结束当前录音')
  page.discardRecording = false
  recordingPage = page
  if (wx.hideKeyboard) wx.hideKeyboard()
  page.setData({ recording: true, moreOpen: false, emojiOpen: false })
  try {
    recorder.start({ format: 'mp3', duration: 60000, sampleRate: 16000, numberOfChannels: 1, encodeBitRate: 48000 })
  } catch (error) {
    recordingPage = null
    page.setData({ recording: false })
    throw error
  }
}

function cleanup (page, unload) {
  if (unload) {
    page.disposed = true
    page.pendingPdf = null
  }
  if (recordingPage === page && !page.discardRecording) {
    page.discardRecording = true
    recorder.stop()
  }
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
  cancelVoice () {
    if (recordingPage === this) cleanup(this, false)
  },

  toggleMore () {
    if (this.data.recording || this.data.canSend || this.data.mediaBusy) return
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
    if (this.picking || this.openingMedia || this.data.mediaBusy || (this.data.recording && type !== 'voice')) return
    this.picking = true
    try {
      if (type === 'voice') {
        if (this.player) cleanup(this, false)
        record(this)
      } else if (type === 'place') {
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

module.exports = { methods, cleanup }
