const phases = {
  working: '待交付', submitted: '待验收', revision: '待修改', accepted: '已验收', rated: '已验收', stopped: '已终止'
}
const issues = ['交付范围', '进度延期', '验收分歧', '成果使用', '其他履约问题']

function calendarDate (value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function proposal (input, now) {
  const required = (value, label) => {
    const result = typeof value === 'string' ? value.trim() : ''
    if (!result || result.length > 140) throw new Error('请填写' + label + '（最多 140 字）')
    return result
  }
  const { fee, rights, changes, stages } = input
  if (!Array.isArray(stages) || !stages.length || stages.length > 3) throw new Error('请设置 1 至 3 个阶段')
  let earliest = new Date(now + 8 * 3600000).toISOString().slice(0, 10)
  const plan = Array.from(stages, (item, index) => {
    const label = '第 ' + (index + 1) + ' 阶段'
    const samples = required(item?.samples, label + '交付内容')
    const criteria = required(item.criteria, label + '验收标准')
    if (!calendarDate(item.date) || item.date < earliest) throw new Error(label + '日期不能早于 ' + earliest)
    earliest = item.date
    return { number: index + 1, samples, criteria, date: item.date }
  })
  const agreement = { fee: required(fee, '费用约定'), rights: required(rights, '成果使用范围'),
    changes: required(changes, '修改约定'), stages: plan }
  return { samples: plan[0].samples, criteria: plan[0].criteria, date: plan[0].date, agreement, stageIndex: 0, status: 'pending' }
}

function stageText (job) {
  return job?.agreement ? `阶段 ${job.stageIndex + 1}/${job.agreement.stages.length}` : ''
}

function evidence (thread, msgId) {
  const card = thread.messages.find(item => item.kind === 'trial' && item.id === msgId)
  const job = card?.payload
  if (job?.status !== 'confirmed' || !Object.prototype.hasOwnProperty.call(phases, job.phase) || !Number.isInteger(job.version)) return null
  const entries = [`试做 #${card.id}`, stageText(job) || '单次试做', phases[job.phase], `进度版本 ${job.version}`]
  if (calendarDate(job.date)) entries.push('约定日期 ' + job.date)
  let deliveries = 0
  let files = 0
  let changes = 0
  let extensions = 0
  for (const message of thread.messages) {
    const record = message.payload
    if (message.kind !== 'text' || record?.trialId !== card.id) continue
    if (record.phase === 'submitted') {
      deliveries++
      files += record.delivery?.ids?.length || 0
    }
    if (record.phase === 'revision') changes++
    if (record.phase === 'schedule' && record.decision === 'approve') extensions++
  }
  const passed = (job.stageIndex || 0) + Number(['accepted', 'rated'].includes(job.phase))
  entries.push(`累计交付 ${deliveries} 版`, `附件引用 ${files} 次`, `要求修改 ${changes} 次`, `同意延期 ${extensions} 次`, `已通过 ${passed} 阶段`)
  return entries.join(' · ')
}

module.exports = { calendarDate, proposal, stageText, evidence, issues }
