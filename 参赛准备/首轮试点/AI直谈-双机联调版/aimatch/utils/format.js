const MIN = 60 * 1000

function pad (n) {
  return n < 10 ? '0' + n : '' + n
}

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

  // 按本地日历判断「昨天」，跨过午夜时两条消息可能只差一小时。
  const yst = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  if (d.getFullYear() === yst.getFullYear() &&
      d.getMonth() === yst.getMonth() &&
      d.getDate() === yst.getDate()) return '昨天'

  if (diff < 7 * 24 * 60 * 60 * 1000) {
    return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()]
  }
  return (d.getMonth() + 1) + '-' + pad(d.getDate())
}

function clockTime (ts) {
  const d = new Date(ts)
  return pad(d.getHours()) + ':' + pad(d.getMinutes())
}

module.exports = { relativeTime, clockTime }
