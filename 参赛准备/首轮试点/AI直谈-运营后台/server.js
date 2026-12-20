const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { execFile } = require('node:child_process')
const { connect } = require('./source.js')
const { OperationError } = require('./operations.js')

const assets = {
  '/': ['public/index.html', 'text/html; charset=utf-8'],
  '/desk.css': ['public/desk.css', 'text/css; charset=utf-8'],
  '/desk.js': ['public/desk.js', 'text/javascript; charset=utf-8'],
  '/brand.png': ['../小程序试点版/aimatch/assets/brand-avatar.png', 'image/png']
}

async function body (request) {
  if (request.headers['content-type'] !== 'application/json') throw new OperationError('仅支持 JSON 请求')
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > 4096) throw new OperationError('请求过长')
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw new OperationError('请求格式错误') }
}

function createDesk (source) {
  const key = source.mode === 'demo' ? 'demo' : crypto.randomBytes(32).toString('hex')
  const expires = Date.now() + 4 * 3600000
  const server = http.createServer(async (request, response) => {
    const { url, method, headers } = request
    const host = '127.0.0.1:' + server.address().port
    const send = (status, data, type = 'application/json; charset=utf-8') => {
      response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
        'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'" })
      response.end(Buffer.isBuffer(data) ? data : JSON.stringify(data))
    }
    const origin = 'http://' + host
    if (headers.host !== host || (headers.origin && headers.origin !== origin) || (method === 'POST' && headers.origin !== origin)) {
      return send(403, { error: '仅限本机工作台访问' })
    }
    try {
      if (method === 'GET' && Object.hasOwn(assets, url)) {
        const [filename, type] = assets[url]
        return send(200, fs.readFileSync(path.join(__dirname, filename)), type)
      }
      if (headers['x-desk-key'] !== key || (source.mode !== 'demo' && Date.now() >= expires)) {
        return send(403, { error: '请使用启动窗口中的授权链接重新进入工作台' })
      }
      if (method === 'POST' && !source.actor.writable) return send(403, { error: '当前工作台只读' })
      let view
      if (method === 'POST' && url === '/api/proof') {
        const input = await body(request)
        return send(200, await source.inspect(input?.id))
      }
      if (method === 'GET' && url === '/api/overview') view = await source.read()
      else if (method === 'POST' && url === '/api/moderate') view = await source.write(await body(request))
      else return send(404, { error: '未找到此接口' })
      const { writable, name } = source.actor
      send(200, { ...view, mode: source.mode, writable: writable && (source.mode === 'demo' || view.deskReady), operator: name, target: source.target })
    } catch (error) {
      if (error instanceof OperationError) return send(400, { error: error.message })
      send(503, { error: '服务暂不可用，请检查连接与授权。请刷新核实处理结果。' })
    }
  })
  return { server, key }
}

function openDesk (url) {
  execFile('explorer.exe', [url], { windowsHide: true }, () => {})
}

function deskMode (args, mode) {
  const flags = args.filter(arg => ['--beta-read', '--test-read', '--b2', '--beta-review'].includes(arg))
  if (flags.length > 1) throw new OperationError('不能混用不同工作台入口。')
  const expected = { '--b2': 'test-write', '--beta-review': 'beta-write' }[flags[0]]
  if (expected || ['beta-write', 'test-write'].includes(mode)) {
    if (!expected || expected !== mode || args.includes('--login') || args.includes('--open')) {
      throw new OperationError('审核入口与授权不匹配，请单独配置写入模式。')
    }
  }
  return { readOnly: ['--test-read', '--beta-read'].includes(flags[0]), beta: flags[0] === '--beta-read' }
}

async function start () {
  try {
    const { beta, readOnly } = deskMode(process.argv.slice(2), process.env.AIMATCH_MODE)
    const source = readOnly
      ? require('./read-only.js').cliReader(beta ? require('../AI直谈-多人内测版/aimatch/config/cloud.js').env : require('../AI直谈-双机联调版/aimatch/config/cloud.js').env, undefined, beta)
      : connect(process.env)
    if (readOnly && process.argv.includes('--login')) require('./read-only.js').login()
    if (source.target) {
      const view = await source.read()
      if (!view.deskReady) throw new OperationError('请先用新版双机联调小程序提交一条虚构测试记录，再核对版本并备份。')
      console.log(`${source.beta ? '多人内测' : 'B2'} · 仅允许处理 ${source.target}，已核对试点版本 v${view.revision}。`)
    }
    const { server, key } = createDesk(source)
    const demo = source.mode === 'demo'
    const open = (demo || readOnly) && process.argv.includes('--open') && process.platform === 'win32'
    server.on('error', async error => {
      if (demo && open && error.code === 'EADDRINUSE') {
        const url = 'http://127.0.0.1:17861/'
        try {
          const response = await fetch(url + 'api/overview', { headers: { 'X-Desk-Key': 'demo' }, redirect: 'error', signal: AbortSignal.timeout(3000) })
          const result = await response.json()
          if (result.mode === 'demo' && result.operator === '演示管理员' && result.totals) return openDesk(url)
        } catch {}
      }
      console.error('启动失败，请检查是否已经打开工作台。')
      process.exitCode = 1
    })
    server.listen(demo ? 17861 : 0, '127.0.0.1', () => {
      const url = 'http://127.0.0.1:' + server.address().port + '/' + (demo ? '' : '#' + key)
      console.log(demo ? 'AI直谈 · 本机演示，重启还原数据。核对手机数据请改用「双击连接测试云只读.cmd」。' : 'AI直谈 · 测试云，' + (source.actor.writable ? '允许写入' : '只读') + '。下方地址仅限本人使用，4 小时有效，禁止转发。')
      console.log(url)
      console.log('按 Ctrl+C 停止工作台。')
      if (!demo) setTimeout(() => server.close(), 4 * 3600000).unref()
      if (open) openDesk(url)
      if (demo && process.argv.includes('--temporary')) {
        const stop = setTimeout(() => server.close(), 2 * 3600000)
        server.on('request', () => stop.refresh())
      }
    })
  } catch (error) {
    console.error(error instanceof OperationError ? error.message : '启动失败，请检查后台配置。')
    process.exitCode = 1
  }
}

if (require.main === module) start()

module.exports = { createDesk, deskMode }
