const { TECHS } = require('../config/constants.js')

const degrees = ['', '高中及以下', '中专', '大专', '本科', '硕士', '博士', '其他']
const experience = ['', '在校生', '应届生', '不足1年', '1年', '2年', '3年', '4年', '5年', '6年', '7年', '8年', '9年', '10年以上']
const contactFields = [
  { key: 'phone', label: '手机号', hint: '请输入 11 位手机号', limit: 11 },
  { key: 'wechat', label: '微信号', hint: '请输入微信号，不是微信昵称', limit: 20 },
  { key: 'email', label: '邮箱', hint: '例如 name@example.com', limit: 100 }
]

function contactValue (key, value) {
  const spec = contactFields.find(item => item.key === key)
  if (!spec || typeof value !== 'string') throw new Error('请检查联系方式')
  const content = field(value, spec.label, spec.limit)
  if (!content) return ''
  if (key === 'phone' && !/^1[3-9]\d{9}$/.test(content)) throw new Error('请输入正确的 11 位手机号')
  if (key === 'wechat' && !/^[a-zA-Z][a-zA-Z0-9_-]{5,19}$/.test(content)) throw new Error('微信号需以字母开头，长度为 6–20 位')
  if (key === 'email' && !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(content)) throw new Error('请检查邮箱地址')
  return content
}

function maskedContacts (contacts = {}) {
  const { phone, wechat, email } = contacts
  return {
    phone: phone ? phone.slice(0, 3) + ' **** ' + phone.slice(-4) : '',
    wechat: wechat ? wechat.slice(0, 2) + '****' + wechat.slice(-2) : '',
    email: email ? email[0] + '***' + email.slice(email.indexOf('@')) : ''
  }
}

function field (value, label, limit, required = false) {
  const content = typeof value === 'string' ? value.trim() : ''
  if (required && !content) throw new Error('请填写' + label)
  if (content.length > limit) throw new Error(label + '最多' + limit + '字')
  return content
}

function resumeFields (input, previous = {}) {
  const name = field(input.name, '展示名称', 16, true)
  const role = field(input.role, '期望方向', 30, true)
  const quote = field(input.quote, '起步报价', 7)
  if (quote && !/^[1-9]\d{0,6}$/.test(quote)) throw new Error('报价请填正整数，或留空面议')
  const years = field(input.years, '工作经验', 8)
  const degree = field(input.degree === undefined ? previous.degree : input.degree, '学历', 8)
  const graduation = field(input.graduation === undefined ? previous.graduation : input.graduation, '毕业年份', 4)
  if (graduation && (!/^\d{4}$/.test(graduation) || Number(graduation) < 1950 || Number(graduation) > new Date().getFullYear() + 12)) throw new Error('请检查毕业年份')
  if (!experience.includes(years) || !degrees.includes(degree)) throw new Error('请重新选择经验和学历')
  const techs = input.techs || []
  if (!Array.isArray(techs) || techs.length > TECHS.length || techs.some(key => !TECHS.some(option => option.value === key))) {
    throw new Error('请重新选择技能')
  }
  return {
    name, initial: Array.from(name)[0], role, years, degree, org: '个人',
    school: field(input.school === undefined ? previous.school : input.school, '学校', 40),
    major: field(input.major === undefined ? previous.major : input.major, '专业', 40), graduation,
    work: field(input.work === undefined ? previous.work : input.work, '工作与实习经历', 1000),
    honors: field(input.honors === undefined ? previous.honors : input.honors, '所获荣誉', 600),
    certificates: field(input.certificates === undefined ? previous.certificates : input.certificates, '资格证书', 400),
    city: field(input.city, '所在城市', 24), exp: field(input.exp, '个人优势', 1000),
    quote, price: quote ? quote + ' 元起' : '面议', techs: Array.from(new Set(techs)),
    visible: input.visible === true, resumeSaved: true
  }
}

module.exports = { degrees, experience, resumeFields, contactFields, contactValue, maskedContacts }
