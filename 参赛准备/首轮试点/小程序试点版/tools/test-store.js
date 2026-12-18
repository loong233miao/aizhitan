// 数据层功能测试：mock 掉 wx，直接跑 store.js。
// 用法：node tools/test-store.js aimatch
const path = require('path')
const root = process.argv[2] || 'aimatch'

const mem = new Map()
require('./verification-fixture').localFixture(mem)
global.wx = {
  getStorageSync: k => mem.get(k),
  setStorageSync: (k, v) => mem.set(k, JSON.parse(JSON.stringify(v))),
  showToast: () => {}
}

const store = require(path.resolve(root, 'utils/store.js'))
const C = require(path.resolve(root, 'config/constants.js'))

let fail = 0
function ok (cond, name, extra) {
  if (cond) console.log('  PASS  ' + name)
  else {
    console.log('  FAIL  ' + name + (extra === undefined ? '' : ' :: ' + JSON.stringify(extra)))
    fail++
  }
}

console.log('[1] 初始化')
async function run () {
  await store.sync()
  const runAs = role => store.execute('switchRole', { role })
  ok(store.getMe().role === 'client', '默认身份 = 企业方')
  ok(store.getNeeds({}).length === 6, '列表 6 条（已结束的下架）', store.getNeeds({}).length)
  ok(store.myNeeds().length === 4, '同一家厂 4 条独立需求', store.myNeeds().length)
  ok(store.getProviders('all').length === 8, '原有 6 位服务方及 2 位小单示例', store.getProviders('all').length)
  
  console.log('[2] 标签体系')
  const total = C.INDUSTRIES.length + C.SCENES.length + C.TECHS.length + C.PROVISIONS.length
  ok(total === 49 && C.labelOf(C.SCENES, 'support') === '智能客服试答', '四组共 49 个标签，包含客服试答', total)
  ok(C.labelsOf(C.TECHS, ['python', 'django', 'mysql', 'shell', 'agent', 'multimodal']).join('/') === 'Python/Django/MySQL/Shell/智能体开发/多模态算法', '开发和算法技能可直接选择')
  ok(C.labelOf(C.SCENES, 'label_qc') === '药品标签错漏检', '场景标签翻译')
  ok(C.labelsOf(C.TECHS, ['vision', 'ocr']).join('/') === '机器视觉/OCR', '批量翻译')
  ok(C.labelsOf(C.TECHS, ['vision', 'zzz']).length === 1, '未知值被过滤，不留空白')
  
  console.log('[3] 筛选')
  ok(store.getNeeds({ industry: 'print' }).length === 4, '行业=印刷包装 4 条', store.getNeeds({ industry: 'print' }).length)
  ok(store.getNeeds({ scenes: ['label_qc'] }).length === 1, '场景=药品标签错漏检 1 条')
  ok(store.getNeeds({ techs: ['ocr'] }).length === 1, '技术=OCR 1 条', store.getNeeds({ techs: ['ocr'] }).length)
  ok(store.getNeeds({ provisions: ['sample'] }).length === 3, '交付=可寄样品 3 条', store.getNeeds({ provisions: ['sample'] }).length)
  ok(
    store.getNeeds({ industry: 'print', provisions: ['sample'] }).length === 1,
    '多标签是 AND 不是 OR'
  )
  ok(store.getNeeds({ kw: '漏印' }).length === 1, '关键词搜描述命中')
  ok(store.getNeeds({ kw: '机器视觉' }).length >= 1, '关键词能搜到标签文字')
  ok(store.getNeeds({ kw: '不存在的词' }).length === 0, '搜不到就空，不回落')
  
  console.log('[4] 服务方')
  const vis = store.getProviders('visible')
  ok(vis.length === 5, '本周可接单 5 位', vis.length)
  ok(store.getProviders('vision').length === 3, '按机器视觉筛 3 位', store.getProviders('vision').length)
  const p1 = store.getProvider('p1')
  ok(p1.caseCount === 2, '张明带 2 个案例', p1.caseCount)
  ok(p1.cases[0].resultLabel === '样品验证', '案例结果已翻译', p1.cases[0].resultLabel)
  ok(p1.techLabels.length === 4, '技术标签翻译', p1.techLabels)
  const p6 = store.getProvider('p6')
  ok(p6.provisionLabels.join('') === '可寄样品', '高校实验室只接样品测试')
  
  console.log('[5] 收藏')
  ok(store.getNeed('n1').isFav === false, '初始未收藏')
  ok((await store.execute('toggleFav', { needId: 'n1' })).fav === true, '收藏成功')
  ok(store.getNeed('n1').isFav === true, '回读已收藏')
  ok(store.favNeeds().length === 1, '收藏列表 1 条')
  ok((await store.execute('toggleFav', { needId: 'n1' })).fav === false, '再点取消')
  ok(store.favNeeds().length === 0, '收藏列表清空')
  
  console.log('[6] 企业主页')
  const co1 = store.getCompany('co1')
  ok(co1.openCount === 4, '金彩在招 4 条', co1.openCount)
  ok(co1.name === '湖南金彩印刷有限公司' && co1.needs.every(n => n.company === co1.name), '企业主页只出自家项目')
  const cos = store.getCompanies('')
  ok(cos.length === 3, '只在招的企业进列表（永盛已结束、恒驰无需求都被排除）', cos.map(c => c.name))
  ok(store.getCompanies('长沙').length === 1, '按城市搜企业')
  
  console.log('[7] 带案例联系')
  await runAs('provider')
  const r1 = await store.execute('withCase', { needId: 'n5', caseId: 'ca1', note: '做过药盒喷码核对，焊点判定思路一样' })
  ok(!!r1.id, '建会话成功', r1)
  const cv = store.getConv(r1.id)
  ok(cv.messages.length === 1, '自动写入一条案例卡')
  ok(cv.messages[0].kind === 'case', '消息类型 = case')
  ok(cv.messages[0].caseInfo.title === '药盒喷码批号核对', '案例卡带出案例详情', cv.messages[0].caseInfo && cv.messages[0].caseInfo.title)
  const r1b = await store.execute('withCase', { needId: 'n5', caseId: 'ca1', note: '补一句' })
  ok(r1b.id === r1.id, '同一条需求同一人重复联系不建新会话')
  ok(store.getConv(r1.id).messages.length === 2, '第二次追加消息', store.getConv(r1.id).messages.length)
  
  console.log('[8] 约样品试测')
  await runAs('client')
  const r2 = await store.execute('trial', { cid: 'c1', samples: '500 张', date: '12 月 15 日', criteria: '漏检 ≤ 0.1%' })
  ok(r2.id === 'c1', '发起试测')
  let c1 = store.getConv('c1')
  const trialMsg = c1.messages[c1.messages.length - 1]
  ok(trialMsg.kind === 'trial', '最后一条是试测卡')
  ok(trialMsg.trial.status === 'pending', '初始待确认')
  ok(trialMsg.trial.statusLabel === '待对方确认', '状态已翻译')
  await runAs('provider')
  ok(!!await store.execute('answer', { cid: 'c1', msgId: trialMsg.id, accept: true }), '对方接受')
  await runAs('client')
  c1 = store.getConv('c1')
  ok(c1.messages.find(m => m.id === trialMsg.id).trial.statusLabel === '已确认', '状态变已确认')
  ok(c1.stage === 'sample', '会话阶段 = sample')
  
  console.log('[9] 结束招募')
  ok((await store.execute('setNeedStatus', { needId: 'n2', status: 'closed' })).ok === true, '结束招募')
  ok(store.getNeeds({ industry: 'print' }).length === 3, '列表里下架', store.getNeeds({ industry: 'print' }).length)
  ok(store.myNeeds().length === 4, '我的需求里还在（含已结束）')
  ok(store.getNeed('n2').statusLabel === '已撤销', '状态文案')
  ok((await store.execute('setNeedStatus', { needId: 'n2', status: 'open' })).ok === true, '重新开放')
  ok(store.getNeeds({ industry: 'print' }).length === 4, '重新上架')
  
  console.log('[10] 发需求')
  const before = store.myNeeds().length
  const record = await store.execute('addNeed', {
    title: '标签离型纸偏移检测',
    budget: '8-15K',
    industry: 'print',
    scenes: ['print_qc'],
    techs: ['vision'],
    provisions: ['sample'],
    desc: '离型纸偏移导致模切错位，想在线检测并报警，可提供 200 张样品',
    start: '2 周内启动',
    provides: [{ k: '试测样品', v: '200 张' }]
  })
  const nw = store.getNeed(record.id)
  ok(!!nw.id, '生成 id')
  ok(nw.code.indexOf('JC') === 0, '按行业生成项目编号', nw.code)
  ok(nw.is_mine === true && nw.status === 'open', '标记为自己发且在招')
  ok(nw.company === co1.name && nw.publisher.name === co1.name, '自动带企业名')
  ok(store.myNeeds().length === before + 1, '我的需求 +1')
  
  console.log('[11] 会话列表')
  const convs = store.getConvs()
  ok(convs[0].id === 'c1', '最新会话排最前', convs.map(c => c.id))
  ok(convs.some(c => c.lastText.indexOf('已接受样品试测邀请') >= 0), '试测回复出现在列表摘要', convs.map(c => c.lastText))
  ok(convs.some(c => c.lastText.indexOf('[案例]') >= 0), '案例卡在列表摘要里可读')
  ok(store.totalUnread() === 3, '未读汇总', store.totalUnread())
  
  console.log('[12] 我的')
  const st = store.stats()
  ok(st.myNeeds === 5, '在招需求 5 条', st.myNeeds)
  ok(st.sample === 1, '已约试测 1 个会话', st.sample)
  ok((await runAs('provider')) && store.getMe().role === 'provider', '可切到服务方视角')
  ok((await runAs('client')) && store.getMe().role === 'client', '切回企业方')
  
  console.log(fail === 0 ? '\nALL PASS' : '\n' + fail + ' FAILED')
  process.exit(fail === 0 ? 0 : 1)

}
run().catch(err => { console.error(err); process.exitCode = 1 })
