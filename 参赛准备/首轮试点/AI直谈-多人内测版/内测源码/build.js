const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { isDeepStrictEqual } = require('node:util')
const { clientChanges } = require('./client.js')

const destination = path.resolve(__dirname, '..')
const pilot = path.resolve(destination, '../AI直谈-双机联调版')
const source = path.resolve(destination, '../小程序试点版')
const filename = path.join(destination, '.generated.json')
const name = 'aimatchBeta'
const version = '0.4.2'
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const text = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
const format = value => JSON.stringify(value, null, 2) + '\n'

function matchesProjectConfig (actual, expected) {
  const defaults = { simulatorPluginLibVersion: {}, packOptions: { ignore: [], include: [] }, editorSetting: {} }
  const settings = {
    compileWorklet: false, uglifyFileName: false, uploadWithSourceMap: true, packNpmManually: false,
    packNpmRelationList: [], minifyWXSS: true, minifyWXML: true, localPlugins: false, disableUseStrict: false,
    useCompilerPlugins: false, condition: false, babelSetting: { ignore: [], disablePlugins: [], outputPath: '' }
  }
  const normalize = config => ({ ...defaults, ...config, setting: { ...settings, ...config.setting } })
  return isDeepStrictEqual(normalize(actual), normalize(expected))
}

function transform (file, input) {
  let result = input
  function change (find, replacement) {
    // 这里按试点版源码做替换。匹配失败就停下来，免得把旧逻辑带进多人版。
    const original = result
    result = result.replace(find, replacement)
    if (result === original) throw new Error(`基础版结构已变化，请核对 ${file}`)
  }
  if (file.endsWith('/config/constants.js')) change("PRIVACY_VERSION: '2026-12-19.2'", "PRIVACY_VERSION: '2026-12-20.1'")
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
    change('当前微信仅绑定一个身份，注册后自动登录。', '先选一个身份，之后可在「我的」切换。企业资料与求职简历分开保存。')
    change('我是企业方', '我要找人')
    change('发需求，找人才', '企业方 · 发布需求')
    change('我是求职者', '我要接单')
    change('找项目，接定制', '求职者 · 找项目')
    change('企业名称或常用简称', '企业或团队名称（仅用测试资料）')
  }
  if (file === 'aimatch/pages/welcome/index.wxss') result += '\n.beta-tag { background: #e3f6f3; color: #006e65; font-size: 24rpx; padding: 6rpx 16rpx; border-radius: 20rpx; }\n'
  if (file === 'aimatch/pages/me/index.wxml') {
    change(/  <view wx:if="\{\{!online\}\}" class="rolebar">[\s\S]*?\n  <\/view>/, `  <view class="beta-label">AI直谈 · 多人内测版 ${version}<view>云函数 {{me.betaVersion || '版本未确认'}} · 仅使用虚构测试资料</view></view>`)
  }
  if (file === 'aimatch/pages/me/index.js') {
    change(/  async onSwitchRole \(e\) \{[\s\S]*?\n  \},\n/, '')
    change(/  onAbout \(\) \{[\s\S]*?\n  \}\n/, `  onAbout () {
    wx.showModal({ title: 'AI直谈 · 多人内测', content: '可在「我的」切换企业方和求职者。两种身份的资料、收藏和聊天分开保存。仅使用虚构测试资料。', showCancel: false })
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
  if (file.startsWith('aimatch/')) clientChanges(file, change)
  if (file === 'cloudfunctions/aimatch/index.js') {
    change("const storage = require('./utils/storage.js')", "const storage = require('./utils/storage.js')\nconst roles = require('./utils/roles.js')")
    change('cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })', 'cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV, throwOnNotFound: false })')
    change('const db = cloud.database()', 'const db = cloud.database({ throwOnNotFound: false })')
    change(/const photo = .*\n/, 'const photo = storage.material\n')
    change(/  const \{ CLIENT_OPENID, PROVIDER_OPENID \}[\s\S]*?(?=  const key = accounts.accountKey)/, "  if (!OPENID) return { error: '请用微信小程序打开' }\n")
    change(/  const reviewers = .*\n  const reviewEnabled = .*\n  const authorize = .*\n/, `  const authorize = account => account && { ...account, reviewer: false,
    reviewEnabled: account.role === 'client' && process.env.AIMATCH_BETA_REVIEW === 'simulation' }
`)
    change('            material = proof.prepare(data)', `            if (data.type !== 'company' || data.betaSimulation !== true || data.creditCode !== '91000000A000000005') {
              throw new Error('内测只接受模拟企业材料，请更新小程序')
            }
            if (!require('./utils/basics.js').ready('client', state.companies.find(item => item.id === account.id))) {
              throw new Error('请先完善企业名称、所在城市和简介')
            }
            material = proof.prepare(data)`)
    change('      state.deskVersion = 2', `      if (material) state.verifications.find(item => item.owner === account.id && item.type === material.type).betaSimulation = true
      state.deskVersion = 2`)
    change("  const mode = process.env.AIMATCH_STORAGE", "  const mode = 'beta'")
    change("return asr.handle(db, process.env, key, legacyRole, data)", "return { error: '内测未启用语音识别，仍可播放语音' }")
    change("const asr = require('./utils/asr.js')\n", '')
    change(/accounts\.resolve\(state, key, legacyRole\)/g, 'accounts.resolve(state, key)')
    change('accounts.snapshot(state, account, event.origin)', "accounts.snapshot(state, account, action === 'switchRole' ? null : event.origin)")
    change('      let value\n', `      if (roles.checkViewer(account, event.viewer)) return { error: '身份已切换，请重新打开小程序' }
      let value
`)
    change("        if (action === 'register') {", `        if (action === 'readNotices') {
          value = require('./utils/notices.js').acknowledge(state, key, data)
          account = authorize(accounts.resolve(state, key))
        } else if (action === 'switchRole') {
          account = authorize(roles.switchRole(state, key, data, accounts.register))
          value = { switched: true, existing: !!data.existing }
        } else if (action === 'register') {
          if (!account && roles.full(state)) return { error: '本轮内测名额已满，请联系邀请人' }`)
    change('            if (!value.closed) account =', '            if (value.closed) roles.restoreOther(state, key)\n            else account =')
    change('      let attachment', `      let receipt
      let attachment`)
    change("        if (action === 'readNotices') {", `        if (account && ['addNeed', 'send', 'replyText'].includes(action) && data.requestId !== undefined) {
          receipt = storage.receipt(state.accounts[key], action, data)
          if (receipt.previous) return { value: { id: receipt.previous, repeated: true }, view: snapshot(state, account) }
        }
        if (action === 'readNotices') {`)
    change('      state.deskVersion = 2', `      if (receipt) receipt.save(value.id)
      state.deskVersion = 2`)
    change("      if (action === 'reviewProof') {", `      if (action !== 'sync' && action !== 'getAvatar' && roles.checkViewer(account, event.viewer)) return { error: '身份已切换，请刷新' }
      if (action === 'reviewProof') {`)
  }
  if (file === 'cloudfunctions/aimatch/utils/accounts.js') {
    change('  view.me.closeReason = closureReason(state, account)', `  view.me.betaVersion = '${version}'
  view.me.closeReason = closureReason(state, account)`)
    change('state.providers.push({ ...base, role: direction', 'state.providers.push({ ...base, resumePrivate: true, resumeGrants: [], role: direction')
    change(/function resolve \(state, key, legacyRole\) \{[\s\S]*?\n\}/, "const roles = require('./roles.js')\nconst resolve = roles.resolve")
    change('  const contacts = new Set(view.convs', '  roles.describe(state, account, view)\n  const contacts = new Set(view.convs')
    change('function apply (state, account, action, input) {', 'function apply (state, account, action, input) {\n  roles.validate(state, account, action, input)')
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
  if (file === 'cloudfunctions/aimatch/utils/trust.js' || file === 'aimatch/utils/trust.js') {
    change("return row.status === 'approved'", "return row.type === 'company' && row.betaSimulation === true && row.status === 'approved'")
    change("approved: '已通过'", "approved: '内测模拟通过'")
    change("publicLabels[row.owner].push(row.type === 'skill' ? row.skill + '已核验' : labels[row.type] + '通过')", "publicLabels[row.owner].push(labels[row.type] + ' · 内测模拟')")
    change("includes('企业认证通过')", "includes('企业认证 · 内测模拟')")
  }
  if (file === 'cloudfunctions/aimatch/package.json') {
    const pkg = JSON.parse(input)
    delete pkg.dependencies['tencentcloud-sdk-nodejs-asr']
    return format({ ...pkg, name: 'aimatch-beta', version })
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
  for (const moduleName of ['roles.js', 'basics.js', 'notices.js']) {
    files.set(`cloudfunctions/${name}/utils/${moduleName}`, text(path.join(__dirname, moduleName)))
  }
  files.set('aimatch/utils/basics.js', text(path.join(__dirname, 'basics.js')))
  files.set('aimatch/utils/role-switch.js', text(path.join(__dirname, 'role-switch.js')))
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
    if (relative === 'project.config.json' && found && matchesProjectConfig(JSON.parse(text(full)), JSON.parse(data))) {
      current[relative] = found
      continue
    }
    if (found !== current[relative] && (verify || (found && previous[relative] !== found))) throw new Error(`输出缺失或已单独修改：${relative}`)
  }
  if (Object.keys(previous).some(key => !files.has(key))) throw new Error('存在过时文件，请核对旧内测包')
  if (!verify) {
    for (const [relative, data] of files) {
      const full = path.join(destination, relative)
      if (relative === 'project.config.json' && fs.existsSync(full) && current[relative] === digest(fs.readFileSync(full))) continue
      fs.mkdirSync(path.dirname(full), { recursive: true })
      fs.writeFileSync(full, data)
    }
    fs.writeFileSync(filename, format(current))
  }
  console.log(`${verify ? '核对' : '生成'}多人内测版：${files.size} 个文件，不更改原版。`)
}

if (require.main === module) build(process.argv.includes('--check'))
module.exports = { build, matchesProjectConfig }
