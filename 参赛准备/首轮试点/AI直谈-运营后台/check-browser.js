const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const fs = require('node:fs')
const { createDesk } = require('./server.js')
const { demoSource, examples } = require('./source.js')
const { cliReader } = require('./read-only.js')
const { moderate } = require('./operations.js')
const { materials } = require('../小程序试点版/tools/verification-fixture.js')

async function verifyReadOnly (browser) {
  const room = examples()
  room.deskVersion = 2
  delete room.accounts.demo_0
  const legacyNeeds = room.needs.filter(need => need.company_id === 'co1')
  let offline = false
  const source = cliReader('aizhitan-test-fixture', async () => {
    if (offline) throw Object.assign(new Error('not for display'), { code: 2 })
    return JSON.stringify({ data: { results: [[{ room }]] } })
  })
  const { server, key } = createDesk(source)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const page = await browser.newPage()
  const errors = []
  const methods = []
  page.setDefaultTimeout(5000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => { if (request.url().includes('/api/')) methods.push(request.method()) })
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/#${key}`)
    await page.waitForSelector('.metric')
    assert.equal(new URL(page.url()).hash, '')
    assert.equal(await page.locator('#mode').innerText(), '测试云 · 只读')
    assert.equal(await page.locator('#alert').isVisible(), false)
    assert.match(await page.locator('.pilot').innerText(), /联调档案 1/)
    assert.equal(await page.locator('.latest [data-id="demo0"]').count(), 0)
    const download = page.waitForEvent('download')
    await page.click('#export')
    const csv = fs.readFileSync(await (await download).path(), 'utf8')
    assert.ok(csv.includes(`发布需求,${room.needs.length - legacyNeeds.length}\r\n`))
    assert.ok(!csv.includes(room.needs.find(item => item.id === 'demo0').title))
    await page.setViewportSize({ width: 390, height: 844 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
    await page.click('.pilot [data-page="users"]')
    assert.equal(await page.inputValue('#source'), 'legacy')
    assert.equal(await page.locator('tbody tr').count(), 1)
    await page.click('nav [data-page="home"]')
    await page.click('.pilot [data-page="needs"]')
    assert.equal(await page.inputValue('#source'), 'legacy')
    assert.equal(await page.locator('tbody tr').count(), legacyNeeds.length)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
    await page.selectOption('#source', 'registered')
    assert.equal(await page.locator('[data-id="demo0"]').count(), 0)
    await page.click('#reset')
    assert.equal(await page.inputValue('#source'), '')
    await page.setViewportSize({ width: 1280, height: 820 })
    for (const [section, id] of [['users', 'co5'], ['reviews', 'vr_0'], ['reports', 'rp_a'], ['needs', 'demo0']]) {
      await page.click(`nav [data-page="${section}"]`)
      const record = page.locator(`[data-id="${id}"]`)
      assert.equal(await record.innerText(), '详情')
      await record.click()
      await page.waitForSelector('#drawer[open]')
      assert.equal(await page.locator('#inspect, #proof, #note, [data-action], #submit').count(), 0)
      assert.match(await page.locator('#drawer .hint').innerText(), /只读/)
      await page.click('#drawer [data-close]')
    }
    const updated = '测试云刷新后的需求标题'
    await page.selectOption('#source', 'legacy')
    room.needs.find(item => item.id === 'demo0').title = updated
    room.revision++
    await page.click('#refresh')
    await page.getByText(updated, { exact: true }).waitFor()
    assert.equal(await page.inputValue('#source'), 'legacy')
    offline = true
    await page.click('#refresh')
    await page.waitForSelector('#alert')
    assert.match(await page.locator('#alert').innerText(), /登录/)
    assert.equal(await page.locator('#mode').innerText(), '未连接')
    assert.equal(await page.locator('#export').isDisabled(), true)
    assert.equal(await page.locator('tbody tr, .metric, nav button').count(), 0)
    offline = false
    await page.click('#refresh')
    await page.getByText(updated, { exact: true }).waitFor()
    await page.reload()
    await page.waitForSelector('.metric')
    assert.equal(await page.locator('#mode').innerText(), '测试云 · 只读')
    assert.deepEqual(methods, Array(5).fill('GET'))
    assert.deepEqual(errors, [])
    console.log('Edge B1 (mock): pilot filters, CSV, 4 read-only lists, details, refresh, disconnect, recovery and reload passed')
  } finally {
    await page.close()
    server.close()
  }
}

async function verifyScoped (browser) {
  const room = examples()
  room.deskVersion = 2
  const target = 'n33_1800000000000'
  Object.assign(room.needs.find(row => row.id === 'demo0'), { id: target, title: '【B2测试】单条授权' })
  const demo = demoSource(room)
  let submissions = 0
  const source = { ...demo, mode: 'test', target, async write (input) {
    submissions++
    assert.equal(input.id, target)
    if (submissions === 2) throw new Error('模拟网络中断')
    return demo.write(input)
  } }
  const { server, key } = createDesk(source)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/#${key}`)
    await page.waitForSelector('.metric')
    assert.equal(await page.locator('#mode').innerText(), '测试云 · 单条可写')
    assert.ok((await page.locator('#alert').innerText()).includes(target))
    await page.click('nav [data-page="reviews"]')
    await page.click('[data-id="vr_0"]')
    assert.equal(await page.locator('#inspect,#note,[data-action]').count(), 0)
    assert.match(await page.locator('#drawer .hint').innerText(), /本条只读/)
    await page.click('#drawer [data-close]')
    await page.click('nav [data-page="needs"]')
    await page.click('[data-id="demo1"]')
    assert.equal(await page.locator('[data-action]').count(), 0)
    await page.click('#drawer [data-close]')
    for (const action of ['hide', 'restore']) {
      await page.click(`[data-id="${target}"]`)
      assert.match(await page.locator('#drawer dl').innerText(), /记录 ID/)
      await page.fill('#note', '仅用于模拟测试')
      await page.click(`[data-action="${action}"]`)
      assert.ok((await page.locator('#confirm small').innerText()).includes(target))
      await page.click('#submit')
      if (action === 'hide') await page.waitForSelector('#drawer', { state: 'hidden' })
    }
    await page.waitForSelector('#invalid:not([hidden])')
    assert.equal(await page.locator('#submit').isDisabled(), true)
    await page.click('#confirm [data-close]')
    assert.equal(await page.locator('[data-action="restore"]').isDisabled(), true)
    await page.click('#drawer [data-close]')
    await page.click('#refresh')
    await page.waitForSelector('#refresh:enabled')
    assert.equal((await source.read()).audit.length, 1)
    assert.equal(submissions, 2)
    assert.equal(await page.locator('#mode').innerText(), '测试云 · 单条可写')
    console.log('Edge B2 (mock): single target, other records read-only, interrupted submission and refresh passed')
  } finally {
    await page.close()
    server.close()
  }
}

async function verifyBeta (browser) {
  const room = examples()
  room.deskVersion = 2
  room.accounts.demo_0_other = room.accounts.demo_5
  delete room.accounts.demo_5
  const target = 'vr_11_1800000000000'
  const application = room.verifications[0]
  Object.assign(application, { id: target, betaSimulation: true, createdAt: Date.now() - 25 * 3600000 })
  room.verifications = [application]
  room.reports.push({ id: 'private', subject: 'p1', title: '个人资料申请', kind: 'privacy', category: '更正资料', status: 'pending', createdAt: Date.now() - 48 * 3600000 },
    { id: 'dispute', subject: 'co2', title: '模拟交付记录', kind: 'chat', category: '履约申诉 · 验收', evidence: '进度摘要', status: 'handling', createdAt: Date.now() - 72 * 3600000 })
  const reader = cliReader('aizhitan-test-fixture', async () => JSON.stringify({ data: { results: [[{ schema: 'aizhitan-beta-v1', room }]] } }), true)
  const actor = { name: '独立审核员', id: 'desk-only', writable: true }
  const proof = { labels: ['企业资料模拟图', '发布授权模拟图'], type: 'company', binding: '测试标识', receipt: 'mock-receipt', application: target, images: materials().images }
  let submissions = 0
  const source = { ...reader, beta: true, actor, target,
    async inspect (id) {
      assert.equal(id, target)
      return proof
    },
    async write (input) {
      submissions++
      assert.equal(input.id, target)
      assert.equal(input.betaSimulation, true)
      if (submissions === 1) throw new Error('模拟网络中断')
      moderate(room, input, actor, Date.now(), proof, true)
      return reader.read()
    } }
  const { server, key } = createDesk(source)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(5000)
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/#${key}`)
    await page.waitForSelector('.metric')
    assert.equal(await page.innerText('#mode'), '多人内测 · 单条可写')
    assert.equal(await page.locator('.metric b').first().innerText(), '10')
    assert.match(await page.locator('.metric small').first().innerText(), /11 份档案/)
    await page.click('[data-filter="aged"][data-page="reports"]')
    assert.equal(await page.inputValue('#filter'), 'aged')
    assert.match(await page.innerText('tbody'), /已等待 72 小时/)
    const waiting = await page.locator('tbody [data-id]').evaluateAll(items => items.map(item => item.dataset.id))
    assert.ok(waiting.indexOf('dispute') >= 0 && waiting.indexOf('dispute') < waiting.indexOf('private'))
    await page.selectOption('#kind', 'privacy')
    assert.equal(await page.locator('tbody tr').count(), 1)
    await page.click('nav [data-page="home"]')
    await page.click('[data-filter="aged"][data-page="reviews"]')
    assert.match(await page.innerText('tbody'), /已等待 25 小时/)
    await page.click('nav [data-page="home"]')
    const download = page.waitForEvent('download')
    await page.click('#export')
    const csv = fs.readFileSync(await (await download).path(), 'utf8')
    assert.match(csv, /多人内测-非正式运营/)
    assert.match(csv, /注册微信,10\r\n/)
    assert.match(csv, /身份档案,11\r\n/)
    assert.doesNotMatch(csv, /李静|印刷厂|vr_|mock-receipt|进度摘要|demo_0/)
    for (const [channel, count] of [['privacy', 1], ['dispute', 1], ['complaint', 2]]) {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
      await page.click(`.queue [data-kind="${channel}"]`)
      assert.equal(await page.inputValue('#filter'), 'unsettled')
      assert.equal(await page.inputValue('#kind'), channel)
      assert.equal(await page.locator('tbody tr').count(), count)
      await page.locator('tbody [data-id]').first().click()
      assert.equal(await page.locator('#note,[data-action]').count(), 0)
      if (channel === 'privacy') {
        assert.match(await page.innerText('#drawer'), /不执行注销或删除/)
        assert.equal(await page.locator('#drawer [data-open]').count(), 0)
      } else if (channel === 'dispute') assert.match(await page.innerText('#drawer'), /进度摘要/)
      await page.click('#drawer [data-close]')
      await page.click('nav [data-page="home"]')
    }
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      await page.click('#alert [data-open="reviews"]')
      await page.click('#inspect')
      await page.waitForSelector('#check0')
      assert.match(await page.innerText('#proof'), /不代表真实资质/)
      assert.equal(await page.locator('#proof img').count(), 2)
      await page.check('#check0')
      assert.equal(await page.isDisabled('[data-action="approved"]'), true)
      await page.check('#check1')
      await page.fill('#note', '仅限内测使用虚构材料')
      await page.click('[data-action="approved"]')
      assert.match(await page.innerText('#confirm'), /不代表真实认证/)
      await page.click('#submit')
      if (width === 390) {
        await page.waitForSelector('#invalid:not([hidden])')
        assert.equal(await page.isDisabled('#submit'), true)
        await page.click('#confirm [data-close]')
        for (const control of ['#check1', '[data-action="approved"]', '#export']) assert.equal(await page.isDisabled(control), true)
        await page.click('#drawer [data-close]')
        await page.click('#refresh')
        await page.waitForSelector('#alert [data-open="reviews"]')
        assert.equal(submissions, 1)
      }
    }
    await page.waitForSelector('#drawer', { state: 'hidden' })
    await page.click('#alert [data-open="reviews"]')
    await page.click('#drawer [data-page="audit"]')
    assert.equal(await page.inputValue('#keyword'), target)
    assert.equal(await page.locator('tbody tr').count(), 1)
    assert.match(await page.innerText('tbody'), /模拟通过/)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 1280)
    assert.equal(submissions, 2)
    assert.deepEqual(errors, [])
    console.log('Edge 多人内测（模拟）：双身份统计、分类队列、隐私保护、单条核验、断连恢复、日志及 CSV 通过')
  } finally {
    await page.close()
    server.close()
  }
}

async function verify () {
  const source = demoSource()
  const { server } = createDesk(source)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  let browser
  try {
    browser = await chromium.launch({ channel: 'msedge', headless: true })
    const page = await browser.newPage({ viewport: { width: 1440, height: 1140 } })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    page.setDefaultTimeout(5000)
    await page.goto('http://127.0.0.1:' + server.address().port)
    await page.waitForSelector('.metric')
    assert.match(await page.locator('#mode').innerText(), /本机演示/)
    const preview = async name => {
      if (!process.argv.includes('--preview')) return
      await page.locator('#toast').waitFor({ state: 'hidden' })
      fs.mkdirSync('预览', { recursive: true })
      await page.screenshot({ path: '预览/' + name + '.png' })
    }
    await preview('01-运营概览')
    const openPage = name => page.click(`nav [data-page="${name}"]`)
    const record = id => page.click(`[data-id="${id}"]`)
    const handle = async action => {
      await page.fill('#note', '已核对演示材料和处理依据')
      await page.click(`[data-action="${action}"]`)
      await page.click('#submit')
      await page.waitForSelector('#drawer', { state: 'hidden' })
      assert.equal((await source.read()).audit[0].action, action)
    }
    await page.click('[data-days="14"]')
    assert.equal(await page.locator('.hit').count(), 14)
    const download = page.waitForEvent('download')
    await page.click('#export')
    const csv = fs.readFileSync(await (await download).path(), 'utf8')
    assert.match(csv, /模拟数据-非真实业绩/)
    assert.doesNotMatch(csv, /李静|印刷厂/)
    await page.click('.task[data-page="reviews"]')
    assert.equal(await page.locator('tbody tr').count(), 3)
    await record('vr_0')
    assert.equal(await page.locator('[data-action="approved"]').isDisabled(), true)
    await page.click('#inspect')
    await page.check('#check0')
    assert.equal(await page.locator('[data-action="approved"]').isDisabled(), true)
    await page.check('#check1')
    assert.equal(await page.locator('.document').count(), 2)
    await preview('02-认证审核')
    await page.click('[data-action="approved"]')
    assert.equal(await page.locator('#confirm').isVisible(), false)
    await page.fill('#note', '确认核验材料')
    await page.click('[data-action="approved"]')
    await page.click('#confirm [data-close]')
    assert.equal((await source.read()).audit.length, 0)
    await handle('approved')
    await page.selectOption('#filter', 'approved')
    await record('vr_0')
    await handle('revoked')
    await openPage('reviews')
    await record('vr_1')
    await handle('rejected')
    await openPage('reports')
    await record('rp_a')
    await preview('03-举报处理')
    await handle('handling')
    await record('rp_a')
    await handle('resolved')
    await record('rp_b')
    await handle('dismissed')
    await openPage('users')
    await page.click('#next')
    assert.equal(await page.locator('tbody tr').count(), 1)
    await page.fill('#keyword', '张明')
    await record('p1')
    await handle('restrict')
    await record('p1')
    await handle('release')
    await openPage('needs')
    await page.selectOption('#kind', 'small')
    assert.equal(await page.locator('tbody tr').count(), 2)
    await record('demo0')
    await handle('hide')
    await record('demo0')
    await handle('restore')
    await openPage('audit')
    assert.equal(await page.locator('tbody tr').count(), 10)
    await page.reload()
    await page.waitForSelector('.metric')
    assert.equal(await page.locator('.task strong').first().innerText(), '1')
    for (const width of [1366, 1280, 1024, 390]) {
      await page.setViewportSize({ width, height: 820 })
      for (const section of ['users', 'reviews', 'reports', 'audit', 'needs', 'home']) {
        await openPage(section)
        const sizes = await page.evaluate(() => [document.documentElement.scrollWidth, document.querySelector('.scroll').scrollWidth, document.querySelector('.scroll').clientWidth])
        assert.equal(sizes[0], width, section)
        if (width > 1100) assert.equal(sizes[1], sizes[2], section)
      }
    }
    assert.deepEqual(errors, [])
    console.log('Edge: 10 actions, 6 sections, 5 widths, confirmation, filters, pagination and CSV passed')
    await verifyReadOnly(browser)
    await verifyScoped(browser)
    await verifyBeta(browser)
  } finally {
    await browser?.close()
    server.close()
  }
}

verify().catch(error => { console.error(error); process.exitCode = 1 })
