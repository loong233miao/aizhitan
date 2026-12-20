const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const project = path.resolve(__dirname, '../小程序试点版')
const pilot = path.resolve(__dirname, '../AI直谈-双机联调版')
const beta = path.resolve(__dirname, '../AI直谈-多人内测版')
const issues = []

function check (title, args) {
  const result = spawnSync(process.execPath, args, { cwd: project, encoding: 'utf8', windowsHide: true, timeout: 90000 })
  const passed = result.status === 0
  console.log(`${passed ? '通过' : '待检查'} · ${title}`)
  if (!passed) {
    issues.push(title)
    console.log(result.error?.message || result.stderr || result.stdout)
  } else {
    console.log(result.stdout.trim().split(/\r?\n/).filter(line => /页数:|tests |pass |fail |skipped /.test(line)).join('  '))
  }
  return passed
}

console.log('AI直谈 · 本机离线自检（不登录、不部署、不查询云端）')
if (Number(process.versions.node.split('.')[0]) < 20) issues.push('请使用 Node.js 20 以上版本，推荐 24')
if (!fs.existsSync(path.join(project, 'tools/check-miniprogram.js'))) issues.push('缺少同级小程序试点版或检查工具')
if (!fs.existsSync(path.join(pilot, 'aimatch/app.json'))) issues.push('缺少同级双机联调版')
if (!issues.length) {
  for (const folder of ['aimatch', 'cloudfunctions/aimatch']) {
    const source = path.join(project, folder)
    const copy = path.join(pilot, folder)
    const files = root => fs.readdirSync(root, { recursive: true, withFileTypes: true })
      .filter(item => item.isFile()).map(item => path.relative(root, path.join(item.parentPath || item.path, item.name)))
      .filter(file => !file.split(path.sep).includes('node_modules') && !(folder === 'aimatch' && file === path.join('config', 'cloud.js')))
    if (!fs.existsSync(source) || !fs.existsSync(copy)) { issues.push('缺少目录：' + folder); continue }
    const different = Array.from(new Set([...files(source), ...files(copy)])).filter(file => {
      const first = path.join(source, file)
      const second = path.join(copy, file)
      return !fs.existsSync(first) || !fs.existsSync(second) || !fs.readFileSync(first).equals(fs.readFileSync(second))
    })
    if (different.length) issues.push(`${folder} 两版不一致，请手动核对：${different.join('、')}`)
    else console.log(`通过 · ${folder} 两版源码一致（排除本地环境配置和依赖）`)
  }
  check('主开发版页面、图标和跳转', ['tools/check-miniprogram.js', 'aimatch'])
  check('双机联调版页面、图标和跳转', ['tools/check-miniprogram.js', path.join(pilot, 'aimatch')])
  const tests = fs.readdirSync(path.join(project, 'tools')).filter(name => /^test-.*\.js$/.test(name))
  if (!tests.length) issues.push('缺少小程序测试文件')
  else check('小程序及运营后台模拟测试', ['--test', '--test-reporter=spec', ...tests.map(name => path.join('tools', name)), path.join(__dirname, 'test-operations.js')])
  if (!['.generated.json', 'aimatch', 'cloudfunctions', 'project.config.json'].some(file => fs.existsSync(path.join(beta, file)))) {
    console.log('跳过 · 多人内测版尚未生成。需要测试该版时，在多人版目录运行 node 内测源码/build.js 后重新检查。')
  } else if (check('多人内测版与当前源码及本机配置一致', [path.join(beta, '内测源码/build.js'), '--check'])) {
    check('多人内测版页面、图标和跳转', ['tools/check-miniprogram.js', path.join(beta, 'aimatch')])
    check('多人内测版注册、身份、推荐与审核模拟联调', ['--test', '--test-reporter=spec', path.join(beta, '内测源码/test-beta.js')])
  }
  try {
    require.resolve('@cloudbase/cli/bin/tcb')
    require('./read-only.js').cliReader(require('../AI直谈-双机联调版/aimatch/config/cloud.js').env)
    console.log('通过 · 本地 CLI 已安装，测试环境编号格式正确')
  } catch {
    issues.push('请按使用说明核对本地 CloudBase CLI 和双机联调版测试环境配置')
  }
}
if (issues.length) {
  console.error('需要检查：' + issues.join('；'))
  process.exitCode = 1
} else console.log('离线自检通过。尚未核对云端数据；需要时再运行「双击连接测试云只读.cmd」。')
