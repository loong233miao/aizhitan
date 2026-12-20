const element = id => document.getElementById(id)
const key = location.hash.slice(1) || sessionStorage.getItem('desk') || 'demo'
if (location.hash) {
  sessionStorage.setItem('desk', key)
  history.replaceState(null, '', '/')
}
const paths = {
  home: 'M3 3h7v9H3zM14 3h7v5h-7zM3 16h7v5H3zM14 12h7v9h-7z',
  users: 'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12.5 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M16 3a4 4 0 0 1 0 8M17 14a6 6 0 0 1 5 6v1',
  needs: 'M5 6h14q3 0 3 3v9q0 3-3 3H5q-3 0-3-3V9q0-3 3-3M8 6V4q0-2 2-2h4q2 0 2 2v2M2 11q10 5 20 0M12 12v3',
  reviews: 'M12 2Q8 5 3.5 5v6q0 7 8.5 11 8.5-4 8.5-11V5Q16 5 12 2M8 11l3 3 5-5',
  reports: 'M4 22V4Q8 1 13 4t8 0v11q-4 3-8 0t-9 0',
  audit: 'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2',
  chats: 'M21 11a9 8.5 0 0 1-12 8l-6 2 1.5-5A9 8.5 0 1 1 21 11M8 11h.2M12 11h.2M16 11h.2',
  accepted: 'M21 12A9 9 0 1 1 3 12a9 9 0 1 1 18 0M8 12l3 3 5-6',
  export: 'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
  refresh: 'M20 10a8 8 0 0 0-14-4L4 9M4 4v5h5M4 14a8 8 0 0 0 14 4l2-3m0 5v-5h-5',
  right: 'M9 5l7 7-7 7', close: 'M6 6l12 12M6 18 18 6', search: 'M17 10A7 7 0 1 1 3 10a7 7 0 1 1 14 0M15 15l6 6',
  info: 'M21 12A9 9 0 1 1 3 12a9 9 0 1 1 18 0M12 11v5M12 7.5v.5',
  company: 'M4 21V4q0-2 2-2h8v19m0-13h6v13M2 21h20M8 7h2m-2 4h2m-2 4h2',
  person: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-2q0-5 8-5t8 5v2',
  video: 'M4 5h16v14H4zM10 9v6l5-3z'
}
function icon (name) {
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`
}
const names = { home: '运营概览', users: '用户管理', needs: '需求管理', reviews: '认证审核', reports: '举报与申请', audit: '操作日志' }
const labels = { client: '企业', provider: '人才', enterprise: '企业 AI 定制', small: '小型 AI 定制',
  normal: '正常', restricted: '已限制', open: '招募中', closed: '已撤销', moderated: '已下架',
  pending: '待审核', approved: '已通过', rejected: '已退回', revoked: '已撤销', handling: '核实中', resolved: '已处理', dismissed: '未采纳',
  registered: '注册账号', legacy: '联调档案', paused: '待认证 · 暂停', outdated: '需补交凭证', aged: '待处理满 24 小时',
  privacy: '隐私申请', dispute: '履约申诉', complaint: '普通举报', company: '企业认证', student: '学生认证', skill: '技能认证' }
const actions = { approved: '通过认证', rejected: '退回申请', revoked: '撤销认证', handling: '开始核实', resolved: '确认处理',
  dismissed: '不予采纳', restrict: '限制账号', release: '解除限制', hide: '下架需求', restore: '解除下架' }
const choices = { users: ['normal', 'restricted'], needs: ['open', 'closed', 'moderated', 'paused'],
  reviews: ['pending', 'approved', 'rejected', 'revoked', 'outdated'], reports: ['unsettled', 'pending', 'handling', 'resolved', 'dismissed'] }
const columns = { users: ['用户名称', '身份', '认证情况', '注册时间', '账号状态'],
  needs: ['需求名称', '发布企业', '定制类型', '预算', '发布时间', '状态'], reviews: ['申请主体', '认证类型', '提交时间', '状态'],
  reports: ['关联事项', '涉及账号', '问题类型', '提交时间', '状态'], audit: ['处理对象', '操作', '操作员', '操作时间', '处理结果'] }
const descriptions = { users: '固定联调档案不计入注册用户数，B2 不允许限制这两个账号。', needs: '已下架的需求不再公开招募，企业不能自行重新发布。',
  reviews: '请独立核实凭证和申请人权限。旧文字认证需补交材料；审核后删除凭证和申请说明。', reports: '履约申诉仅附提交时的进度摘要，不包含原始材料。结案不会自动限制账号或下架需求。',
  audit: '最近 50 条电脑端操作，按时间倒序排列。' }
const readOnlyHints = { users: '标有「联调」的档案不计入注册用户数。', needs: '这里也列出联调档案发布的需求，可搜索手机上的需求标题核对。',
  reviews: '仅显示申请说明和审核状态，不提供凭证图片或审核操作。', reports: '仅显示举报人提交的反馈和处理状态，不展示聊天正文。',
  audit: descriptions.audit }
function hint (section) {
  if (!data.beta) return data.writable ? descriptions[section] : '测试云只读 · ' + readOnlyHints[section]
  const details = { users: '每个身份一条档案。限制当前身份后，同一微信也不能切换身份。',
    reviews: '仅限内测模拟。使用虚构材料，模拟通过不代表企业真实资质。',
    reports: '回复仅申请人可见。隐私申请单独核对，回复不会执行删除或注销。' }
  return (data.writable ? '单条授权 · ' : '多人内测只读 · ') + (details[section] || descriptions[section])
}
const canHandle = row => data.writable && (!data.target || data.target === row.id)
const metrics = { users: '注册用户', needs: '发布需求', chats: '有效会话', accepted: '试做验收' }
const metricLabels = () => data.beta ? { ...metrics, users: '注册微信' } : metrics
const actionLabel = action => data.beta && action === 'approved' ? '模拟通过' : actions[action]
const colors = ['blue', 'teal', 'purple', 'orange']
const dateFormat = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
const stamp = timestamp => timestamp ? dateFormat.format(timestamp) : '—'
const escapeText = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
const label = (state, section) => state === 'pending' && section === 'reports' ? '待处理' : state === 'unsettled' ? '未结案' : data.beta && state === 'approved' ? '模拟通过' : labels[state]
const badge = (state, section) => `<span class="status ${escapeText(state)}">${escapeText(label(state, section))}</span>`
const rowIcon = (symbol, color) => `<span class="disc ${color}">${icon(symbol)}</span>`
const drawer = element('drawer')
const confirmBox = element('confirm')
let data, focusRecord, toastTimer
let page = 'home', filter = '', kind = '', keyword = '', source = '', offset = 0, period = 7, busy = false
const pageSize = 10

async function request (input, endpoint) {
  const response = await fetch(endpoint || (input ? '/api/moderate' : '/api/overview'), {
    method: input ? 'POST' : 'GET', headers: { 'X-Desk-Key': key, 'Content-Type': 'application/json' },
    body: input ? JSON.stringify(input) : undefined, signal: AbortSignal.timeout(input ? 20000 : 36000)
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}

function notify (text) {
  clearTimeout(toastTimer)
  element('toast').textContent = text
  element('toast').hidden = false
  toastTimer = setTimeout(() => { element('toast').hidden = true }, 2500)
}

async function load (input) {
  if (busy) return
  busy = true
  element('refresh').disabled = true
  if (!input) element('export').disabled = true
  const submit = element('submit')
  if (submit) submit.disabled = true
  try {
    data = await request(input)
    confirmBox.close()
    drawer.close()
    element('alert').hidden = true
    element('export').disabled = false
    render()
    if (input) notify(actionLabel(input.action) + '成功，已记录操作日志')
  } catch (error) {
    const region = input ? element('invalid') : element('alert')
    region.textContent = error.message.includes('Failed to fetch') || error.name === 'TimeoutError' ? '连接失败，请检查本机服务并刷新核实结果。' : error.message
    if (input && data?.target) {
      region.textContent += ' 请取消并刷新核实，勿重复提交。'
      data.writable = false
      element('export').disabled = true
      element('alert').textContent = '提交结果待核对，请刷新后再操作或导出。'
      element('mode').textContent = data.beta ? '多人内测 · 待刷新' : '测试云 · 待刷新'
      for (const control of drawer.querySelectorAll('button[data-action], #inspect, #proof input, #note')) control.disabled = true
    }
    region.hidden = false
    if (!input) {
      data = null
      confirmBox.close()
      drawer.close()
      for (const id of ['content', 'nav', 'profile', 'clock']) element(id).replaceChildren()
      element('mode').textContent = '未连接'
      element('mode').className = ''
      element('export').disabled = true
    }
  } finally {
    busy = false
    element('refresh').disabled = false
    if (submit && !data?.target) submit.disabled = false
  }
}

function navigate (next, preset = '', origin = '', category = '', search = '') {
  page = next
  filter = preset
  source = origin
  keyword = search
  kind = category
  offset = 0
  render()
  window.scrollTo(0, 0)
}

function render () {
  const demo = data.mode === 'demo'
  const nav = section => `<button data-page="${section}" ${page === section ? 'aria-current="page"' : ''}>${icon(section)}${names[section]}${['reports', 'reviews'].includes(section) && data.totals[section] ? `<em>${data.totals[section]}</em>` : ''}</button>`
  element('nav').innerHTML = `<small>工作台</small>${nav('home')}${nav('users')}${nav('needs')}<small>审核与安全</small>${nav('reviews')}${nav('reports')}${nav('audit')}`
  element('title').textContent = names[page]
  document.title = `${names[page]} · AI直谈运营后台`
  const environment = data.beta ? '多人内测' : '测试云'
  element('mode').textContent = demo ? '本机演示 · 模拟数据' : environment + ' · ' + (data.writable ? (data.target ? '单条可写' : '可写入') : '只读')
  element('mode').className = demo ? 'sample' : 'cloud'
  if (data.beta && data.revision === 0) {
    element('alert').textContent = '还没有多人内测记录。首次注册后点击刷新，无需导入双机版数据。'
    element('alert').hidden = false
  } else if (!demo && !data.deskReady) {
    element('alert').textContent = '当前数据未标记新版审核协议，仅供查看。只读核对无需新增或修改记录。'
    element('alert').hidden = false
  } else if (data.target) {
    element('alert').textContent = `${data.beta ? '多人内测' : 'B2'} · 仅允许处理记录 ${data.target}，其余记录只读。`
    const section = ['reviews', 'reports', 'needs', 'users'].find(name => data[name].some(item => item.id === data.target))
    if (section) {
      const open = document.createElement('button')
      open.className = 'link'
      open.textContent = '打开授权记录 ›'
      open.dataset.open = section
      open.dataset.id = data.target
      element('alert').append(open)
    }
    element('alert').hidden = false
  }
  element('clock').textContent = (demo ? '' : `v${data.revision} · `) + stamp(data.updated) + ' 更新'
  element('profile').innerHTML = `<div class="avatar">${escapeText(data.operator.slice(0, 1))}</div><div><strong>${escapeText(data.operator)}</strong><small>${demo ? '重启后还原演示数据' : '测试环境 · ' + (data.writable ? '允许修改' : '仅可查看')}</small></div>`
  if (page === 'home') return overview()
  const options = (keys, current) => keys.map(value => `<option value="${value}" ${current === value ? 'selected' : ''}>${escapeText(label(value, page))}</option>`).join('')
  const kinds = { users: ['client', 'provider'], needs: ['enterprise', 'small'], reports: ['complaint', 'dispute', 'privacy'], reviews: ['company', 'student', 'skill'] }[page] || []
  const statuses = data.beta && ['reviews', 'reports'].includes(page) ? ['aged', ...choices[page]] : choices[page]
  element('content').innerHTML = `<div class="panel list"><div class="toolbar"><label class="search">${icon('search')}<input id="keyword" type="search" placeholder="搜索${page === 'audit' ? '记录 ID、对象、操作或理由' : '记录 ID、名称或关键词'}" aria-label="搜索" value="${escapeText(keyword)}"></label>
    ${kinds.length ? `<select id="kind" aria-label="分类"><option value="">全部${page === 'users' ? '身份' : '类型'}</option>${options(kinds, kind)}</select>` : ''}
    ${!demo && !data.beta && ['users', 'needs'].includes(page) ? `<select id="source" aria-label="档案来源"><option value="">全部来源</option>${options(['registered', 'legacy'], source)}</select>` : ''}
    ${statuses ? `<select id="filter" aria-label="状态"><option value="">全部状态</option>${options(statuses, filter)}</select>` : ''}
    <button id="reset">重置</button></div><p class="hint">${icon('info')}${hint(page)}</p><div id="results"></div></div>`
  element('keyword').oninput = event => { keyword = event.target.value; offset = 0; results() }
  if (element('filter')) element('filter').onchange = event => { filter = event.target.value; offset = 0; results() }
  if (element('kind')) element('kind').onchange = event => { kind = event.target.value; offset = 0; results() }
  if (element('source')) element('source').onchange = event => { source = event.target.value; offset = 0; results() }
  element('reset').onclick = () => navigate(page)
  results()
}

function results () {
  const rows = data[page].filter(row => {
    if (source && row.source !== source) return false
    if (kind && (row.role || row.channel || row.type || row.category) !== kind) return false
    if (filter === 'aged') {
      if (!(row.waitHours >= 24)) return false
    } else if (filter === 'unsettled' ? !['pending', 'handling'].includes(row.status) : filter && row.status !== filter) return false
    const fields = [row.id, row.recordId, row.title, row.name, row.company, row.category, row.code, row.target, row.note, row.operator, actionLabel(row.action), row.badges, labels[row.source], row.detail]
    return fields.join(' ').toLowerCase().includes(keyword.trim().toLowerCase())
  })
  if (offset >= rows.length) offset = Math.max(0, Math.ceil(rows.length / pageSize) - 1) * pageSize
  if (filter === 'aged') rows.sort((first, second) => first.createdAt - second.createdAt)
  element('results').innerHTML = table(page, rows.slice(offset, offset + pageSize)) + `<div class="foot"><small>共 ${rows.length} 条</small><div class="row"><button id="prev" ${offset ? '' : 'disabled'}>上一页</button><span>${1 + offset / pageSize} / ${Math.max(1, Math.ceil(rows.length / pageSize))}</span><button id="next" ${offset + pageSize >= rows.length ? 'disabled' : ''}>下一页</button></div></div>`
  element('prev').onclick = () => { offset -= pageSize; results() }
  element('next').onclick = () => { offset += pageSize; results() }
}

function table (section, rows) {
  const text = value => `<span class="clip" title="${escapeText(value)}">${escapeText(value || '—')}</span>`
  const renderRow = row => {
    const time = stamp(row.createdAt) + (row.waitHours >= 24 ? `<br><small>已等待 ${row.waitHours} 小时</small>` : '')
    let fields
    if (section === 'needs') fields = [`<div class="row">${row.category === 'small' ? rowIcon('video', 'purple') : rowIcon('company', 'blue')}${text(row.title)}${row.source === 'legacy' ? '<small>联调</small>' : ''}</div>`, text(row.company), labels[row.category], text(row.budget), time]
    if (section === 'users') fields = [`<div class="row">${row.role === 'client' ? rowIcon('company', 'blue') : rowIcon('person', 'teal')}${text(row.name)}${row.source === 'legacy' ? '<small>联调</small>' : ''}</div>`, labels[row.role], text(row.badges.join('、')), time]
    if (section === 'reviews') fields = [text(row.name), text(row.category), time]
    if (section === 'reports') fields = [text(row.title), text(row.name), text(row.category), time]
    if (section === 'audit') fields = [text(row.target), text(actionLabel(row.action)), text(row.operator), time]
    const status = section === 'audit' ? row.after : row.status
    fields.push(badge(status, section))
    const todo = canHandle(row) && (data.target ? available(section, row).length > 0 : ['reviews', 'reports'].includes(section) && ['pending', 'handling'].includes(status))
    return `<tr>${fields.map(field => `<td>${field}</td>`).join('')}<td><button class="link" data-open="${section}" data-id="${escapeText(row.id)}">${todo ? '处理' : '详情'}</button></td></tr>`
  }
  return `<div class="scroll"><table><thead><tr>${[...columns[section], '操作'].map(name => `<th>${name}</th>`).join('')}</tr></thead><tbody>${rows.map(renderRow).join('')}</tbody></table></div>` + (rows.length ? '' : `<div class="empty">${icon(section)}${keyword || filter || kind ? '没有符合筛选条件的记录' : '暂无记录'}</div>`)
}

function chart () {
  const series = data.trend.slice(-period)
  const maximum = Math.max(3, ...series.flatMap(point => [point.users, point.needs]))
  const step = Math.ceil(maximum / 3)
  const xPos = index => 35 + 575 * index / (period - 1)
  const yPos = count => 194 - count * 56 / step
  const lines = [0, 1, 2, 3].map(index => `<path d="M35 ${yPos(index * step)}h575" stroke="#e6eaf1" stroke-dasharray="${index ? '4 4' : '0'}"/><text x="15" y="${yPos(index * step) + 5}">${index * step}</text>`).join('')
  function plot (metric, color) {
    const points = series.map((point, index) => `${xPos(index)} ${yPos(point[metric])}`).join(' L')
    return `<defs><linearGradient id="${metric}" x2="0" y2="1"><stop stop-color="${color}" stop-opacity=".17"/><stop offset="100%" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
      <path d="M${points} L610 194 H35Z" fill="url(#${metric})"/><path d="M${points}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>
      ${series.map((point, index) => `<circle cx="${xPos(index)}" cy="${yPos(point[metric])}" r="4" fill="white" stroke="${color}" stroke-width="2.5"/>`).join('')}`
  }
  const labels = series.map((point, index) => `<g>${period === 7 || index % 2 === 1 ? `<text x="${xPos(index)}" y="222">${point.date.slice(5).replace('-', '/')}</text>` : ''}
    <rect class="hit" x="${xPos(index) - 18}" width="36" height="208"><title>${point.date} · 注册 ${point.users} 人 · 发布 ${point.needs} 条</title></rect></g>`).join('')
  return `<svg class="plot" viewBox="0 0 642 236" role="img" aria-label="最近 ${period} 天注册用户及发布需求趋势">${lines}${plot('users', '#265ff5')}${plot('needs', '#10ac97')}${labels}</svg>`
}

function overview () {
  const totals = data.totals
  const pilot = data.pilot
  const check = data.mode === 'test' && !data.beta && pilot.profiles ? `<section class="pilot" aria-label="联调核对">
    <div class="row"><h3>联调核对</h3>
      <button class="link" data-page="users" data-source="legacy">联调档案 ${pilot.profiles}${icon('right')}</button>
      <button class="link" data-page="needs" data-source="legacy">联调需求 ${pilot.needs}${icon('right')}</button>
      <span>有消息的联调会话 ${pilot.chats}</span></div>
    <small>预置档案不代表有人登录。联调需求和涉及联调档案的会话单独计数，不计入下方指标。</small></section>` : ''
  const notes = [`企业 ${totals.companies}　人才 ${totals.providers}`, `招募中 ${totals.open}　未招募 ${totals.needs - totals.open}`, `涉及 ${totals.projects} 条需求`, '按通过验收的试做计次']
  if (data.beta) notes[0] = `共 ${totals.profiles} 份档案 · 企业 ${totals.companies} / 人才 ${totals.providers}`
  const cards = Object.entries(metricLabels()).map(([key, title], index) => `<div class="panel metric"><div class="split"><span>${title}</span>${rowIcon(key, colors[index])}</div><b>${totals[key]}</b><small>${notes[index]}</small></div>`).join('')
  const tasks = [['reviews', '待审核认证', 'pending', 'teal'], ['reports', '未结案事项', 'unsettled', 'orange']].map(([section, title, status, color]) =>
    `<button class="task" data-page="${section}" data-filter="${status}">${rowIcon(section, color)}${title}<strong>${totals[section]}</strong>${icon('right')}</button>`).join('')
  const smallWidth = totals.needs ? totals.small / totals.needs * 100 : 0
  const queue = [['reports', 'unsettled', 'complaint', '普通举报', totals.reports - totals.disputes - totals.privacy],
    ['reports', 'unsettled', 'dispute', '履约申诉', totals.disputes], ['reports', 'unsettled', 'privacy', '隐私申请', totals.privacy],
    ['users', 'restricted', '', '已限制身份', totals.restricted], ['needs', 'moderated', '', '已下架需求', totals.moderated]]
  const shortcuts = queue.map(([section, status, channel, title, count]) => `<button data-page="${section}" data-filter="${status}" data-kind="${channel}">${title}<strong>${count}</strong>${icon('right')}</button>`).join('')
  const aging = data.beta && (totals.agedReports || totals.agedReviews) ? `<section class="pilot" aria-label="积压提醒">
    <div class="row"><h3>待处理满 24 小时</h3>
      <button class="link" data-page="reviews" data-filter="aged">模拟审核 ${totals.agedReviews}${icon('right')}</button>
      <button class="link" data-page="reports" data-filter="aged">举报与申请 ${totals.agedReports}${icon('right')}</button></div>
    <small>从提交到本次刷新计算，含核实中事项。仅作内部提醒，按提交时间从早到晚查看。</small></section>` : ''
  element('content').innerHTML = `${check}${aging}<div class="metrics">${cards}</div>
    <div class="panel queue" aria-label="分项处理">${shortcuts}</div>
    <div class="middle"><div class="panel trend"><div class="split"><h2>新增趋势</h2><div class="segments">${[7, 14].map(days => `<button data-days="${days}" aria-pressed="${period === days}">近 ${days} 天</button>`).join('')}</div></div>
    <div class="legend"><span>注册用户</span><span>发布需求</span></div>${chart()}</div>
    <div class="panel tasks"><div class="split"><h2>待办事项</h2><small>共 ${totals.reviews + totals.reports} 项</small></div>${tasks}
    <div class="ratio"><h3>需求构成</h3><svg viewBox="0 0 100 2.5" preserveAspectRatio="none" aria-label="定制类型分布"><rect width="100" height="3" fill="${totals.needs ? '#265ff5' : '#e8ecf3'}"/><rect x="${100 - smallWidth}" width="${smallWidth}" height="3" fill="#10ac97"/></svg>
    <div class="split legend"><span>企业定制 ${totals.needs - totals.small}</span><span>小型定制 ${totals.small}</span></div></div></div></div>
    <div class="panel latest"><div class="split"><h2>${check ? '注册企业最新发布' : '最新发布'}</h2><button class="link" data-page="needs">全部需求 ${icon('right')}</button></div>${table('needs', data.needs.filter(need => need.source === 'registered').slice(0, 5))}</div>
    <p class="hint">${icon('info')}${data.beta ? '同一微信的双身份只计一人，企业与人才按档案计数。内测数据不代表正式运营。' : '统计仅含注册账号及其需求，待办包含联调档案。'}双方已注册且有消息的会话才计入。验收不代表付款。</p>`
}

function available (section, row) {
  if (section === 'users') return [row.status === 'restricted' ? 'release' : 'restrict']
  if (section === 'needs') return row.status === 'moderated' ? ['restore'] : ['open', 'paused'].includes(row.status) ? ['hide'] : []
  if (section === 'reviews') return row.status === 'pending' ? ['approved', 'rejected'] : row.status === 'approved' ? ['revoked'] : []
  if (section === 'reports') return row.status === 'pending' ? ['handling', 'resolved', 'dismissed'] : row.status === 'handling' ? ['resolved', 'dismissed'] : []
  return []
}

function detail (section, id) {
  const row = data[section].find(item => item.id === id)
  if (!row) return notify('记录不可用，请刷新')
  focusRecord = { section, row, revision: data.revision }
  const title = row.title || row.name || row.target
  const entries = {
    users: [['身份', labels[row.role]], ['来源', labels[row.source]], ['档案编号', row.id], ['已有认证', row.badges?.join('、') || '未认证']],
    needs: [['发布企业', row.company], ['发布来源', labels[row.source]], ['需求编号', row.code], ['定制类型', labels[row.category]], ['预算', row.budget], ['需求描述', row.description]],
    reviews: [['认证类型', row.category], ['核验说明', row.evidence || (row.status === 'pending' ? '未补充说明' : '审核后已删除')], ['审核意见', row.note || '尚无意见']],
    reports: [['举报对象', row.name], ['举报来源', row.kind === 'chat' ? '会话' : '需求'], ['问题类型', row.category], ['举报说明', row.detail], ['平台回复', row.note || '尚未回复']],
    audit: [['记录 ID', row.recordId], ['操作', actionLabel(row.action)], ['操作员', row.operator], ['变更', `${label(row.before, ['handling', 'resolved', 'dismissed'].includes(row.action) ? 'reports' : '')} → ${label(row.after)}`], ['理由', row.note]]
  }[section]
  if (section === 'reports' && row.evidence) entries.splice(4, 0, ['申诉时的履约摘要', row.evidence])
  if (section === 'reports' && row.kind === 'privacy') entries.splice(0, 4, ['申请人', row.name], ['申请来源', '隐私与协议'], ['事项', row.category], ['处理范围', '只记录回复，不执行注销或删除。不得当作违规举报处罚申请人。'])
  const related = (type, target, caption) => `<button class="link" data-open="${type}" data-id="${escapeText(target)}">${caption}${icon('right')}</button>`
  let links = section === 'reports' && row.kind !== 'privacy' ? related('users', row.subject, '查看被举报账号') + related('needs', row.needId, '查看关联需求') : ''
  if (section === 'reviews') links += related('users', row.owner, '申请人档案')
  if (section !== 'audit') links += `<button class="link" data-page="audit" data-search="${escapeText(row.id)}">查看处理记录${icon('right')}</button>`
  if (data.mode === 'test' && section !== 'audit') entries.push(['记录 ID', row.id], ['数据版本', `v${data.revision}`])
  const options = canHandle(row) ? available(section, row) : []
  const buttons = options.map(action => `<button data-action="${action}" ${action === 'approved' ? 'disabled' : ''} class="${['restrict', 'hide', 'revoked'].includes(action) ? 'danger' : action === options[0] ? 'primary' : ''}">${actionLabel(action)}</button>`).join('')
  drawer.innerHTML = `<div class="split"><h2 id="drawer-title">${names[section]} · 详情</h2><button class="close" aria-label="关闭" data-close>${icon('close')}</button></div>
    <h2 class="subject">${escapeText(title)}</h2><div class="row">${badge(row.status || row.after, section)}<small>${stamp(row.createdAt)}</small></div>
    <dl>${entries.map(([key, value]) => `<dt>${key}</dt><dd>${escapeText(value || '—')}</dd>`).join('')}</dl>
    ${options.includes('approved') && data.writable ? `<div id="proof"><button id="inspect">${data.beta ? '查看模拟材料' : '查看脱敏凭证'}</button><p role="alert" id="proof-error"></p></div>` : ''}
    <div class="row">${links}</div><p class="hint">${data.target && !canHandle(row) && section !== 'audit' ? '本条只读，不在本次授权范围内。' : hint(section)}</p>
    ${options.length && data.writable ? `<div class="actionbar"><label for="note">${section === 'reports' ? '回复提交人' : section === 'reviews' ? '给申请人的审核意见' : '内部操作理由'}</label>
      <textarea id="note" maxlength="100" placeholder="请填写 4–100 字，不包含私人信息"></textarea><div class="row">${buttons}</div></div>` : ''}`
  if (!drawer.open) drawer.showModal()
  if (element('inspect')) element('inspect').onclick = () => inspect(focusRecord)
  drawer.scrollTop = 0
}

drawer.onclose = () => {
  if (drawer.open) return
  drawer.replaceChildren()
  focusRecord = null
}

async function inspect (record) {
  element('inspect').disabled = true
  try {
    const proof = await request({ id: record.row.id }, '/api/proof')
    if (record !== focusRecord || !drawer.open) return
    const company = proof.type === 'company'
    const checks = data.beta ? ['两份均为虚构示例，无真实证照、公章和个人信息', '已核对模拟主体、账号标识与发布范围，仅用于内测'] : company ? ['已在公示系统核对企业全称、信用代码及经营状态', '已核对授权书公章、日期、账号标识，并通过独立公开渠道确认发布权限'] : ['已独立核对证明来源和有效性', '已核对材料归属及申请人身份或实际贡献']
    const documents = proof.labels.map((name, index) => `<div class="document"><b>${escapeText(name)}</b>${proof.demo ? '<p>模拟材料 · 仅演示流程，不可用于真实认证</p>' : `<img alt="${escapeText(name)}" src="data:image/jpeg;base64,${escapeText(proof.images[index])}">`}</div>`).join('')
    element('proof').innerHTML = `${data.beta ? `<p>模拟材料 · 账号标识 ${escapeText(proof.binding)}，不代表真实资质。</p>` : company ? `<p>统一社会信用代码<br><strong>${escapeText(proof.creditCode)}</strong></p><p>授权书应注明：${escapeText(proof.binding)}</p><a href="https://www.gsxt.gov.cn/" target="_blank" rel="noopener noreferrer">打开国家企业信用信息公示系统 ↗</a>` : ''}
      ${documents}<div id="proof-error" role="alert"></div><div class="checks">${checks.map((text, index) => `<label><input type="checkbox" id="check${index}">${text}</label>`).join('')}</div>`
    const images = [...element('proof').querySelectorAll('img')]
    await Promise.all(images.map(image => image.decode()))
    if (record !== focusRecord || !drawer.open) return
    record.receipt = proof.receipt
    const validate = () => { drawer.querySelector('[data-action="approved"]').disabled = !canHandle(record.row) || !element('check0').checked || !element('check1').checked }
    element('proof').onchange = validate
    validate()
  } catch (error) {
    if (record !== focusRecord || !drawer.open) return
    element('proof-error').textContent = '材料不可用或图片加载失败，请重新打开，或退回补交。'
    if (element('inspect')) element('inspect').disabled = false
  }
}

function confirmAction (action) {
  const { row, section, revision } = focusRecord
  if (!canHandle(row)) return
  const checks = action === 'approved' ? { receipt: focusRecord.receipt, sourceChecked: element('check0').checked, ownerChecked: element('check1').checked } : {}
  const note = element('note').value.trim()
  if (note.length < 4) {
    element('note').setCustomValidity('请填写至少 4 个字的理由')
    element('note').reportValidity()
    element('note').oninput = event => event.target.setCustomValidity('')
    return
  }
  const effects = { users: action === 'restrict' ? '将限制该账号发布、发信和修改资料，历史记录保留。' : '将恢复该账号的操作权限。',
    needs: action === 'hide' ? '停止公开招募，不删除历史会话。' : row.original === 'paused' ? '企业认证失效，解除后仍暂停招募。' : row.original === 'closed' ? '原发布者已撤销，解除后仍不公开。' : '将恢复原有招募状态。',
    reviews: action === 'revoked' && row.type === 'company' ? '企业需求将暂停招募，小型需求不受影响。' : '意见将向申请人展示，凭证和待审核说明将被删除。', reports: '回复将向举报人展示，不自动处罚被举报对象。' }
  if (row.kind === 'privacy') effects.reports = '回复只对申请人可见。此操作不删除资料、不注销或处罚账号。'
  if (data.beta && action === 'approved') {
    checks.betaSimulation = true
    effects.reviews = '仅开放内测企业需求试发，不代表真实认证。将删除本次模拟材料并保存处理记录。'
  }
  if (data.beta && action === 'restrict') effects.users = '限制该身份发布、发信及修改资料，并暂停同一微信的身份切换。历史记录保留。'
  if (data.beta && row.channel === 'dispute') effects.reports = '回复只对申诉人可见，不改变试做、交付或验收状态。'
  if (data.beta && ['needs', 'users'].includes(section)) effects[section] += '新版小程序会向受影响的身份提示状态，不展示内部理由。'
  const destination = data.beta ? '多人内测' : '双机联调测试环境'
  confirmBox.innerHTML = `<h2 id="confirm-title">确认${actionLabel(action)}？</h2><p>${escapeText(row.title || row.name)}</p><p>${effects[section]}</p><blockquote>${escapeText(note)}</blockquote>
    <small>${data.mode === 'demo' ? '只修改本机演示数据' : `将写入${destination} · ${escapeText(row.id)} · v${revision}`}</small><p id="invalid" role="alert" hidden></p><div class="row"><button data-close>取消</button><button class="primary" id="submit">确认${actionLabel(action)}</button></div>`
  element('submit').onclick = () => load({ action, id: row.id, note, revision, confirmed: true, ...checks })
  confirmBox.showModal()
}

function exportStats () {
  const source = data.mode === 'demo' ? '模拟数据-非真实业绩' : data.beta ? '多人内测-非正式运营' : '测试云-非正式运营'
  const summary = { ...metricLabels(), profiles: '身份档案', companies: '企业', providers: '人才', open: '招募中', small: '小型定制', reviews: '待审核认证', reports: '未结案事项', disputes: '其中履约申诉', privacy: '其中隐私申请', restricted: '已限制身份', moderated: '已下架需求' }
  const lines = [['数据来源', source], ['北京时间', new Date(data.updated + 28800000).toISOString().slice(0, 19).replace('T', ' ')],
    ['统计口径', data.beta ? '同一微信双身份只计一人；企业和人才按档案计；验收不代表付款' : '不含联调档案及其需求与会话；待办包含联调档案；验收不代表付款'],
    ...Object.entries(summary).map(([key, title]) => [title, data.totals[key]]), [], ['日期', '新增注册', '新增需求'],
    ...data.trend.map(item => [item.date, item.users, item.needs])]
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob(['\uFEFF' + lines.map(row => row.join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  link.download = `AI直谈-${source}-${data.trend.at(-1).date}.csv`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

document.addEventListener('click', event => {
  const button = event.target.closest('button')
  if (!button || busy || !data) return
  const { page, filter, days, open, id, action, close, source } = button.dataset
  if (page) {
    if (drawer.open) drawer.close()
    navigate(page, filter, source, button.dataset.kind, button.dataset.search)
  }
  if (days) { period = Number(days); overview() }
  if (open) detail(open, id)
  if (action) confirmAction(action)
  if (close !== undefined) button.closest('dialog').close()
})
for (const dialog of [drawer, confirmBox]) {
  dialog.oncancel = event => { if (busy) event.preventDefault() }
  dialog.onclick = event => {
    const box = dialog.getBoundingClientRect()
    if (!busy && event.target === dialog && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom)) dialog.close()
  }
}
element('refresh').innerHTML = icon('refresh') + '刷新'
element('refresh').onclick = () => load()
element('export').innerHTML = icon('export') + '导出统计'
element('export').onclick = exportStats
load()
