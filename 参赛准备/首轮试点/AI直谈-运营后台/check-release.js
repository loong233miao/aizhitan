const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const pilot = path.resolve(__dirname, '../AI直谈-双机联调版')
const root = path.join(pilot, 'aimatch')
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
const checks = []

function check (label, condition) {
  checks.push(!!condition)
  console.log(`${condition ? '通过' : '未通过'} · ${label}`)
}

function run () {
  console.log('AI直谈 · 仅检查受邀测试准备情况，不登录、不读取业务数据、不发布。')
  const offline = spawnSync(process.execPath, [path.join(__dirname, 'check-offline.js')], {
    cwd: __dirname, encoding: 'utf8', windowsHide: true, timeout: 120000
  })
  console.log((offline.stdout || '').split(/\r?\n/).filter(line => /tests |页数:|多人内测版|待检查/.test(line)).join('\n'))
  check('双端源码、页面、模拟测试与本机工具', offline.status === 0)
  const app = read(path.join(root, 'app.json'))
  const project = read(path.join(pilot, 'project.config.json'))
  check('小程序与云函数目录指向联调版，使用有效格式的 AppID', /^wx[a-f0-9]{16}$/i.test(project.appid) &&
    path.resolve(pilot, project.miniprogramRoot || '.') === root &&
    path.resolve(pilot, project.cloudfunctionRoot || '.') === path.join(pilot, 'cloudfunctions'))
  const pages = ['welcome', 'privacy', 'me/trust', 'projects', 'chat', 'pdf-picker']
  check('注册、隐私、项目、申诉和文件入口齐全', pages.every(name => app.pages.includes(`pages/${name}/index`)))
  check('定位接口均声明用途', ['getLocation', 'chooseLocation'].every(name => app.requiredPrivateInfos?.includes(name)) && app.permission?.['scope.userLocation']?.desc)
  const policy = require(path.join(root, 'config/constants.js')).PRIVACY_VERSION
  const service = path.join(pilot, 'cloudfunctions/aimatch')
  check('前后端隐私说明版本相同', !!policy && require(path.join(service, 'config/constants.js')).PRIVACY_VERSION === policy)
  const beta = path.resolve(__dirname, '../AI直谈-多人内测版')
  if (fs.existsSync(path.join(beta, 'project.config.json')) && offline.status === 0) {
    const config = read(path.join(beta, 'project.config.json'))
    const betaRoot = path.join(beta, 'aimatch')
    const betaService = path.join(beta, 'cloudfunctions/aimatchBeta')
    const betaPages = read(path.join(betaRoot, 'app.json')).pages
    const betaPolicy = require(path.join(betaRoot, 'config/constants.js')).PRIVACY_VERSION
    check('多人版 AppID 和测试环境与联调版匹配，云函数独立', config.appid === project.appid &&
      require(path.join(betaRoot, 'config/cloud.js')).env === require(path.join(root, 'config/cloud.js')).env &&
      fs.existsSync(path.join(betaService, 'index.js')) && !fs.existsSync(path.join(beta, 'cloudfunctions/aimatch')))
    check('多人版前后端隐私版本一致，包含身份及资料编辑入口', !!policy &&
      !!betaPolicy && require(path.join(betaService, 'config/constants.js')).PRIVACY_VERSION === betaPolicy &&
      ['me', 'me/resume', 'me/company', 'needs/publish', ...pages].every(name => betaPages.includes(`pages/${name}/index`)))
    check('多人版云函数与平台通知模块完整，未混入依赖或本地配置',
      fs.existsSync(path.join(betaService, 'utils/notices.js')) && read(path.join(betaService, 'package.json')).name === 'aimatch-beta' &&
      fs.readdirSync(betaService, { recursive: true, withFileTypes: true }).every(entry => {
        const relative = path.relative(betaService, path.join(entry.parentPath || entry.path, entry.name)).replaceAll('\\', '/')
        return entry.isDirectory() ? ['utils', 'config'].includes(relative) : entry.isFile() && /^(?:index\.js|package\.json|config\/constants\.js|utils\/[a-z-]+\.js)$/.test(relative)
      }))
  }
  const filenames = fs.readdirSync(service, { recursive: true, withFileTypes: true }).filter(entry => !entry.isDirectory())
  check('云函数源目录无本地依赖、密钥文件或非源码文件', filenames.every(entry => {
    const relative = path.relative(service, path.join(entry.parentPath || entry.path, entry.name)).replaceAll('\\', '/')
    return entry.isFile() && /^(?:index\.js|package\.json|config\/constants\.js|utils\/[a-z-]+\.js)$/.test(relative)
  }))
  const { pickerUrl } = require(path.join(root, 'config/pdf.js'))
  if (pickerUrl) {
    const url = new URL(pickerUrl)
    check('本机 PDF 选择页使用不含账号、参数或片段的 HTTPS 地址', url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash)
    console.log('人工核对 · 微信后台业务域名、页面归属与真机文件回传。')
  } else console.log('选配未启用 · 本机 PDF 选择页；仍可从微信聊天选择。')
  console.log('人工核对 · 两个微信账号、独立审核员、权限拒绝、云端监控、备份恢复和实际设备联调。')
  console.log('正式发布暂停 · 此项目使用测试云和内测协议。需独立生产环境、正式主体与隐私申报、数据治理、容量及审核复核。')
  console.log(`受邀测试准备检查 ${checks.filter(Boolean).length}/${checks.length}。详见上级目录 06-内测验收与上线检查.md。`)
  if (checks.includes(false)) process.exitCode = 1
}

try { run() } catch {
  console.error('检查未完成。请检查本地项目配置和目录是否齐全，并运行双击离线自检。')
  process.exitCode = 1
}
