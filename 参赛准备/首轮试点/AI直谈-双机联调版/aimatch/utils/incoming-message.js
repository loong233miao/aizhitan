const { workspaceKey } = require('./workspace.js')

function isUnread (message, role) {
  return message && !message.mine && message.readBy !== role && !message.payload?.recalled
}

function update (page, view) {
  const owner = workspaceKey(view.me)
  const previous = page._messageCursor
  const sameOwner = previous?.owner === owner
  const active = sameOwner ? page.data.messageNotice : null
  const cursor = new Map()
  let newest = null
  let count = 0
  let stillUnread = false

  for (const thread of view.convs) {
    const { id, messages } = thread
    cursor.set(id, messages[messages.length - 1]?.id || 0)
    // First sync (or a different identity) establishes a baseline for old messages.
    if (!sameOwner || !thread.unread) continue
    if (active?.cid === id) {
      stillUnread = isUnread(messages.find(message => message.id === active.messageId), view.me.role)
    }
    const through = previous.cursor.get(id) || 0
    for (let index = messages.length - 1; index >= 0; index--) {
      const message = messages[index]
      if (message.id <= through) break
      if (!isUnread(message, view.me.role)) continue
      count++
      if (!newest || message.ts > newest.message.ts) newest = { thread, message }
    }
  }
  page._messageCursor = { owner, cursor }

  if (newest) {
    const { thread, message } = newest
    page.setData({ messageNotice: {
      cid: thread.id,
      messageId: message.id,
      sender: thread.counterpart.name || '新消息',
      preview: (message.text || '').replace(/s+/g, ' ').trim() || '发来一条消息',
      count
    } })
  } else if (page.data.messageNotice && !stillUnread) {
    page.setData({ messageNotice: null })
  }
}

function clear (page) {
  page._messageCursor = null
  if (page.data.messageNotice) page.setData({ messageNotice: null })
}

module.exports = { update, clear }
