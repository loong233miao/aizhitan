const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { OperationError } = require('./operations.js')

const membership = `
$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$group = Get-LocalGroup -Name 'AIZhiTan-B2-Reviewer' -ErrorAction SilentlyContinue
if (!$group) { 'missing'; exit }
if ($identity.Groups.Value -contains 'S-1-5-32-544') { 'admin'; exit }
if ($identity.Groups.Value -notcontains $group.SID.Value) { 'outside'; exit }
$member = @(Get-LocalGroupMember -Group $group)
if ($member.Count -ne 1 -or $member[0].ObjectClass -ne 'User' -or $member[0].SID.Value -ne $identity.User.Value) { 'outside'; exit }
if (!(Get-LocalUser -SID $identity.User).Enabled) { 'outside'; exit }
$identity.User.Value
`

function currentMember () {
  const root = process.env.SystemRoot
  if (process.platform !== 'win32' || !root || !path.isAbsolute(root)) throw new OperationError('请在独立审核员的 Windows 电脑上核对')
  const shell = path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return execFileSync(shell, ['-NoProfile', '-NonInteractive', '-Command', membership], {
    windowsHide: true, timeout: 8000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    env: { SystemRoot: root, WINDIR: root, PSModulePath: path.join(path.dirname(shell), 'Modules') }
  }).trim()
}

function reviewerName (lookup = currentMember) {
  let result
  try { result = lookup() } catch { throw new OperationError('无法核对 Windows 审核组，请由电脑管理员检查本地用户和组。') }
  if (result === 'missing') throw new OperationError('未配置 AIZhiTan-B2-Reviewer 本地审核组。')
  if (result === 'admin') throw new OperationError('请切换到审核员自己的标准 Windows 账户，不使用系统管理员账户。')
  if (typeof result !== 'string' || !/^S-1-5-21-\d+-\d+-\d+-\d+$/.test(result)) {
    throw new OperationError('当前账户必须是本机审核组唯一的直接成员，变更后请注销再登录。')
  }
  const suffix = createHash('sha256').update('aizhitan-b2:' + result).digest('hex').slice(0, 12)
  return '审核员-' + suffix
}

function hasTemporaryConfig (env) {
  return ['TENCENTCLOUD_SECRETID', 'TENCENTCLOUD_SECRETKEY', 'TENCENTCLOUD_SESSIONTOKEN'].every(key => !!env[key]?.trim())
}

function reviewerStatus (env, lookup) {
  const lines = ['AI直谈 · 独立审核员本机预检（不联网、不授权、不写入）']
  try { lines.push('Windows 专用账户：' + reviewerName(lookup)) } catch (error) { lines.push('Windows 专用账户：' + error.message) }
  lines.push('人员：负责人须另行确认审核员不是举报人、被举报人或原测试账号使用者。')
  lines.push('SDK 临时授权：' + (hasTemporaryConfig(env) ? '当前进程已配置，未验证有效性和权限。' : '当前进程未配置。'))
  lines.push('云端备份：' + (/^[1-9]\d*$/.test(env.AIMATCH_BACKUP_REVISION || '') ? '已填写版本号，尚需人工核对恢复点。' : '未填写版本号，请先核实可用恢复点。'))
  lines.push('本机预检不代表可写，缺少【B2测试】标记的举报仍然只读。')
  return lines.join('\n')
}

if (require.main === module) console.log(reviewerStatus(process.env))

module.exports = { reviewerName, hasTemporaryConfig, reviewerStatus }
