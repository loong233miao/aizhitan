const store = require('./store.js')
const { inlineLimit } = require('./attachment.js')
let recorder
let active

function notify (title) {
  wx.showToast({ title, icon: 'none', duration: 2400 })
}

function visible (session) {
  const { page } = session
  return !page.disposed && page.cid === session.cid && page._generation === session.generation
}

function hide (session) {
  clearInterval(session.clock)
  if (!session.page.disposed) session.page.setData({ recording: false, voiceCancel: false, voiceStatus: '' })
}

function reset (session) {
  clearTimeout(session.timeout)
  hide(session)
  if (active === session) active = null
}

async function deliver (session) {
  const { page, file, cid } = session
  reset(session)
  if (!session.released || session.cancelled || !visible(session)) return
  if (!file || !file.tempFilePath || !(file.duration >= 700)) return notify('说话时间太短，未发送')
  if (file.fileSize > inlineLimit) return notify('语音过大，请分段发送')
  page.setData({ mediaBusy: true, transfer: '正在发送语音…' })
  try {
    const content = await new Promise((resolve, reject) => wx.getFileSystemManager().readFile({
      filePath: file.tempFilePath, encoding: 'base64', success: result => resolve(result.data), fail: reject
    }))
    if (!visible(session)) return
    const duration = Math.min(60, Math.round(file.duration / 1000))
    const result = await store.execute('sendAttachment', { cid, type: 'voice', name: '语音.mp3', duration, content })
    if (result && visible(session)) page.refresh()
  } catch {
    if (visible(session)) notify('语音发送失败，请重试')
  } finally {
    if (!page.disposed) page.setData({ mediaBusy: false, transfer: '' })
  }
}

function stop (session) {
  hide(session)
  if (session.file) return deliver(session)
  if (!session.started || session.stopping) return
  session.stopping = true
  clearTimeout(session.timeout)
  session.timeout = setTimeout(() => {
    if (active !== session) return
    reset(session)
    if (!session.cancelled && visible(session)) notify('录音超时，未发送')
  }, 5000)
  try {
    recorder.stop()
  } catch {
    reset(session)
    if (!session.cancelled) notify('录音中断，未发送')
  }
}

function cancel (page) {
  if (!active || active.page !== page) return
  active.cancelled = true
  return stop(active)
}

function setup () {
  const manager = wx.getRecorderManager()
  if (manager === recorder) return
  manager.onStart(() => {
    const session = active
    if (!session || session.started) return
    session.started = true
    clearTimeout(session.timeout)
    if (session.cancelled || !visible(session)) return cancel(session.page)
    let seconds = 0
    session.page.setData({ voiceStatus: '正在说话 · 0 秒' })
    session.clock = setInterval(() => {
      seconds++
      session.page.setData({ voiceStatus: seconds >= 50 ? '还可说 ' + Math.max(0, 55 - seconds) + ' 秒' : '正在说话 · ' + seconds + ' 秒' })
    }, 1000)
    session.timeout = setTimeout(() => cancel(session.page), 60000)
  })
  manager.onStop(file => {
    const session = active
    if (!session) return
    clearInterval(session.clock)
    clearTimeout(session.timeout)
    if (session.cancelled || !visible(session)) return reset(session)
    session.file = file
    if (session.released) return deliver(session)
    if (!file || file.duration < 54000) {
      reset(session)
      return notify('录音中断，未发送')
    }
    session.page.setData({ voiceStatus: '已达 55 秒上限' })
  })
  manager.onError(() => {
    const session = active
    if (!session) return
    reset(session)
    if (visible(session) && !session.cancelled) notify('请检查微信麦克风权限')
  })
  if (manager.onInterruptionBegin) manager.onInterruptionBegin(() => {
    if (active) cancel(active.page)
  })
  recorder = manager
}

function start (page, event) {
  if (active || page.disposed || page.sending || page.data.mediaBusy || page.openingMedia || page.picking || !page.data.voiceMode) return
  const touch = event.touches[0]
  if (!touch || event.touches.length !== 1) return
  const session = { page, cid: page.cid, generation: page._generation, finger: touch.identifier, startY: touch.clientY }
  active = session
  page.setData({ recording: true, voiceCancel: false, voiceStatus: '正在开启麦克风…', moreOpen: false, emojiOpen: false })
  session.timeout = setTimeout(() => {
    if (active === session) {
      reset(session)
      if (!session.cancelled) notify('麦克风未启动，请重新按住')
    }
  }, 15000)
  try {
    setup()
    recorder.start({ duration: 55000, sampleRate: 16000, numberOfChannels: 1, encodeBitRate: 48000, format: 'mp3' })
  } catch {
    reset(session)
    notify('无法开启麦克风，请检查权限')
  }
}

function move (page, event) {
  if (!active || active.page !== page || active.cancelled || active.released) return
  const touch = event.touches.find(item => item.identifier === active.finger)
  if (!touch) return
  const voiceCancel = active.startY - touch.clientY >= 50
  if (voiceCancel !== page.data.voiceCancel) page.setData({ voiceCancel })
}

function end (page, event) {
  const session = active
  if (!session || session.page !== page || session.released || session.cancelled) return
  const touch = event.changedTouches.find(item => item.identifier === session.finger)
  if (!touch) return
  if (!session.started || page.data.voiceCancel || session.startY - touch.clientY >= 50) return cancel(page)
  session.released = true
  return stop(session)
}

async function transcribe (page, id) {
  const message = page.data.msgs.find(item => item.id === id && item.media && item.media.type === 'voice')
  if (!message || page.disposed || page.data.recording || page.data.transcribing) return
  const ref = message.media.ref
  const saved = page.data.transcripts[ref]
  const display = value => page.setData({ transcripts: { ...page.data.transcripts, [ref]: value } })
  if (saved) return display({ text: saved.text, hidden: !saved.hidden })
  if (!store.online) return notify('转文字需使用联调版并启用云端识别')
  const session = { page, cid: page.cid, generation: page._generation }
  page.setData({ transcribing: id })
  try {
    if (!page.asrConsent) {
      const allowed = await new Promise(resolve => wx.showModal({ title: '将语音转成文字？',
        content: '所选语音将交给腾讯云识别。请确认有权处理这条语音。文字仅在本页显示，不会发给对方。',
        confirmText: '转文字', confirmColor: '#008780', success: result => resolve(result.confirm), fail: () => resolve(false) }))
      if (!allowed || !visible(session)) return
      page.asrConsent = true
    }
    const response = await wx.cloud.callFunction({ name: 'aimatch', data: { action: 'transcribeVoice', data: { cid: session.cid, msgId: id } } })
    if (!visible(session)) return
    const result = response.result || {}
    if (result.error) return notify(result.error === '操作无效' ? '请先更新语音识别云函数' : result.error)
    if (!result.text) return notify('没听清这条语音，请直接播放')
    display({ text: result.text, hidden: false })
  } catch {
    if (visible(session)) notify('识别暂不可用，请稍后再试')
  } finally {
    if (!page.disposed) page.setData({ transcribing: 0 })
  }
}

module.exports = { start, move, end, cancel, transcribe }
