const { clockTime } = require('./format.js')

const stages = {
  pending: { label: '待确认', owner: 'provider', action: '确认邀请' },
  working: { label: '待交付', owner: 'provider', action: '提交成果' },
  submitted: { label: '待验收', owner: 'client', action: '去验收', event: '提交成果' },
  revision: { label: '待修改', owner: 'provider', action: '提交修改版', event: '要求修改' },
  accepted: { label: '已验收', owner: 'client', action: '去评价', event: '验收通过' },
  rated: { label: '已评价', event: '完成评价' },
  stopped: { label: '已终止', event: '终止试做' },
  declined: { label: '已婉拒' },
  legacy: { label: '历史邀约' }
}
const priority = { mine: 0, waiting: 1, done: 2 }

function stamp (time) {
  if (!time) return ''
  const date = new Date(time)
  return `${date.getMonth() + 1}月${date.getDate()}日 ${clockTime(time)}`
}

function collectProjects (threads, isClient) {
  const role = isClient ? 'client' : 'provider'
  const rows = []
  for (const thread of threads) {
    const cards = new Map()
    for (const message of thread.messages) {
      const payload = message.payload || {}
      if (message.kind === 'trial') {
        const phase = payload.status === 'confirmed' ? payload.phase : payload.status
        const state = Object.prototype.hasOwnProperty.call(stages, phase) ? phase : 'legacy'
        const stage = stages[state]
        const mine = stage.owner === role
        const group = mine ? 'mine' : stage.owner && state !== 'accepted' ? 'waiting' : 'done'
        const row = { key: `${thread.id}:${message.id}`, cid: thread.id, id: message.id, title: thread.needTitle,
          peer: thread.counterpart.name, withdrawn: thread.withdrawn, state, group,
          label: mine && state === 'accepted' ? '待评价' : stage.label, action: mine ? stage.action : '查看试做卡',
          samples: payload.samples || '', date: payload.date || '待定', criteria: payload.criteria || '',
          lastNote: payload.lastNote || '', round: payload.round || 0, stars: payload.stars || 0,
          started: stamp(message.ts), updated: message.ts || 0, history: [] }
        cards.set(message.id, row)
        rows.push(row)
        continue
      }
      const row = cards.get(payload.trialId)
      const event = stages[payload.phase]?.event
      if (!row || message.kind !== 'text' || !event) continue
      const text = message.text || ''
      const separator = text.indexOf('：')
      row.history.push({ id: message.id, state: payload.phase, label: event, round: payload.round || 0,
        fileCount: payload.delivery?.ids?.length || 0, hasPreview: !!payload.delivery?.url,
        note: separator < 0 ? text : text.slice(separator + 1), time: stamp(message.ts) })
      row.updated = message.ts || row.updated
    }
  }
  return rows.sort((first, second) => priority[first.group] - priority[second.group] || second.updated - first.updated)
}

module.exports = { collectProjects }
