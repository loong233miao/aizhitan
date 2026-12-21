const C = require('../config/constants.js')

const RULES = [
  { terms: ['智能客服试答', '客服试答', '客服机器人', '智能客服', '售后客服', '客服'], groups: { scenes: ['support'] } },
  { terms: ['视频生成与剪辑', '视频制作', '视频剪辑', '制作视频', '短视频', '宣传片', '产品视频', '视频', '样片'], groups: { scenes: ['video'] } },
  { terms: ['网页制作', '制作网页', '网站制作', '网页开发', '官网开发', '网页设计', '网站建设', '企业官网', '建站', '落地页', '官网', '网页', '网站'], groups: { scenes: ['web'] } },
  { terms: ['商贸与服务'], groups: { industry: ['business'] } },
  { terms: ['药盒批号', '药品标签', '药品包装', '药盒', '批号', '效期', '漏印', '错印'], groups: { industry: ['print'], scenes: ['label_qc'], techs: ['ocr', 'vision', 'defect'] } },
  { terms: ['标签机', '彩盒', '包装印刷', '印刷厂', '印刷包装', '印刷', '包装', '标签'], groups: { industry: ['print'], scenes: ['print_qc'] } },
  { terms: ['PCB焊点', '焊点', 'SMT', 'PCB', '电子装配'], groups: { industry: ['elec'], scenes: ['pcb_qc'], techs: ['vision', 'aoi', 'defect'] } },
  { terms: ['食品厂', '食品', '封口', '漏气'], groups: { industry: ['food'], scenes: ['seal_qc'], techs: ['vision', 'defect'] } },
  { terms: ['纺织服装', '布面', '面料', '纺织', '服装'], groups: { industry: ['textile'], scenes: ['fabric_qc'], techs: ['vision', 'defect'] } },
  { terms: ['精密加工', '尺寸检测', '精密制造', '尺寸', '零件加工'], groups: { industry: ['precision'], techs: ['vision', 'defect'] } },
  { terms: ['汽车零部件', '汽配', '汽车件'], groups: { industry: ['auto'], techs: ['vision', 'defect'] } },
  { terms: ['送货单', '采购单', '发票识别', '单据识别', '单据', '票据', '发票'], groups: { scenes: ['doc_extract'], techs: ['ocr', 'workflow'] } },
  { terms: ['报价核算', '自动报价', '报价', '核价', '成本核算'], groups: { scenes: ['quote'], techs: ['workflow', 'rpa'] } },
  { terms: ['损耗分析', '车间损耗', '损耗', '废品率'], groups: { scenes: ['loss'], techs: ['timeseries', 'workflow'] } },
  { terms: ['催回款', '回款跟踪', '催款', '回款'], groups: { scenes: ['payment'], techs: ['workflow', 'rpa'] } },
  { terms: ['订单排产', '排产', '排单', '生产计划'], groups: { scenes: ['schedule'], techs: ['optimize', 'workflow'] } },
  { terms: ['设备预警', '故障预警', '设备故障', '停机'], groups: { scenes: ['equip'], techs: ['timeseries'] } },
  { terms: ['缺料', '库存预警', '仓库库存', '库存', '仓储', '物流'], groups: { industry: ['logistics'], scenes: ['stock'] } },
  { terms: ['计算机视觉', '机器视觉', '视觉算法', '视觉团队', 'AI视觉', '视觉检测', '工业相机', '摄像头', '相机', '图像识别'], groups: { techs: ['vision'] } },
  { terms: ['字符识别', '文字识别', '批号识别', '光学识别', 'OCR'], groups: { techs: ['ocr'] } },
  { terms: ['误检', '漏检', '表面瑕疵', '外观缺陷', '缺陷检测', '瑕疵', '缺陷'], groups: { techs: ['defect'] } },
  { terms: ['自动光学检测', 'AOI'], groups: { techs: ['aoi'] } },
  { terms: ['小样本', '样本较少', '少量样本'], groups: { techs: ['fewshot'] } },
  { terms: ['排产优化', '路径优化', '约束优化'], groups: { techs: ['optimize'] } },
  { terms: ['异常检测', '趋势预测'], groups: { techs: ['timeseries'] } },
  { terms: ['知识库问答', '企业知识库', '文档问答', 'RAG'], groups: { techs: ['rag'] } },
  { terms: ['自动化流程', '工作流', '流程自动化'], groups: { techs: ['workflow'] } },
  { terms: ['机器人流程自动化', '自动录入', 'RPA'], groups: { techs: ['rpa'] } },
  { terms: ['MES对接', '对接MES', 'MES'], groups: { techs: ['mes'] } },
  { terms: ['PLC对接', '对接PLC', 'PLC'], groups: { techs: ['plc'] } },
  { terms: ['到厂面谈', '现场实施', '现场落地', '去现场', '上门服务', '到厂', '上门', '现场', '面谈', '上机'], groups: { provisions: ['onsite'] } },
  { terms: ['远程支持', '远程开发', '远程'], groups: { provisions: ['remote'] } },
  { terms: ['寄送样品', '样品测试', '试测', '可寄样', '寄样', '样品'], groups: { provisions: ['sample'] } },
  { terms: ['历史数据', '生产数据', '业务数据'], groups: { provisions: ['data'] } },
  { terms: ['保密协议', '签NDA', '保密', 'NDA'], groups: { provisions: ['nda'] } },
  { terms: ['产线改造', '生产线', '产线'], groups: { provisions: ['line'] } }
]

const CITIES = ['南昌', '长沙', '深圳', '成都', '东莞', '苏州', '上海', '杭州', '广州', '武汉', '南京', '合肥', '郑州', '重庆', '北京', '天津']
const STOP_WORDS = ['帮我找', '我想要', '有没有', '附近的', '解决方案', '技术人员', '人员', '开发者', '人工智能', '能不能', '能够', '帮忙', '找一个', '做一个', '工人', '工程师', '算法', '团队', '工厂', '企业', '高手', '师傅', '系统', '项目', '需求', '技术', '可以', '附近', '周边', '想找', '想要', '最好', '支持', '而且', '并且', '落地', '去', '想', '需要', '帮我', '我要', '要', '找', '做过', '自动化', 'ai', '开发', '检测', '识别', '一下', '这种', '方面', '方案', '吗', '的', '了', '和', '与', '我', '能', '一个', '人']

function normalize (value) {
  return String(value || '').normalize('NFKC').toLowerCase().replace(/[\s。、,.!?;:_-]/g, '')
}

function queryInfo (query) {
  const normalized = normalize(query)
  const groups = { industry: [], scenes: [], techs: [], provisions: [], city: [] }
  const found = []
  const explicitTechs = []

  RULES.forEach(rule => {
    const matching = rule.terms.filter(term => normalized.includes(normalize(term)))
    if (!matching.length) return
    if (rule.groups.techs && !rule.groups.scenes) explicitTechs.push(...rule.groups.techs)
    matching.forEach(term => found.push(normalize(term)))
    Object.keys(rule.groups).forEach(key => {
      groups[key] = groups[key].concat(rule.groups[key])
    })
  })

  CITIES.forEach(city => {
    if (normalized.includes(city)) {
      groups.city.push(city)
      found.push(city)
    }
  })

  let residual = normalized.replace(/对接erp|erp对接/g, 'erp')
  if (groups.scenes.includes('label_qc')) {
    residual = residual.replace(/(?:漏印|少印|漏掉|少了|漏了)(?:了)?[零一二两三四五六七八九十几\d]+(?:个)?(?:数字|字符|位|码)/g, '')
  }
  if (groups.scenes.length) {
    residual = residual.replace(/我们厂|我们公司|偶尔|有时候|时不时|想先|能先|先做|先(?=试测|寄样)/g, '')
  }
  if (groups.scenes.some(scene => ['video', 'web', 'support'].includes(scene))) {
    residual = residual.replace(/制作|剪辑|生成|定制|设计|做一条|做一个|做个|做|一条|一段|一版|产品介绍|产品展示/g, '')
  }
  found.sort((a, b) => b.length - a.length).forEach(term => {
    residual = residual.split(term).join('')
  })
  STOP_WORDS.slice().sort((a, b) => b.length - a.length).forEach(term => {
    residual = residual.split(normalize(term)).join('')
  })

  if (explicitTechs.length) groups.techs = explicitTechs
  Object.keys(groups).forEach(key => {
    groups[key] = Array.from(new Set(groups[key]))
  })
  return { normalized, residual, groups, explicitTechs }
}

function textFor (record, selectText) {
  const selected = selectText(record)
  return normalize((Array.isArray(selected) ? selected : [selected]).join(' '))
}

const deliveryTechs = { web: 'web_dev', video: 'aigc_video' }
const deliveryRules = RULES.filter(rule => rule.groups.scenes?.some(scene => deliveryTechs[scene]))

function matchesScene (item, scenes) {
  if (scenes.some(scene => (item.scenes || []).includes(scene) ||
    (deliveryTechs[scene] && (item.techs || []).includes(deliveryTechs[scene])))) return true
  if (item.scenes?.length || !item.title || !scenes.some(scene => deliveryTechs[scene])) return false
  const title = normalize(item.title)
  return deliveryRules.some(rule => scenes.includes(rule.groups.scenes[0]) && rule.terms.some(term => title.includes(normalize(term))))
}

function hasTech (item, tech) {
  return (item.techs || []).includes(tech) || (['ocr', 'aoi', 'rag', 'rpa', 'plc', 'mes'].includes(tech) &&
    new RegExp(`(^|[^a-z])${tech}([^a-z]|$)`).test(normalize(item.title)))
}

function matches (record, info, selectText) {
  const groups = info.groups
  const related = [record].concat(record.cases || [], record.needs || [])
  const matching = groups.scenes.length ? related.filter(item => matchesScene(item, groups.scenes)) : []
  if (groups.scenes.length && !matching.length) return false
  const autoTagged = matching.some(item => !item.industry)
  if (!autoTagged && groups.industry.length && !groups.industry.some(value => related.some(item => item.industry === value))) return false
  // 搜「漏印」时 OCR 和视觉都可能够用。用户点名的技术才要求全部匹配。
  if (info.explicitTechs.length) {
    if (!info.explicitTechs.every(tech => related.some(item => hasTech(item, tech)))) return false
  } else if (!autoTagged && groups.techs.length && !groups.techs.some(value => related.some(item => (item.techs || []).includes(value)))) return false
  if (groups.provisions.length) {
    const provisions = record.provisions || []
    const canVisit = record.canVisit || record.onsiteMeeting
    const modeMatches = groups.provisions.every(value => value === 'onsite'
      ? canVisit || provisions.includes(value) || related.some(item => (item.provisions || []).includes(value))
      : provisions.includes(value) || related.some(item => (item.provisions || []).includes(value)))
    if (!modeMatches) return false
  }
  if (groups.city.length && !groups.city.some(city => normalize(record.city).includes(city))) return false

  const searchable = textFor(record, selectText)
  return !info.residual || searchable.includes(info.residual)
}

function score (record, query, info, selectText) {
  const searchable = textFor(record, selectText)
  let total = info.residual ? 2 : 0
  if (searchable.includes(info.normalized)) total += 12
  if (record.title && normalize(record.title).includes(info.normalized)) total += 8
  if (record.name && normalize(record.name).includes(info.normalized)) total += 8
  const related = [record].concat(record.cases || [], record.needs || [])
  Object.keys(info.groups).forEach(key => {
    const values = info.groups[key]
    if (values.length && values.some(value => key === 'city'
      ? normalize(record.city).includes(value)
      : related.some(item => item[key] === value || (item[key] || []).indexOf(value) >= 0))) total += 3
  })
  return total
}

function rank (query, records, selectText) {
  const info = queryInfo(query)
  if (!info.normalized) return records
  return records
    .filter(record => matches(record, info, selectText))
    .map((record, index) => ({ record, index, score: score(record, query, info, selectText) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(entry => entry.record)
}

function describe (query) {
  const groups = queryInfo(query).groups
  return [
    ...groups.industry.map(value => C.labelOf(C.INDUSTRIES, value)),
    ...groups.scenes.map(value => C.labelOf(C.SCENES, value)),
    ...groups.techs.map(value => C.labelOf(C.TECHS, value)),
    ...groups.provisions.map(value => C.labelOf(C.PROVISIONS, value)),
    ...groups.city
  ].filter(Boolean)
}

function leadCase (record, query, filter) {
  const cases = record.cases || []
  const { groups, explicitTechs } = queryInfo(query)
  const relevant = cases.filter(item => matchesScene(item, groups.scenes))
  const skills = explicitTechs.length ? explicitTechs : filter && filter !== 'all' ? [filter] : []
  const technical = item => skills.length && skills.every(tech => hasTech(item, tech))
  return relevant.find(technical) || relevant[0] || cases.find(technical) || cases[0] || null
}

function projectScenes (text) {
  const scenes = queryInfo(text).groups.scenes
  const deliverables = scenes.filter(scene => ['video', 'web', 'support', 'doc_extract', 'schedule'].includes(scene))
  if (deliverables.length) return deliverables
  if (scenes.includes('label_qc')) return scenes.filter(scene => scene !== 'print_qc')
  return scenes
}

function target (need) {
  const declared = need.scenes?.length ? need.scenes : projectScenes(need.title || '')
  const scenes = new Set(declared.length ? declared : projectScenes(need.desc || ''))
  const techs = new Set(need.techs || [])
  for (const scene of scenes) if (deliveryTechs[scene]) techs.add(deliveryTechs[scene])
  return { need, scenes, techs }
}

function compare (provider, { need, scenes, techs }, forClient = true) {
  if (provider.communicationPaused || need.communicationPaused || need.status === 'closed' || need.moderated || need.verificationPaused) {
    return { points: 0, leadCase: null, reason: '', check: '当前无法发起合作' }
  }
  const modes = need.provisions || []
  const overlap = (values, wanted) => Array.from(new Set(values || [])).filter(value => wanted.has(value))
  const cases = (provider.cases || []).map(item => ({ item,
    scenes: overlap(item.scenes, scenes), techs: overlap(item.techs, techs) }))
  const best = cases.map(entry => ({ ...entry, weight: (entry.scenes.length ? 10 : 0) + Math.min(4, entry.techs.length) * 2 +
    ((entry.scenes.length || entry.techs.length) && ['delivered', 'online'].includes(entry.item.result) ? 1 : 0) }))
    .sort((first, second) => second.weight - first.weight)[0]
  const leadCase = best && best.weight ? best.item : null
  const skills = overlap(Array.from(new Set(cases.reduce((all, entry) => all.concat(entry.techs), provider.techs || []))), techs)
  const relevant = leadCase || skills.length || overlap(provider.scenes, scenes).length
  const reasons = []
  const checks = []
  let points = 0
  if (leadCase) {
    reasons.push(best.scenes.length ? '有同类项目案例' : '有相关技术案例')
    points += best.scenes.length ? 14 : 4
    if (['delivered', 'online'].includes(leadCase.result)) {
      reasons.push('案例自述' + C.labelOf(C.RESULTS, leadCase.result))
      points++
    }
  } else if (overlap(provider.scenes, scenes).length) {
    reasons.push('业务方向相符')
    points += 3
  }
  if (skills.length) {
    reasons.push(C.labelsOf(C.TECHS, skills).slice(0, 3).join('、'))
    points += Math.min(3, skills.length) * 2
    if (skills.includes(provider.verifiedSkill)) {
      reasons.push(C.labelOf(C.TECHS, provider.verifiedSkill) + '已核验')
      points += 2
    }
  }
  const missing = C.labelsOf(C.TECHS, [...new Set(need.techs || [])].filter(value => !skills.includes(value)))
  if (relevant && missing.length) {
    checks.push('未标明' + missing.join('、') + '经验')
    points -= Math.min(3, missing.length)
  }
  if (modes.includes('onsite')) {
    if (provider.canVisit || (provider.provisions || []).includes('onsite')) {
      if (relevant) {
        reasons.push('可上门')
        points += 2
      }
    } else {
      checks.push('能否到厂')
      points -= 2
    }
  } else if (modes.includes('remote') && relevant) {
    if ((provider.provisions || []).includes('remote')) {
      reasons.push('可远程')
      points++
    } else checks.push('远程配合方式')
  }
  if (relevant && modes.includes('nda')) checks.push('保密协议范围')
  if (relevant && modes.includes('sample') && (provider.provisions || []).includes('sample')) {
    reasons.push('可寄样验证')
    points++
  }
  if (relevant && need.terms?.mode === '驻场') checks.push('驻场时长及地点')
  if (relevant && need.terms?.period === '1周内') {
    if (provider.visible === true) reasons.push('本周可接单')
    else {
      checks.push('本周排期')
      points--
    }
  }
  if (relevant && !need.negotiable && Number(need.budgetMax) > 0) {
    const quote = Number(provider.quote)
    if (!Number.isFinite(quote) || quote <= 0) checks.push('具体报价')
    else if (quote > Number(need.budgetMax)) {
      checks.push(`起报价超预算 ${quote - Number(need.budgetMax)} 元`)
      points -= 4
    } else {
      reasons.push('起报价未超预算')
      points++
    }
  }
  if (relevant && !forClient && need.companyVerified) {
    reasons.push('企业已核验')
    points++
  }
  const partners = forClient ? provider.partnerCount : need.companyPartners
  if (relevant && partners > 0) {
    reasons.push((forClient ? '人才' : '企业') + '有平台验收记录')
    points++
  }
  if (relevant && !leadCase) checks.push('相关案例')
  if (!relevant) checks.unshift('暂无对应技能或案例')
  return { points: relevant ? Math.max(1, points) : 0, leadCase, reason: reasons.join(' · '), check: checks.join('、') }
}

function talentMatch (provider, need) {
  return compare(provider, target(need))
}

function suggestions (items, profiles, role, keepOrder = false) {
  const client = role === 'client'
  const targets = client ? profiles.filter(need => need.status !== 'closed' && !need.moderated && !need.verificationPaused).map(target) : profiles
  const results = items.map((item, index) => {
    const project = client ? null : target(item)
    let match = null
    for (const candidate of targets) {
      const result = client ? compare(item, candidate) : compare(candidate, project, false)
      if (result.points > (match?.points || 0)) match = { ...result, title: client ? candidate.need.title : item.title }
    }
    return { item, index, match }
  })
  return keepOrder ? results : results.sort((first, second) => (second.match?.points || 0) - (first.match?.points || 0) || first.index - second.index)
}

function recommend (items, profiles) {
  return suggestions(items, profiles, 'provider').map(entry => entry.item)
}

module.exports = { rank, describe, leadCase, projectScenes, recommend, talentMatch, suggestions }
