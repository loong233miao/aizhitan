const { execFile, execFileSync } = require('node:child_process')
const { promisify } = require('node:util')
const { project, OperationError } = require('./operations.js')
const { pilotRoom } = require('./source.js')

const fields = {
  companies: 'id name',
  providers: 'id name',
  needs: 'id title company_id code category scenes desc budget moderated status demoListing created_at',
  convs: 'need_id provider_id messages.kind messages.payload.phase',
  verifications: 'id owner type subject skill evidence status createdAt note proofVersion checked reviewer',
  reports: 'id subject kind category detail title needId createdAt status note evidence',
  opsLog: 'id recordId action target operator note createdAt before after'
}
const projection = { _id: 0, 'room.revision': 1, 'room.deskVersion': 1, 'room.accounts': 1, 'room.restrictedUsers': 1 }
for (const [section, names] of Object.entries(fields)) {
  for (const name of names.split(' ')) projection[`room.${section}.${name}`] = 1
}

function cliPath () {
  try { return require.resolve('@cloudbase/cli/bin/tcb') } catch {
    throw new OperationError('缺少 CloudBase CLI，请按使用说明在后台目录安装依赖。')
  }
}

function login () {
  const cli = cliPath()
  console.log('AI直谈 B1：请核对腾讯云官方页面上的账号和权限。后台只读不代表云账号权限只读。')
  console.log('如提示输入密钥、创建环境或购买服务，请停止。请勿分享登录链接或密钥。')
  try {
    execFileSync(process.execPath, [cli, 'login', '--flow', 'web'], {
      cwd: __dirname, stdio: 'inherit', env: { ...process.env, CI: 'true' }
    })
  } catch {
    throw new OperationError('登录未完成，未连接测试云。请重新启动只读入口。')
  }
  console.log('请在浏览器确认「测试云 · 只读」，不要使用 17861 演示页面。保持本窗口打开。')
}

async function query (args) {
  const { stdout } = await promisify(execFile)(process.execPath, [cliPath(), ...args], {
    cwd: __dirname, windowsHide: true, timeout: 17000, maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, CI: 'true', TCB_NO_BROWSER: 'true', NO_COLOR: '1' }
  })
  return stdout
}

function numberValue (key, value) {
  if (value && typeof value === 'object' && Object.keys(value).length === 1) {
    const number = value.$numberLong ?? value.$numberInt ?? value.$numberDouble
    if (typeof number === 'string' && /^-?\d+(?:\.0+)?$/.test(number) && Number.isSafeInteger(Number(number))) return Number(number)
  }
  return value
}

function requiresPgDocument (error) {
  if (error.code !== 3 || error.killed) return false
  try {
    const failure = JSON.parse(error.stdout || error.stderr).error
    return failure?.code === 'CAPABILITY_UNAVAILABLE' && /PostgreSQL/i.test(failure.message)
  } catch { return false }
}

function pgDocuments (data, env) {
  if (data?.Columns?.length !== 1 || data.Columns[0] !== 'result' || !Array.isArray(data.Rows) || data.Rows.length !== 1) return null
  const row = JSON.parse(data.Rows[0])
  if (!Array.isArray(row) || row.length !== 1) return null
  const page = JSON.parse(row[0], numberValue)
  if (page?.ok !== 1 || page.cursor?.ns !== `${env}.aimatch_rooms`) return null
  return page.cursor.firstBatch
}

function cliReader (env, run = query, beta = false) {
  if (typeof env !== 'string' || !/^aizhitan-test-[a-z0-9]+$/.test(env)) throw new OperationError('请先核对双机联调版的测试环境 ID')
  const find = { find: 'aimatch_rooms', filter: { _id: beta ? 'beta_v1' : 'pilot_v1' },
    projection: beta ? { ...projection, schema: 1, 'room.verifications.betaSimulation': 1 } : projection, limit: 1 }
  const findJson = JSON.stringify(find)
  const command = JSON.stringify([{ TableName: find.find, CommandType: 'QUERY', Command: findJson }])
  const sql = `SELECT pgdoc_core.bson_to_json_string(cursorpage)::text AS result FROM pgdoc.find_cursor_first_page((SELECT DISTINCT database_name FROM pgdoc_catalog.collections WHERE collection_name = 'aimatch_rooms'), pgdoc_core.bson_json_to_bson('${findJson}'))`
  let pg = false
  async function fetchPage () {
    if (!pg) {
      try {
        const stdout = await run(['db', 'nosql', 'execute', '--env-id', env, '--command', command, '--json'])
        return { stdout, postgres: false }
      } catch (error) {
        if (!requiresPgDocument(error)) throw error
        pg = true
      }
    }
    const stdout = await run(['db', 'execute', '--env-id', env, '--sql', sql, '--json'])
    return { stdout, postgres: true }
  }
  async function read () {
    let page
    try {
      page = await fetchPage()
    } catch (error) {
      if (error instanceof OperationError) throw error
      if (error.killed) throw new OperationError('测试云查询超时，请检查网络后点击「刷新」。')
      if (/UnauthorizedOperation|AccessDenied|PermissionDenied/i.test(`${error.stdout} ${error.stderr}`)) {
        throw new OperationError('当前账号没有测试环境的查询权限，请联系环境管理员核对。不要开放小程序端数据库权限。')
      }
      if (error.code === 2) throw new OperationError(`腾讯云未登录或授权已过期，请关闭启动窗口，重新运行「${beta ? '双击查看多人内测' : '双击连接测试云只读'}.cmd」登录。`)
      throw new OperationError('测试云未连接，请检查腾讯云登录授权、测试环境查询权限及网络。未切换到演示数据。')
    }
    try {
      const response = JSON.parse(page.stdout, numberValue)
      const results = response?.data?.results
      const documents = page.postgres ? pgDocuments(response.data, env) : Array.isArray(results) && results.length === 1 && results[0]
      if (beta) {
        if (response.error || !Array.isArray(documents) || documents.length > 1) throw new OperationError('多人内测记录读取失败，不切换到双机版。')
        if (!documents.length) return project({ revision: 0, companies: [], providers: [], needs: [], convs: [], accounts: {} }, Date.now(), true)
        if (documents[0].schema !== 'aizhitan-beta-v1') throw new OperationError('多人内测数据版本不匹配，未切换到其他版本。')
      }
      if (response.error || !Array.isArray(documents) || documents.length !== 1) {
        throw new OperationError('未取得唯一的试点数据，请核对测试环境、集合和 pilot_v1。')
      }
      return project(pilotRoom(documents), Date.now(), beta)
    } catch (error) {
      if (error instanceof OperationError) throw error
      throw new OperationError('测试云响应格式异常，请核对 CloudBase CLI 版本和试点数据。')
    }
  }
  async function deny () { throw new OperationError('当前工作台只读') }
  return { mode: 'test', actor: { name: beta ? '多人内测观察员' : '联调观察员', writable: false }, read, inspect: deny, write: deny }
}

module.exports = { cliReader, login }
