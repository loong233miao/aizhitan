const { TECHS } = require('../config/constants.js')

const filled = value => typeof value === 'string' && value.trim().length > 0

function missing (role, profile = {}) {
  const fields = role === 'client'
    ? [['name', '企业名称'], ['city', '所在城市'], ['intro', '企业简介']]
    : [['name', '昵称'], ['city', '所在城市'], ['role', '期望方向']]
  const result = fields.filter(([key]) => !filled(profile[key])).map(([, label]) => label)
  if (role === 'provider' && (!Array.isArray(profile.techs) || !TECHS.some(item => profile.techs.includes(item.value)))) {
    result.push('至少一项专业技能')
  }
  return result
}

function ready (role, profile) {
  return missing(role, profile).length === 0
}

module.exports = { missing, ready }
