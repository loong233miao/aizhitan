// 小程序静态自检：页面完整性、事件绑定、数据字段、样式类名、跳转合法性
// 用法：node tools/check-miniprogram.js aimatch

const fs = require('fs')
const path = require('path')

const root = process.argv[2] || 'aimatch'
process.chdir(root)

const app = JSON.parse(fs.readFileSync('app.json', 'utf8'))
const tabs = app.tabBar.list
const errs = []
const warns = []

/* 1. 页面四件套 */
app.pages.forEach(p => {
  ;['js', 'json', 'wxml', 'wxss'].forEach(ext => {
    if (!fs.existsSync(p + '.' + ext)) errs.push('缺文件 ' + p + '.' + ext)
  })
})

/* 2. tabBar */
tabs.forEach(t => {
  if (!app.pages.includes(t.pagePath)) errs.push('tabBar 页面不在 pages: ' + t.pagePath)
  ;[t.iconPath, t.selectedIconPath].forEach(ic => {
    if (!fs.existsSync(ic)) return errs.push('缺图标 ' + ic)
    const b = fs.readFileSync(ic)
    if (b[0] !== 0x89 || b[1] !== 0x50) errs.push('不是 PNG: ' + ic)
    if (b.length > 40 * 1024) errs.push('图标超 40KB: ' + ic)
  })
})
if (tabs.length < 2 || tabs.length > 5) errs.push('tabBar 数量异常: ' + tabs.length)

/* 3. 事件绑定 → JS 方法 */
app.pages.forEach(p => {
  const wxml = fs.readFileSync(p + '.wxml', 'utf8')
  const js = fs.readFileSync(p + '.js', 'utf8') + (p === 'pages/chat/index' ? fs.readFileSync('utils/chat-media.js', 'utf8') : '')
  const re = /(?:bind|catch)[a-z:]*\s*=\s*"([A-Za-z_][A-Za-z0-9_]*)"/g
  let m
  const seen = new Set()
  while ((m = re.exec(wxml))) {
    const fn = m[1]
    if (seen.has(fn)) continue
    seen.add(fn)
    const ok = new RegExp('(^|[\\s,{])' + fn + '\\s*(\\(|:)').test(js)
    if (!ok) errs.push('未定义的处理函数: ' + p + ' -> ' + fn)
  }
})

/* 4. WXML 里不能调用方法（只支持简单表达式） */
app.pages.forEach(p => {
  const wxml = fs.readFileSync(p + '.wxml', 'utf8')
  const re = /\{\{([^}]*)\}\}/g
  let m
  while ((m = re.exec(wxml))) {
    const expr = m[1]
    if (/\.[A-Za-z_$][\w$]*\s*\(/.test(expr)) {
      errs.push('WXML 调用了方法: ' + p + ' :: ' + expr.trim())
    }
  }
})

/* 5. 跳转路径 */
app.pages.forEach(p => {
  const js = fs.readFileSync(p + '.js', 'utf8')
  const re = /(navigateTo|redirectTo|switchTab|reLaunch)\s*\(\s*\{[^}]*url:\s*'([^']+)'/g
  let m
  while ((m = re.exec(js))) {
    const api = m[1]
    const u = m[2].split('?')[0].replace(/^\//, '')
    const isTab = tabs.some(t => t.pagePath === u)
    if (!app.pages.includes(u)) errs.push('跳转目标不存在: ' + p + ' -> ' + m[2])
    if (api === 'navigateTo' && isTab) errs.push('navigateTo 不能跳 tabBar 页: ' + p + ' -> ' + u)
    if ((api === 'switchTab' || api === 'reLaunch') && !isTab && api === 'switchTab') {
      warns.push('switchTab 目标不是 tabBar 页: ' + p + ' -> ' + u)
    }
  }
})

/* 6. wxml 用到的 data 字段是否在 js 里出现 */
const KEYWORDS = ['true', 'false', 'null', 'undefined', 'item', 'index']

function rootsOf (expr) {
  // 去掉字符串字面量，再去掉属性访问（.foo），剩下的才是顶层标识符
  let s = expr.replace(/'[^']*'/g, ' ').replace(/"[^"]*"/g, ' ')
  s = s.replace(/\.[A-Za-z_$][\w$]*/g, ' ')
  return (s.match(/[A-Za-z_$][\w$]*/g) || []).filter(id => KEYWORDS.indexOf(id) < 0)
}

app.pages.forEach(p => {
  const wxml = fs.readFileSync(p + '.wxml', 'utf8')
  const js = fs.readFileSync(p + '.js', 'utf8')
  const aliases = new Set(['item', 'index', 'true', 'false', 'null', 'undefined'])
  if (js.includes('Page(live(')) {
    const source = fs.readFileSync('utils/live.js', 'utf8')
    for (const name of ['ready', 'online', 'isClient']) {
      if (source.includes(name + ':')) aliases.add(name)
    }
  }
  const reAlias = /wx:for-(?:item|index)\s*=\s*"([A-Za-z0-9_]+)"/g
  let m
  while ((m = reAlias.exec(wxml))) aliases.add(m[1])

  const re = /\{\{([^}]*)\}\}/g
  const used = new Set()
  while ((m = re.exec(wxml))) {
    rootsOf(m[1]).forEach(id => used.add(id))
  }
  used.forEach(id => {
    if (aliases.has(id)) return
    if (!new RegExp('\\b' + id + '\\b').test(js)) {
      errs.push('data 字段疑似未定义: ' + p + ' -> ' + id)
    }
  })
})

/* 7. 样式类名覆盖 */
const globalCss = fs.readFileSync('app.wxss', 'utf8')
const classesOf = css => {
  const set = new Set()
  css.replace(/\/\*[\s\S]*?\*\/|@import[^;]+;/g, '').replace(/\.([A-Za-z][\w-]*)/g, (_, c) => set.add(c))
  return set
}
const gset = classesOf(globalCss)
app.pages.forEach(p => {
  const wxml = fs.readFileSync(p + '.wxml', 'utf8')
  const css = fs.readFileSync(p + '.wxss', 'utf8')
  const pset = classesOf(css)
  const imports = new Set()
  for (const match of css.matchAll(/@import\s+["']([^"']+)["']/g)) {
    const source = fs.readFileSync(path.resolve(path.dirname(p), match[1]), 'utf8')
    classesOf(source).forEach(c => imports.add(c))
  }
  const re = /class="([^"]*)"/g
  let m
  const used = new Set()
  while ((m = re.exec(wxml))) {
    const raw = m[1]
    // 三元里的类名写在字符串字面量中，先摘出来，再清掉表达式
    const quoted = (raw.match(/'[^']*'/g) || []).map(s => s.slice(1, -1))
    raw.replace(/\{\{[^}]*\}\}/g, ' ').split(/\s+/).filter(Boolean).forEach(c => used.add(c))
    quoted.forEach(q => q.split(/\s+/).filter(Boolean).forEach(c => used.add(c)))
  }
  used.forEach(c => {
    if (!gset.has(c) && !pset.has(c) && !imports.has(c)) errs.push('样式类未定义: ' + p + ' :: .' + c)
  })
  const unused = [...pset].filter(c => !used.has(c) && !gset.has(c))
  if (unused.length) warns.push('样式类未使用: ' + p + ' :: ' + unused.join(', '))
})

console.log(errs.length ? '—— 错误 ——\n' + errs.join('\n') : '没有错误')
if (warns.length) console.log('\n—— 提示 ——\n' + warns.join('\n'))
console.log('\n页数: ' + app.pages.length + ' | tab: ' + tabs.length)
process.exit(errs.length ? 1 : 0)
