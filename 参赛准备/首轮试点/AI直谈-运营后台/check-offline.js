const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const project = path.resolve(__dirname, '../小程序试点版')
const pilot = path.resolve(__dirname, '../AI直谈-双机联调版')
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
}

console.log('AI直谈 · 本机离线自检（不登录、不部署、不查询云端）')
if (Number(process.versions.node.split('.')[0]) < 20) issues.push('请使用 Node.js 20 以上版本，推荐 24')
if (!fs.existsSync(path.join(project, 'tools/check-miniprogram.js'))) issues.push('缺少同级小程序试点版或检查工具')
if (!fs.existsSync(path.join(pilot, 'aimatch/app.json'))) issues.push('缺少同级双机联调版')
if (!issues.length) {
  check('主开发版页面、图标和跳转', ['tools/check-miniprogram.js', 'aimatch'])
  check('双机联调版页面、图标和跳转', ['tools/check-miniprogram.js', path.join(pilot, 'aimatch')])
  const tests = fs.readdirSync(path.join(project, 'tools')).filter(name => /^test-.*\.js$/.test(name))
  if (!tests.length) issues.push('缺少小程序测试文件')
  else check('小程序及运营后台模拟测试', ['--test', '--test-reporter=spec', ...tests.map(name => path.join('tools', name)), path.join(__dirname, 'test-operations.js')])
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
