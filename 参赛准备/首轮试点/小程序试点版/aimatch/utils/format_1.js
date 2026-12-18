// 时间与文本格式化

const MIN = 60 * 1000

function pad (n) {
  return n < 10 ? '0' + n : '' + n
}

// 会话列表里的相对时间：刚刚 / 10:23 / 昨天 / 周一 / 12-01
function relativeTime (ts) {
  if (!ts) return ''
  const now = Date.now()
  const d = new Date(ts)
  const diff = now - ts

  if (diff < 60 * 1000) return '刚刚'
  if (diff < 60 * 60 * 1000) return Math.floor(diff / MIN) + ' 分钟前'

  const today = new Date()
  const isSameDay = d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate()
  if (isSameDay) return pad(d.getHours()) + ':' + pad(d.getMinutes())

  const yst = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  if (d.getFullYear() === yst.getFullYear() &&
      d.getMonth() === yst.getMonth() &&
      d.getDate() === yst.getDate()) return '昨天'

  if (diff < 7 * 24 * 60 * 60 * 1000) {
    return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()]
  }
  return (d.getMonth() + 1) + '-' + pad(d.getDate())
}

// 聊天气泡上的时刻
function clockTime (ts) {
  const d = new Date(ts)
  return pad(d.getHours()) + ':' + pad(d.getMinutes())
}

module.exports = { relativeTime, clockTime }
