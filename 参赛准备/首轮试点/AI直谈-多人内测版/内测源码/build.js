const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')

const destination = path.resolve(__dirname, '..')
const pilot = path.resolve(destination, '../AI直谈-双机联调版')
const source = path.resolve(destination, '../小程序试点版')
const filename = path.join(destination, '.generated.json')
const name = 'aimatchBeta'
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const text = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
const format = value => JSON.stringify(value, null, 2) + '\n'

function transform (file, input) {
  let result = input
  function change (find, replacement) {
    const original = result
    result = result.replace(find, replacement)
    if (result === original) throw new Error(`基础版结构已变化，请核对 ${file}`)
  }
  if (['aimatch/utils/backend.js', 'aimatch/components/profile-photo/index.js', 'aimatch/utils/chat-voice.js'].includes(file)) {
    change("name: 'aimatch'", `name: '${name}'`)
  }
  if (file === 'aimatch/utils/backend.js') {
    change(/const room = require[\s\S]*?(?=const displayView)/, '')
    change(/const \{ workspaceKey \}[\s\S]*?(?=async function remote)/, `const online = true
let view
let started = false
let pending = Promise.resolve()
let nearbyOrigin = null

function init () {
  if (started) return
  if (!wx.cloud || !/^aizhitan-test-[a-z0-9]+$/.test(env)) throw new Error('请核对多人内测云环境')
  wx.cloud.init({ env })
  started = true
}

`)
    change(/    if \(online\) await remote\('sync', \{\}\)\n    else view = .*\n/, "    await remote('sync', {})\n")
    change('      if (!online) return local(action, data)\n', '')
    change(/请先更新 aimatch 云函数/g, '请先更新多人内测云函数')
  }
  if (['aimatch/utils/preferences.js', 'aimatch/utils/workspace.js', 'aimatch/utils/proposal.js'].includes(file)) {
    change(/aimatch_(ranking|workspace|proposal_v1):/g, 'aimatch_beta_$1:')
  }
  if (file === 'aimatch/pages/welcome/index.wxml') {
    change('class="mini-brand"><image src="/assets/brand-avatar.png"/>AI直谈', 'class="mini-brand"><image src="/assets/brand-avatar.png"/>AI直谈<text class="beta-tag">多人内测</text>')
    change('当前微信仅绑定一个身份，注册后自动登录。', '请选择本次内测的身份。每个微信绑定一个身份，下次自动登录。原双机联调版的资料不会带入。')
    change('我是企业方', '我要找人')
    change('发需求，找人才', '企业方 · 发布需求')
    change('我是求职者', '我要接单')
    change('找项目，接定制', '求职者 · 找项目')
    change('企业名称或常用简称', '企业或团队名称（仅用测试资料）')
  }
  if (file === 'aimatch/pages/welcome/index.wxss') result += '\n.beta-tag { background: #e3f6f3; color: #006e65; font-size: 24rpx; padding: 6rpx 16rpx; border-radius: 20rpx; }\n'
  if (file === 'aimatch/pages/me/index.wxml') {
    change(/  <view wx:if="\{\{!online\}\}" class="rolebar">[\s\S]*?\n  <\/view>/, '  <view class="beta-label">AI直谈 · 多人内测版　仅使用虚构测试资料</view>')
  }
  if (file === 'aimatch/pages/me/index.js') {
    change(/  async onSwitchRole \(e\) \{[\s\S]*?\n  \},\n/, '')
    change(/  onAbout \(\) \{[\s\S]*?\n  \}\n/, `  onAbout () {
    wx.showModal({ title: 'AI直谈 · 多人内测', content: '一个微信绑定一个身份。账号与双机版分开，测试资料只用于本轮体验。建议先发布小型 AI 定制需求，使用模拟资料完成沟通与验收。', showCancel: false })
  }
`)
  }
  if (file === 'aimatch/pages/me/index.wxss') {
    change(/^\.(?:rolebar|role-choice|current) \{.*\}\n/gm, '')
    result += '\n.beta-label { text-align: center; margin: 32rpx; color: #526681; font-size: 24rpx; }\n'
  }
  if (file === 'aimatch/pages/providers/list/index.wxml') {
    change('暂时没有匹配的人才', '暂无匹配人才，可先发布一条小型需求')
  }
  if (file === 'aimatch/pages/needs/list/index.wxml') {
    change('可以先整理项目案例，方便企业了解你的能力。', '企业发布需求后会出现在这里。你可以先完善简历，或下拉刷新。')
  }
  if (file === 'cloudfunctions/aimatch/index.js') {
    change('cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })', 'cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV, throwOnNotFound: false })')
    change('const db = cloud.database()', 'const db = cloud.database({ throwOnNotFound: false })')
    change(/const photo = .*\n/, 'const photo = storage.material\n')
    change(/  const \{ CLIENT_OPENID, PROVIDER_OPENID \}[\s\S]*?(?=  const key = accounts.accountKey)/, "  if (!OPENID) return { error: '请用微信小程序打开' }\n")
    change(/  const reviewers = .*\n  const reviewEnabled = .*\n  const authorize = .*\n/, '  const authorize = account => account && { ...account, reviewer: false, reviewEnabled: false }\n')
    change("  const mode = process.env.AIMATCH_STORAGE", "  const mode = 'beta'")
    change("return asr.handle(db, process.env, key, legacyRole, data)", "return { error: '内测未启用语音识别，仍可播放语音' }")
    change("const asr = require('./utils/asr.js')\n", '')
    change(/accounts\.resolve\(state, key, legacyRole\)/g, 'accounts.resolve(state, key)')
    change("        if (action === 'register') {", "        if (action === 'register') {\n          if (!account && Object.keys(state.accounts).length >= 20) return { error: '本轮内测名额已满，请联系邀请人' }")
  }
  if (file === 'cloudfunctions/aimatch/utils/accounts.js') {
    change(/function resolve \(state, key, legacyRole\) \{[\s\S]*?\n\}/, 'function resolve (state, key) {\n  return state.accounts[key]\n}')
    change('input.policy !== undefined && input.policy !== PRIVACY_VERSION', 'input.policy !== PRIVACY_VERSION')
    change("update(openid)", "update('beta:' + openid)")
    change('input.providerId !== state.me.provider_id && ', '')
  }
  if (file === 'cloudfunctions/aimatch/utils/pdf.js') {
    change(/function doc \(database, ref\) \{[\s\S]*?\n\}/, "const doc = require('./storage.js').material")
  }
  if (file === 'cloudfunctions/aimatch/utils/room.js') {
    change("const seed = require('./seed.js')\n", '')
    change(/function fresh \(online, previous\) \{[\s\S]*?(?=function participants)/, '')
    change('module.exports = { fresh, snapshot, apply }', 'module.exports = { snapshot, apply }')
  }
  if (file === 'cloudfunctions/aimatch/utils/storage.js') return text(path.join(__dirname, 'storage.js'))
  if (file === 'cloudfunctions/aimatch/package.json') {
    const pkg = JSON.parse(input)
    delete pkg.dependencies['tencentcloud-sdk-nodejs-asr']
    return format({ ...pkg, name: 'aimatch-beta', version: '0.4.0' })
  }
  return result
}

function build (verify = false) {
  const config = JSON.parse(text(path.join(pilot, 'project.config.json')))
  const { env } = require(path.join(pilot, 'aimatch/config/cloud.js'))
  if (!/^aizhitan-test-[a-z0-9]+$/.test(env) || !/^wx[a-f0-9]{16}$/i.test(config.appid)) throw new Error('请先核对联调版 AppID 和测试云配置')
  const files = new Map()
  const skip = new Set(['aimatch/config/cloud.js', 'aimatch/utils/seed.js', 'aimatch/utils/demo-previews.js', 'aimatch/utils/room.js',
    'cloudfunctions/aimatch/utils/seed.js', 'cloudfunctions/aimatch/utils/partition.js', 'cloudfunctions/aimatch/utils/asr.js'])
  for (const folder of ['aimatch', 'cloudfunctions/aimatch']) {
    const base = path.join(source, folder)
    for (const file of fs.readdirSync(base, { withFileTypes: true, recursive: true })) {
      if (!file.isFile()) continue
      const full = path.join(file.parentPath || file.path, file.name)
      const relative = path.relative(source, full).replaceAll('\\', '/')
      if (skip.has(relative) || relative.split('/').some(part => part === 'node_modules' || part.startsWith('.'))) continue
      if (!/\.(?:js|json|wxml|wxss|svg|png)$/.test(relative)) throw new Error('不支持的文件：' + relative)
      const data = relative.endsWith('.png') ? fs.readFileSync(full) : transform(relative, text(full))
      files.set(relative.replace('cloudfunctions/aimatch/', `cloudfunctions/${name}/`), data)
    }
  }
  files.set('aimatch/config/cloud.js', `module.exports = { env: '${env}' }\n`)
  files.set('project.config.json', format({ projectname: 'AI直谈-多人内测版', compileType: 'miniprogram', appid: config.appid,
    miniprogramRoot: 'aimatch/', cloudfunctionRoot: 'cloudfunctions/', setting: { es6: true, postcss: true, minified: true, enhance: true, urlCheck: true } }))
  for (const directory of ['aimatch', 'cloudfunctions']) {
    const parent = path.join(destination, directory)
    if (!fs.existsSync(parent)) continue
    if (fs.lstatSync(parent).isSymbolicLink()) throw new Error('内测目录不能是链接')
    for (const item of fs.readdirSync(parent, { withFileTypes: true, recursive: true })) {
      const relative = path.relative(destination, path.join(item.parentPath || item.path, item.name)).replaceAll('\\', '/')
      if (item.isSymbolicLink() || (item.isFile() && !files.has(relative))) throw new Error('请核对额外文件：' + relative)
    }
  }
  const previous = fs.existsSync(filename) ? JSON.parse(text(filename)) : {}
  const current = {}
  for (const [relative, data] of files) {
    const full = path.join(destination, relative)
    current[relative] = digest(data)
    const found = fs.existsSync(full) && digest(fs.readFileSync(full))
    if (found !== current[relative] && (verify || (found && previous[relative] !== found))) throw new Error(`输出缺失或已单独修改：${relative}`)
  }
  if (Object.keys(previous).some(key => !files.has(key))) throw new Error('存在过时文件，请核对旧内测包')
  if (!verify) {
    for (const [relative, data] of files) {
      const full = path.join(destination, relative)
      fs.mkdirSync(path.dirname(full), { recursive: true })
      fs.writeFileSync(full, data)
    }
    fs.writeFileSync(filename, format(current))
  }
  console.log(`${verify ? '核对' : '生成'}多人内测版：${files.size} 个文件，不更改原版。`)
}

if (require.main === module) build(process.argv.includes('--check'))
module.exports = { build }
