const fs = require('node:fs')
const path = require('node:path')

const [option, version] = process.argv.slice(2)
if (option && (option !== '--wechat-si' || !/^\d+\.\d+\.\d+$/.test(version))) {
  throw new Error('启用听写请使用 --wechat-si 加插件管理中可用的版本号，例如 --wechat-si 0.3.1')
}

function create (file, contents) {
  if (fs.existsSync(file)) return
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, contents, { flag: 'wx' })
  console.log('已生成', path.relative(__dirname, file))
}

for (const project of ['小程序试点版', 'AI直谈-双机联调版']) {
  const root = path.join(__dirname, '参赛准备', '首轮试点', project)
  const config = {
    projectname: project,
    appid: 'touristappid',
    compileType: 'miniprogram',
    miniprogramRoot: 'aimatch/',
    cloudfunctionRoot: 'cloudfunctions/',
    setting: { es6: true, postcss: true, minified: true, enhance: true }
  }
  create(path.join(root, 'project.config.json'), JSON.stringify(config, null, 2) + '\n')
  create(path.join(root, 'aimatch', 'config', 'cloud.js'), "module.exports = { env: '' }\n")
  if (option === '--wechat-si') {
    const file = path.join(root, 'aimatch', 'app.json')
    const app = JSON.parse(fs.readFileSync(file, 'utf8'))
    const provider = 'wx069ba97219f66d99'
    app.plugins ||= {}
    if (app.plugins.WechatSI && app.plugins.WechatSI.provider !== provider) throw new Error('WechatSI 已指向其他插件，请检查 ' + file)
    if (app.plugins.WechatSI?.version === version) continue
    app.plugins.WechatSI = { ...app.plugins.WechatSI, provider, version }
    fs.writeFileSync(file, JSON.stringify(app, null, 2) + '\n')
    console.log('已声明微信同声传译', version, project, '请用开发者工具重新编译并真机验证')
  }
}
