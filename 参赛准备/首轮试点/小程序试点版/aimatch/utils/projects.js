const { clockTime } = require('./format.js')
const { canReview, reviewLine } = require('./trust.js')
const { stageText } = require('./cooperation.js')

const stages = {
  pending: { label: '待确认', owner: 'provider', action: '确认邀请' },
  working: { label: '待交付', owner: 'provider', action: '提交成果' },
  submitted: { label: '待验收', owner: 'client', action: '去验收', event: '提交成果' },
  revision: { label: '待修改', owner: 'provider', action: '提交修改版', event: '要求修改' },
  accepted: { label: '已验收', event: '验收通过' },
  rated: { label: '已评价', event: '企业评价' },
  stopped: { label: '已终止', event: '终止试做' },
  declined: { label: '已婉拒', event: '婉拒合作约定' },
  withdrawn: { label: '已撤回', event: '撤回合作约定' },
  legacy: { label: '历史邀约' }
}
const priority = { mine: 0, waiting: 1, done: 2 }

function stamp (time) {
  if (!time) return ''
  const date = new Date(time)
  return `${date.getMonth() + 1}月${date.getDate()}日 ${clockTime(time)}`
}

function dayString (date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

function deadline (value, state, today) {
  if (!['working', 'revision'].includes(state) || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(value + 'T00:00:00Z')
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null
  const days = (date.getTime() - Date.parse(today + 'T00:00:00Z')) / 86400000
  const label = days < 0 ? `已逾期 ${-days} 天` : days === 0 ? '今天交付' : days === 1 ? '明天交付' : `距交付 ${days} 天`
  return { days, label, urgent: days <= 1 }
}

function collectProjects (threads, isClient, today = dayString()) {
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
        const requested = payload.extension && payload.extension.role !== role && !thread.blocked
        const pendingReview = !thread.blocked && canReview(payload, role)
        const mine = !thread.blocked && (stage.owner === role || requested || pendingReview)
        const group = mine ? 'mine' : stage.owner ? 'waiting' : 'done'
        const row = { key: `${thread.id}:${message.id}`, cid: thread.id, id: message.id, title: thread.needTitle,
          peer: thread.counterpart.name, withdrawn: thread.withdrawn, state, group, due: deadline(payload.date, state, today),
          label: thread.blocked ? '已暂停沟通' : requested ? '待确认延期' : pendingReview ? '待评价' : stage.label,
          action: requested ? '处理延期' : pendingReview ? '去评价' : mine ? stage.action : '查看试做卡',
          pendingReview, providerStars: payload.providerStars || 0,
          stage: stageText(payload), canDispute: payload.status === 'confirmed' && state !== 'legacy' && Number.isInteger(payload.version),
          samples: payload.samples || '', date: payload.date || '待定', criteria: payload.criteria || '',
          lastNote: payload.lastNote || '', round: payload.round || 0, stars: payload.stars || 0,
          started: stamp(message.ts), updated: message.ts || 0, history: [] }
        cards.set(message.id, row)
        rows.push(row)
        continue
      }
      const row = cards.get(payload.trialId)
      let event = stages[payload.phase]?.event
      if (payload.phase === 'agreed') event = '确认合作约定'
      if (payload.phase === 'stageAccepted') event = '阶段验收通过'
      if (payload.phase === 'providerRated') event = '求职者评价'
      if (payload.phase === 'schedule') event = { propose: '申请延期', approve: '同意延期', reject: '拒绝延期', cancel: '撤销延期申请' }[payload.decision]
      if (!row || message.kind !== 'text' || !event) continue
      const text = message.text || ''
      const separator = text.indexOf('：')
      row.history.push({ id: message.id, state: payload.phase, label: event, round: payload.round || 0, stage: payload.stage || '',
        stars: payload.phase === 'rated' ? row.stars : payload.phase === 'providerRated' ? row.providerStars : 0,
        detail: reviewLine(payload.review),
        fileCount: payload.delivery?.ids?.length || 0, hasPreview: !!payload.delivery?.url,
        note: separator < 0 ? text : text.slice(separator + 1), time: stamp(message.ts) })
      row.updated = message.ts || row.updated
    }
  }
  return rows.sort((first, second) => priority[first.group] - priority[second.group] ||
    (first.due?.days ?? Infinity) - (second.due?.days ?? Infinity) || second.updated - first.updated)
}

module.exports = { collectProjects, dayString, deadline }
