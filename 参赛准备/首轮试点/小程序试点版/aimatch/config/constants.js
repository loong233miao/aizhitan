// 所有枚举与标签集中在这里。
// 关键约定：需求、服务方、案例共用同一套标签（industry / scenes / techs / provisions），
// 双方才能按同一套词互找——企业按「做过药品标签错漏检」找人，服务方按同一套词找单。

const INDUSTRIES = [
  { value: 'business', label: '商贸与服务' },
  { value: 'print', label: '印刷包装' },
  { value: 'elec', label: '电子装配' },
  { value: 'food', label: '食品加工' },
  { value: 'textile', label: '纺织服装' },
  { value: 'precision', label: '精密制造' },
  { value: 'auto', label: '汽车零部件' },
  { value: 'logistics', label: '仓储物流' }
]

const SCENES = [
  { value: 'video', label: 'AI 视频制作' },
  { value: 'web', label: 'AI 网页制作' },
  { value: 'support', label: '智能客服试答' },
  { value: 'label_qc', label: '药品标签错漏检' },
  { value: 'print_qc', label: '印刷瑕疵检测' },
  { value: 'pcb_qc', label: 'PCB 焊点检测' },
  { value: 'seal_qc', label: '食品封口检测' },
  { value: 'fabric_qc', label: '布面瑕疵检测' },
  { value: 'doc_extract', label: '单据识别录入' },
  { value: 'quote', label: '报价与成本核算' },
  { value: 'loss', label: '车间损耗分析' },
  { value: 'payment', label: '客户回款跟踪' },
  { value: 'schedule', label: '订单排产' },
  { value: 'equip', label: '设备故障预警' },
  { value: 'stock', label: '库存预警' }
]

// 技术与系统
const TECHS = [
  { value: 'aigc_video', label: '视频生成与剪辑' },
  { value: 'web_dev', label: '网页开发' },
  { value: 'vision', label: '机器视觉' },
  { value: 'ocr', label: 'OCR' },
  { value: 'defect', label: '缺陷检测' },
  { value: 'aoi', label: 'AOI' },
  { value: 'fewshot', label: '小样本学习' },
  { value: 'optimize', label: '约束优化' },
  { value: 'timeseries', label: '时序异常检测' },
  { value: 'rag', label: 'RAG' },
  { value: 'workflow', label: '工作流自动化' },
  { value: 'rpa', label: 'RPA' },
  { value: 'mes', label: 'MES 对接' },
  { value: 'plc', label: 'PLC 对接' },
  { value: 'python', label: 'Python' },
  { value: 'django', label: 'Django' },
  { value: 'mysql', label: 'MySQL' },
  { value: 'shell', label: 'Shell' },
  { value: 'agent', label: '智能体开发' },
  { value: 'multimodal', label: '多模态算法' }
]

const FINANCING = ['未融资', '天使轮', 'A 轮', 'B 轮', 'C 轮及以上', '已上市', '无需融资']

function termGroup (key, label, options) {
  return { key, label, list: options.map(option => ({ value: option, label: option })) }
}

const TERM_GROUPS = [
  termGroup('settlement', '结算方式', ['按项目结算', '分阶段结算', '日结', '周结', '月结']),
  termGroup('experience', '经验要求', ['经验不限', '在校生可接', '应届生可接', '1年以上', '3年以上', '5年以上']),
  termGroup('education', '学历要求', ['学历不限', '大专及以上', '本科及以上', '硕士及以上', '博士']),
  termGroup('weekly', '每周投入', ['时间灵活', '1天/周', '2天/周', '3天/周', '4天/周', '5天/周', '6天/周']),
  termGroup('period', '合作周期', ['1周内', '2周', '1个月', '2个月', '3个月', '4个月', '6个月', '长期合作']),
  termGroup('mode', '合作形式', ['项目制', '兼职', '实习', '驻场'])
]

function termLabels (terms = {}) {
  return TERM_GROUPS.map(group => labelOf(group.list, terms[group.key])).filter(Boolean)
}

// 交付条件：决定这单接不接得了，比技术标签更能筛掉不合适的人
const PROVISIONS = [
  { value: 'sample', label: '可寄样品' },
  { value: 'remote', label: '可远程' },
  { value: 'onsite', label: '需到厂' },
  { value: 'data', label: '有历史数据' },
  { value: 'nda', label: '需签保密' },
  { value: 'line', label: '有现成产线' }
]

// 筛选弹层按这四组渲染，加一组只需在这里加一项
const TAG_GROUPS = [
  { key: 'industry', label: '行业', list: INDUSTRIES },
  { key: 'scenes', label: '业务场景', list: SCENES },
  { key: 'techs', label: '技术与系统', list: TECHS },
  { key: 'provisions', label: '交付条件', list: PROVISIONS }
]

/* ---------------- 其他枚举 ---------------- */

const BUDGETS = ['500 元以下', '500–999 元', '1000–2999 元', '3-8K', '8-15K', '15-30K', '20-50K', '面议']

const STARTS = ['本月启动', '2 周内启动', '1 个月内启动', '时间待定']

const DESCRIPTION_LIMIT = 2000

function budgetLabel (input) {
  if (input.negotiable === true) return '面议'
  const amounts = [input.budgetMin, input.budgetMax]
  if (!amounts.every(value => ['number', 'string'].includes(typeof value) && /^[1-9]\d{0,7}$/.test(String(value)))) return ''
  const [min, max] = amounts.map(Number)
  if (min > max) return ''
  return (min === max ? String(min) : min + '–' + max) + ' 元'
}

// 案例做到哪一步。只写「做过」不够，工厂要看有没有真的跑过样
const RESULTS = [
  { value: 'preview', label: '样稿预览' },
  { value: 'delivered', label: '已交付' },
  { value: 'algo', label: '算法验证' },
  { value: 'sample', label: '样品验证' },
  { value: 'online', label: '已上机' }
]

const ROLES = [
  { value: 'client', label: '企业方' },
  { value: 'provider', label: '服务方' }
]

const NEED_STATUS = [
  { value: 'open', label: '招募中' },
  { value: 'closed', label: '已撤销' }
]

const CATEGORIES = [
  { value: 'enterprise', label: '企业 AI 定制', hint: '业务流程改造、系统集成与长期部署' },
  { value: 'small', label: '小型 AI 定制', hint: '需求明确、按件交付的短期任务' }
]

function categoryOf (need) {
  if (labelOf(CATEGORIES, need.category)) return need.category
  return (need.scenes || []).some(scene => scene === 'video' || scene === 'web') ? 'small' : 'enterprise'
}

const NEED_FILTERS = [{ key: 'all', label: '全部' }].concat(CATEGORIES.map(item => ({ key: item.value, label: item.label })))

// 服务方顶部按技术筛，对应「我需要什么技术才接得了」
const PROVIDER_FILTERS = [{ key: 'all', label: '推荐' }]
  .concat([{ key: 'visible', label: '本周可接单' }])
  .concat(TECHS.slice(0, 8).map(t => ({ key: t.value, label: t.label })))

const PREVIEWS = {
  support: { label: '客服试答', scope: '8 个常见问题，2 个需转人工的问题', criteria: '按题核对答案和出处，资料不足时转人工' },
  video: { label: '样片', scope: '15 秒竖屏样片', criteria: '产品信息准确，字幕同步，素材经过授权' },
  web: { label: '网页预览', scope: '产品首页预览链接', criteria: '手机和电脑均可浏览，咨询按钮可点击' }
}

function previewFor (need) {
  const preset = need && need.scenes && PREVIEWS[need.scenes[0]]
  if (need && need.category && !preset) {
    return { label: '试做', scope: '说明期望交付的内容和范围', criteria: '写明如何确认交付结果符合要求' }
  }
  return preset || null
}

const AVA_COLORS = {
  blue: 'linear-gradient(135deg,#8FA6FF,#2E5BFF)',
  green: 'linear-gradient(135deg,#9AE3C4,#12A06A)',
  orange: 'linear-gradient(135deg,#FFC48F,#FF8A3D)',
  purple: 'linear-gradient(135deg,#C4B5FD,#7C3AED)',
  slate: 'linear-gradient(135deg,#94A3B8,#475569)'
}

/* ---------------- 工具 ---------------- */

function labelOf (list, value) {
  const hit = list.find(i => i.value === value)
  return hit ? hit.label : ''
}

// 批量翻译，返回标签文字数组；过滤空值，避免 wxml 里出现空白 tag
function labelsOf (list, values) {
  return (values || [])
    .map(v => labelOf(list, v))
    .filter(Boolean)
}

function avaColor (key) {
  return AVA_COLORS[key] || AVA_COLORS.blue
}

module.exports = {
  PRIVACY_VERSION: '2026-12-19.2',
  FINANCING,
  TERM_GROUPS,
  termLabels,
  budgetLabel,
  DESCRIPTION_LIMIT,
  CATEGORIES,
  categoryOf,
  previewFor,
  INDUSTRIES,
  SCENES,
  TECHS,
  PROVISIONS,
  TAG_GROUPS,
  BUDGETS,
  STARTS,
  RESULTS,
  ROLES,
  NEED_STATUS,
  NEED_FILTERS,
  PROVIDER_FILTERS,
  AVA_COLORS,
  labelOf,
  labelsOf,
  avaColor
}
