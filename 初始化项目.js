// 一键生成小程序试点版与双机联调版所需的本地 project.config.json 与 cloud.js 模板
const fs = require('node:fs')
const path = require('node:path')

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
}
