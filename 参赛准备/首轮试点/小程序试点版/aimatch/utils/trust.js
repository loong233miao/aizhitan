const C = require('../config/constants.js')

const labels = { company: '企业认证', student: '学生认证', skill: '技能认证' }
const statuses = { pending: '待审核', approved: '已通过', rejected: '未通过', revoked: '已撤销' }

function invalidate (room, owner, type) {
  const entries = room.verifications || []
  for (let index = entries.length - 1; index >= 0; index--) {
    const row = entries[index]
    if (row.owner === owner && (!type || row.type === type)) entries.splice(index, 1)
  }
}

function clean (value, min, max) {
  const content = typeof value === 'string' ? value.trim() : ''
  if (content.length < min || content.length > max) throw new Error('请检查说明的字数')
  if (/\d{11,}|\S+@\S+|身份证号|学号[:：]|手机号[:：]/.test(content)) throw new Error('请先移除私人信息')
  return content
}

function change (room, profile, role, action, input, id, now) {
  if (!room.verifications) room.verifications = []
  const records = room.verifications
  if (action === 'applyVerification') {
    const { type } = input
    const allowed = role === 'client' ? ['company'] : ['student', 'skill']
    if (!allowed.includes(type) || input.consent !== true) throw new Error('请确认申请类型和材料授权')
    const previous = records.find(row => row.owner === profile.id && row.type === type)
    if (previous && ['pending', 'approved'].includes(previous.status)) throw new Error('请先撤回已有申请')
    if (type === 'student' && (!profile.school || profile.years !== '在校生')) throw new Error('请先在简历填写学校并选择在校生')
    if (type === 'company' && (!profile.intro || profile.name === '演示印刷厂')) throw new Error('请先完善企业名称和简介')
    const skill = type === 'skill' ? C.labelOf(C.TECHS, input.skill) : ''
    if (type === 'skill' && (!skill || !(profile.techs || []).includes(input.skill))) throw new Error('请先在简历中添加这项技能')
    const evidence = clean(input.evidence, 10, 300)
    const subject = [profile.name, type === 'student' ? profile.school : skill].filter(Boolean).join(' · ')
    invalidate(room, profile.id, type)
    records.push({ id: 'vr_' + id, owner: profile.id, type, subject, skill, evidence, status: 'pending', createdAt: now })
  } else {
    const entry = records.find(row => row.id === input.id)
    if (action === 'withdrawVerification') {
      if (!entry || entry.owner !== profile.id) throw new Error('申请不存在')
      invalidate(room, profile.id, entry.type)
    } else {
      if (!room.me.reviewer || !entry || entry.owner === profile.id) throw new Error('无审核权限')
      const allowed = entry.status === 'pending' ? ['approved', 'rejected'] : entry.status === 'approved' ? ['revoked'] : []
      if (!allowed.includes(input.status)) throw new Error('审核状态已变化')
      entry.note = clean(input.note, 4, 100)
      entry.status = input.status
      entry.reviewedAt = now
      entry.reviewer = profile.id
      delete entry.evidence
    }
  }
  return { ok: true }
}

function summary (room, owner, me) {
  const records = room.verifications || []
  const publicLabels = {}
  const completed = {}
  const companies = new Map(room.needs.map(need => [need.id, need.company_id]))
  for (const thread of room.convs) {
    const company = companies.get(thread.need_id)
    if (!company) continue
    for (const message of thread.messages) {
      if (message.kind !== 'trial' || !['accepted', 'rated'].includes(message.payload.phase)) continue
      for (const participant of [company, thread.provider_id]) completed[participant] = (completed[participant] || 0) + 1
    }
  }
  me.verifications = []
  me.reviewQueue = []
  for (const row of records) {
    if (row.status === 'approved') {
      if (!publicLabels[row.owner]) publicLabels[row.owner] = []
      publicLabels[row.owner].push(row.type === 'skill' ? row.skill + '已核验' : labels[row.type] + '通过')
    }
    const card = { id: row.id, type: row.type, label: labels[row.type], subject: row.subject, status: row.status,
      statusText: statuses[row.status], note: row.note || '' }
    if (row.owner === owner) me.verifications.push(card)
    else if (me.reviewer && ['pending', 'approved'].includes(row.status)) me.reviewQueue.push({ ...card, evidence: row.evidence || '' })
  }
  return id => ({ badges: publicLabels[id] || [], verified: !!(publicLabels[id] || []).includes('企业认证通过'), completed: completed[id] || 0 })
}

module.exports = { change, summary, invalidate, labels }
