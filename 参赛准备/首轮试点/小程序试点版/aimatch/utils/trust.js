const C = require('../config/constants.js')

const labels = { company: '企业认证', student: '学生认证', skill: '技能认证' }
const statuses = { pending: '待审核', approved: '已通过', rejected: '未通过', revoked: '已撤销' }
const proofLabels = { company: ['脱敏营业执照', '企业发布授权书'], student: ['脱敏在读证明'], skill: ['脱敏作品或证书证明'] }
const proofPattern = /^vrp_[a-f0-9]{24}$/
const reviewFields = {
  client: ['交付质量', '沟通响应', '进度把控'],
  provider: ['需求清晰度', '沟通响应', '验收反馈']
}

function canReview (job, role) {
  if (!job || job.status !== 'confirmed') return false
  if (role === 'client') return job.phase === 'accepted' && !job.stars
  return role === 'provider' && ['accepted', 'rated'].includes(job.phase) && !job.providerStars
}

function reviewInput (role, stars, scores = []) {
  const valid = value => Number.isInteger(value) && value >= 1 && value <= 5
  if (!valid(stars)) throw new Error('请选择 1 至 5 星')
  if (!Array.isArray(scores) || (scores.length && (scores.length !== reviewFields[role].length || !Array.from(scores).every(valid)))) {
    throw new Error('分项请全部打分或全部留空')
  }
  return { role, stars, scores: scores.slice() }
}

function reviewLine (review) {
  if (!review || !reviewFields[review.role] || !review.scores?.length) return ''
  return reviewFields[review.role].map((label, index) => label + ' ' + review.scores[index] + ' 星').join(' · ')
}

function validCreditCode (code) {
  const alphabet = '0123456789ABCDEFGHJKLMNPQRTUWXY'
  if (typeof code !== 'string' || !/^[0-9A-Z]{2}\d{6}[0-9A-Z]{10}$/.test(code) || /^0+$/.test(code)) return false
  let sum = 0
  for (let index = 0; index < 17; index++) {
    const value = alphabet.indexOf(code[index])
    if (value < 0) return false
    sum += value * (Math.pow(3, index) % 31)
  }
  return alphabet[(31 - sum % 31) % 31] === code[17]
}

function binding (owner) {
  return 'AI直谈-' + owner.slice(-8).toUpperCase()
}

function approved (row) {
  return row.status === 'approved' && row.proofVersion === 2 && row.checked === true && !!row.reviewer && row.reviewer !== row.owner
}

function companyApproved (room, company) {
  return !!company && (room.verifications || []).some(row => row.owner === company.id && row.type === 'company' && row.subject === company.name && approved(row))
}

function paused (room, need) {
  return need.status === 'open' && !need.demoListing && C.categoryOf(need) === 'enterprise' &&
    !companyApproved(room, room.companies.find(company => company.id === need.company_id))
}

function statusOf (row) {
  return ['pending', 'approved'].includes(row.status) && (row.proofVersion !== 2 || (row.status === 'approved' && !approved(row))) ? 'outdated' : row.status
}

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
    if (previous && ['pending', 'approved'].includes(statusOf(previous))) throw new Error('请先撤回已有申请')
    if (type === 'student' && (!profile.school || profile.years !== '在校生')) throw new Error('请先在简历填写学校并选择在校生')
    if (type === 'company' && (!profile.intro || profile.name === '演示印刷厂')) throw new Error('请先完善企业名称和简介')
    const skill = type === 'skill' ? C.labelOf(C.TECHS, input.skill) : ''
    if (type === 'skill' && (!skill || !(profile.techs || []).includes(input.skill))) throw new Error('请先在简历中添加这项技能')
    if (!proofPattern.test(input.proofRef || '')) throw new Error('请提供完整的脱敏证明材料')
    const evidence = clean(input.evidence || '', 0, 300)
    const subject = [profile.name, type === 'student' ? profile.school : skill].filter(Boolean).join(' · ')
    invalidate(room, profile.id, type)
    records.push({ id: 'vr_' + id, owner: profile.id, type, subject, skill, evidence, proofRef: input.proofRef,
      proofVersion: 2, status: 'pending', createdAt: now })
  } else {
    const entry = records.find(row => row.id === input.id)
    if (action === 'withdrawVerification') {
      if (!entry || entry.owner !== profile.id) throw new Error('申请不存在')
      invalidate(room, profile.id, entry.type)
    } else {
      if (!room.me.reviewer || !entry || entry.owner === profile.id) throw new Error('无审核权限')
      const allowed = entry.status === 'pending' ? ['approved', 'rejected'] : entry.status === 'approved' ? ['revoked'] : []
      if (!allowed.includes(input.status)) throw new Error('审核状态已变化')
      if (input.status === 'approved') {
        if (entry.proofVersion !== 2 || !proofPattern.test(entry.proofRef || '') || input.proofVerified !== true) throw new Error('缺少有效凭证，请退回补交')
        if (input.sourceChecked !== true || input.ownerChecked !== true) throw new Error('请分别核实材料来源和本人权限')
      }
      entry.note = clean(input.note, 4, 100)
      entry.checked = input.status === 'approved'
      entry.status = input.status
      entry.reviewedAt = now
      entry.reviewer = profile.id
      delete entry.evidence
      delete entry.proofRef
    }
  }
  return { ok: true }
}

function summary (room, owner, me) {
  const records = room.verifications || []
  const publicLabels = {}
  const completed = {}
  const partners = new Map()
  const skills = new Map()
  const companies = new Map(room.needs.map(need => [need.id, need.company_id]))
  for (const thread of room.convs) {
    const company = companies.get(thread.need_id)
    if (!company) continue
    for (const message of thread.messages) {
      if (message.kind !== 'trial' || message.payload?.status !== 'confirmed' || !['accepted', 'rated'].includes(message.payload.phase)) continue
      for (const [participant, peer] of [[company, thread.provider_id], [thread.provider_id, company]]) {
        completed[participant] = (completed[participant] || 0) + 1
        if (!partners.has(participant)) partners.set(participant, new Set())
        partners.get(participant).add(peer)
      }
    }
  }
  me.verifications = []
  me.reviewQueue = []
  for (const row of records) {
    const skill = row.type === 'skill' && C.TECHS.find(item => item.label === row.skill)
    const validSkill = row.type !== 'skill' || (skill && room.providers.some(item => item.id === row.owner && item.techs?.includes(skill.value)))
    if (approved(row) && validSkill && (row.type !== 'company' || room.companies.some(item => item.id === row.owner && item.name === row.subject))) {
      if (!publicLabels[row.owner]) publicLabels[row.owner] = []
      if (skill) skills.set(row.owner, skill.value)
      publicLabels[row.owner].push(row.type === 'skill' ? row.skill + '已核验' : labels[row.type] + '通过')
    }
    const status = statusOf(row)
    const card = { id: row.id, type: row.type, label: labels[row.type], subject: row.subject, status,
      statusText: status === 'outdated' ? '需补交凭证' : statuses[status], note: row.note || '' }
    if (row.owner === owner) me.verifications.push(card)
    else if (me.reviewer && ['pending', 'approved'].includes(status)) me.reviewQueue.push({ ...card, evidence: row.evidence || '' })
  }
  return id => ({ badges: publicLabels[id] || [], verified: !!(publicLabels[id] || []).includes('企业认证通过'),
    verifiedSkill: skills.get(id) || '', completed: completed[id] || 0, partnerCount: partners.get(id)?.size || 0 })
}

module.exports = { change, summary, invalidate, labels, approved, companyApproved, paused, validCreditCode, binding, proofLabels, proofPattern, statusOf,
  reviewFields, canReview, reviewInput, reviewLine }
