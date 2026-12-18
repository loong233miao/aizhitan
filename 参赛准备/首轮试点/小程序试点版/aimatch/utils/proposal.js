const { env } = require('../config/cloud.js')

function draftKey (companyId) {
  return 'aimatch_proposal_v1:' + (env || 'local') + ':' + companyId
}

function readDraft (companyId) {
  try {
    const draft = wx.getStorageSync(draftKey(companyId))
    if (draft && typeof draft.title === 'string' && typeof draft.desc === 'string' &&
      Array.isArray(draft.techs) && Array.isArray(draft.provisions) && Array.isArray(draft.scenes)) return draft
  } catch (error) {
    return null
  }
  return null
}

function draftBudget (saved) {
  if (saved.budgetMin !== undefined || saved.negotiable !== undefined) {
    return { budgetMin: String(saved.budgetMin || ''), budgetMax: String(saved.budgetMax || ''), negotiable: !!saved.negotiable }
  }
  const range = /^(\d+)[–-](\d+)(K| 元)$/.exec(saved.budget)
  const unit = range && range[3] === 'K' ? 1000 : 1
  return { budgetMin: range ? String(Number(range[1]) * unit) : saved.budget === '500 元以下' ? '1' : '',
    budgetMax: range ? String(Number(range[2]) * unit) : saved.budget === '500 元以下' ? '499' : '', negotiable: saved.budget === '面议' }
}

module.exports = { draftBudget, draftKey, readDraft }
