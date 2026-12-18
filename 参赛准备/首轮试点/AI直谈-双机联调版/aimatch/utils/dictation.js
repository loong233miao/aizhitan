let active

function notify (title) {
  wx.showToast({ title, icon: 'none', duration: 2600 })
}

function keyboard (page, title) {
  page.setData({ moreOpen: false, emojiOpen: false, focusDraft: true })
  notify(title)
}

function show (session, patch) {
  if (active !== session || session.cancelled || session.page.disposed || session.page.cid !== session.cid) return false
  session.page.setData(patch)
  return true
}

function finish (session, text, error) {
  if (active !== session) return
  clearTimeout(session.timeout)
  const visible = show(session, { recording: false, voiceStatus: '', voicePreview: '' })
  active = null
  if (!visible) return
  const { page } = session
  if (error) return keyboard(page, error)
  const result = typeof text === 'string' ? text.trim() : ''
  if (!result) return notify('没听清，请再说一次')
  const draft = page.data.draft
  if (draft.length + result.length > 500) return notify('加上这段话超过 500 字，请分段输入')
  let cursor = page.cursor === undefined ? draft.length : page.cursor
  if (/[\uDC00-\uDFFF]/.test(draft.charAt(cursor))) cursor++
  page.setDraft(draft.slice(0, cursor) + result + draft.slice(cursor), cursor + result.length)
  page.setData({ focusDraft: true })
}

function stop (session) {
  if (session.stopping) return
  session.stopping = true
  show(session, { voiceStatus: '正在转成文字…' })
  clearTimeout(session.timeout)
  session.timeout = setTimeout(() => finish(session, '', '识别超时，请用键盘麦克风'), 10000)
  try {
    session.manager.stop()
  } catch {
    finish(session, '', '听写中断，请用键盘麦克风')
  }
}

function cancel (page) {
  if (!active || active.page !== page || active.cancelled) return
  const session = active
  session.cancelled = true
  if (!page.disposed) page.setData({ recording: false, voiceStatus: '', voicePreview: '', focusDraft: false })
  stop(session)
}

function toggle (page) {
  if (page.disposed || page.sending) return
  if (active) {
    if (active.page === page && !active.cancelled) return stop(active)
    return notify('上次听写正在结束，请稍后再试')
  }
  if (page.data.draft.length >= 500) return notify('消息已达长度上限')
  let manager
  try {
    manager = requirePlugin('WechatSI').getRecordRecognitionManager()
  } catch {
    return keyboard(page, '请点键盘上的麦克风说话')
  }
  const session = { page, cid: page.cid, manager }
  active = session
  if (wx.hideKeyboard) wx.hideKeyboard()
  page.setData({ recording: true, voiceStatus: '正在开启听写…', voicePreview: '', focusDraft: false, moreOpen: false, emojiOpen: false })
  manager.onStart = () => {
    if (!session.stopping) show(session, { voiceStatus: '请说话 · 点一下完成' })
  }
  manager.onRecognize = response => {
    if (!session.stopping && response.result) show(session, { voicePreview: response.result })
  }
  manager.onStop = response => finish(session, response && response.result)
  manager.onError = error => finish(session, '', error && error.retcode === -30001
    ? '请检查微信麦克风权限或用键盘输入' : '听写不可用，请用键盘麦克风')
  session.timeout = setTimeout(() => stop(session), 65000)
  try {
    manager.start({ duration: 60000, lang: 'zh_CN' })
  } catch {
    finish(session, '', '听写不可用，请用键盘麦克风')
  }
}

module.exports = { toggle, cancel }
