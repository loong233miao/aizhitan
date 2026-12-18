// 演示数据：同一家印刷厂把四件事分别发成独立项目，串起「发需求 → 带案例联系 → 约试测」。
// 真数据接进来之前，先把界面喂饱——空壳界面看不出问题。

const H = 60 * 60 * 1000
const D = 24 * H

function build () {
  const now = Date.now()

  /* ---------------- 企业 ---------------- */

  const companies = [
    {
      id: 'co1',
      name: '湖南金彩印刷',
      industry: 'print',
      city: '长沙',
      location: { latitude: 28.23, longitude: 112.94, source: 'demo' },
      locationVisible: true,
      onsiteMeeting: true,
      size: '100-500 人',
      intro: '做药品包装和标签，主要客户是省内几家药厂。有 6 台标签印刷机，批号、有效期靠人工抽检。',
      verified: false,
      publisher: { name: '李厂长', title: '质量负责人', initial: '李', color: 'orange' },
      active: '今天活跃',
      reply: '平均 2 小时内回复'
    },
    {
      id: 'co2',
      name: '深圳精一电子',
      industry: 'elec',
      city: '深圳',
      location: { latitude: 22.54, longitude: 114.06, source: 'demo' },
      locationVisible: true,
      onsiteMeeting: true,
      size: '500 人以上',
      intro: '消费电子代工，SMT 产线 8 条，焊点复检目前两班倒 6 个人工位。',
      verified: false,
      publisher: { name: '黄主管', title: '工艺工程师', initial: '黄', color: 'blue' },
      active: '今天活跃',
      reply: '平均 4 小时内回复'
    },
    {
      id: 'co3',
      name: '成都味源食品',
      industry: 'food',
      city: '成都',
      location: { latitude: 30.57, longitude: 104.07, source: 'demo' },
      locationVisible: true,
      onsiteMeeting: true,
      size: '100-500 人',
      intro: '复合调味料，袋装线 4 条，封口不良靠质检员逐袋翻看。',
      verified: false,
      publisher: { name: '吴主管', title: '生产经理', initial: '吴', color: 'green' },
      active: '昨天活跃',
      reply: '平均 1 天内回复'
    },
    {
      id: 'co4',
      name: '东莞永盛彩印',
      industry: 'print',
      city: '东莞',
      location: { latitude: 23.02, longitude: 113.75, source: 'demo' },
      locationVisible: true,
      onsiteMeeting: true,
      size: '50-100 人',
      intro: '彩盒与说明书印刷，客户以电子和日化为主，错字返工一年有五六次。',
      verified: false,
      publisher: { name: '陈经理', title: '生产总监', initial: '陈', color: 'slate' },
      active: '3 天前活跃',
      reply: '平均 1 天内回复'
    },
    {
      id: 'co5',
      name: '苏州恒驰精密',
      industry: 'precision',
      city: '苏州',
      location: { latitude: 31.30, longitude: 120.59, source: 'demo' },
      locationVisible: true,
      onsiteMeeting: true,
      size: '100-500 人',
      intro: '精密结构件加工，尺寸全检靠抽检加人工复测。',
      verified: false,
      publisher: { name: '周厂长', title: '生产负责人', initial: '周', color: 'purple' },
      active: '今天活跃',
      reply: '平均 3 小时内回复'
    }
  ]

  /* ---------------- 需求：一家厂四条，各自独立 ---------------- */

  const needs = [
    {
      id: 'n1',
      code: 'JC-2601-01',
      title: '药品标签批号错印漏印，先做样品试测',
      budget: '8-15K',
      industry: 'print',
      scenes: ['label_qc'],
      techs: ['vision', 'ocr', 'defect'],
      provisions: ['sample', 'onsite'],
      company_id: 'co1',
      company: '湖南金彩印刷',
      company_size: '100-500 人',
      city: '长沙',
      duration: '3–4 周',
      start: '本月启动',
      desc: '标签上的批号、有效期是喷码打的，现在两个质检员逐张看，一班下来眼睛就花了，上个月漏出去一批，客户退货，赔了三万多。\n\n想先寄 300 张样品做试测，看漏检和误检能压到多少，再决定上不上设备。缺陷主要是错印、漏印、字符模糊三类，其中漏印最难看出来。',
      provides: [
        { k: '试测样品', v: '300 张，含 26 张已知缺陷' },
        { k: '现有设备', v: '6 台标签机，线速 60 米/分' },
        { k: '交付方式', v: '先出样品结果，定下来再到厂调试' },
        { k: '验收标准', v: '分别统计漏检、误检数量，附复核图' }
      ],
      publisher: { name: '李厂长', title: '质量负责人', initial: '李', color: 'orange', active: '今天活跃', reply: '平均 2 小时内回复' },
      is_mine: true,
      status: 'open',
      created_at: now - 5 * H
    },
    {
      id: 'n2',
      code: 'JC-2601-02',
      title: '报价与成本核算自动化，接 ERP',
      budget: '面议',
      industry: 'print',
      scenes: ['quote'],
      techs: ['rpa', 'mes', 'workflow'],
      provisions: ['data', 'remote'],
      company_id: 'co1',
      company: '湖南金彩印刷',
      company_size: '100-500 人',
      city: '长沙',
      duration: '待评估',
      start: '时间待定',
      desc: '业务员报一个价，要翻纸价、版费、工艺费和上次同类单的历史价，一单要 40 分钟，经常报错。\n\n想把报价单自动算出来，历史单在 ERP 里，近三年的数据能导。这条排在质检之后做，先看看有没有人做过印刷行业的报价模型。',
      provides: [
        { k: '历史数据', v: '近 3 年报价单与成本明细' },
        { k: '现有系统', v: '某国产 ERP，可开接口' },
        { k: '交付方式', v: '远程为主，关键节点到厂' },
        { k: '验收标准', v: '与老业务员报价偏差 ≤ 5%' }
      ],
      publisher: { name: '李厂长', title: '质量负责人', initial: '李', color: 'orange', active: '今天活跃', reply: '平均 2 小时内回复' },
      is_mine: true,
      status: 'open',
      created_at: now - 1 * D
    },
    {
      id: 'n3',
      code: 'JC-2601-03',
      title: '客户回款跟踪，逾期自动提醒',
      budget: '3-8K',
      industry: 'print',
      scenes: ['payment'],
      techs: ['workflow', 'rpa'],
      provisions: ['data', 'remote'],
      company_id: 'co1',
      company: '湖南金彩印刷',
      company_size: '100-500 人',
      city: '长沙',
      duration: '2 周',
      start: '1 个月内启动',
      desc: '应收账款靠财务每周手工做表，逾期了才发现。想在发货后按账期自动跟进，逾期前 7 天提醒业务员。',
      provides: [
        { k: '历史数据', v: '近 2 年应收台账（Excel）' },
        { k: '交付方式', v: '远程' },
        { k: '验收标准', v: '不漏单、提醒时间准确' }
      ],
      publisher: { name: '李厂长', title: '质量负责人', initial: '李', color: 'orange', active: '今天活跃', reply: '平均 2 小时内回复' },
      is_mine: true,
      status: 'open',
      created_at: now - 3 * D
    },
    {
      id: 'n4',
      code: 'JC-2601-04',
      title: '车间损耗分析，找出超耗机台',
      budget: '8-15K',
      industry: 'print',
      scenes: ['loss'],
      techs: ['timeseries', 'workflow'],
      provisions: ['data', 'remote'],
      company_id: 'co1',
      company: '湖南金彩印刷',
      company_size: '100-500 人',
      city: '长沙',
      duration: '3 周',
      start: '时间待定',
      desc: '纸张损耗每月 3.2%，同行能到 2.5%。现在只知道总数，不知道是哪个机台、哪类单造成的。想按机台、班组、活件类型拆开看。',
      provides: [
        { k: '历史数据', v: '近 1 年领料与产量记录' },
        { k: '交付方式', v: '远程，出在线看板' },
        { k: '验收标准', v: '与财务月报口径一致' }
      ],
      publisher: { name: '李厂长', title: '质量负责人', initial: '李', color: 'orange', active: '今天活跃', reply: '平均 2 小时内回复' },
      is_mine: true,
      status: 'open',
      created_at: now - 4 * D
    },
    {
      id: 'n5',
      code: 'SZ-2601-07',
      title: 'SMT 焊点 AOI 复检，降低误报',
      budget: '15-30K',
      industry: 'elec',
      scenes: ['pcb_qc'],
      techs: ['aoi', 'vision', 'defect'],
      provisions: ['sample', 'line'],
      company_id: 'co2',
      company: '深圳精一电子',
      company_size: '500 人以上',
      city: '深圳',
      duration: '4–6 周',
      start: '本月启动',
      desc: '现有 AOI 误报太多，一天 800 多条报警，真正的不良不到 5%，复检工位整天在看假点。\n\n想让误报降下来，保留原有 AOI 只做二次判定。样品图已经整理了一批。',
      provides: [
        { k: '试测样品', v: '1200 张 AOI 截图，含标注' },
        { k: '现有设备', v: '某品牌 AOI，可导出图片' },
        { k: '交付方式', v: '先远程验证，再到线试跑' },
        { k: '验收标准', v: '误报率下降 60%，漏检不上升' }
      ],
      publisher: { name: '黄主管', title: '工艺工程师', initial: '黄', color: 'blue', active: '今天活跃', reply: '平均 4 小时内回复' },
      is_mine: false,
      status: 'open',
      created_at: now - 8 * H
    },
    {
      id: 'n6',
      code: 'CD-2601-03',
      title: '袋装封口不良视觉检测',
      budget: '8-15K',
      industry: 'food',
      scenes: ['seal_qc'],
      techs: ['vision', 'defect'],
      provisions: ['sample', 'onsite'],
      company_id: 'co3',
      company: '成都味源食品',
      company_size: '100-500 人',
      city: '成都',
      duration: '4 周',
      start: '2 周内启动',
      desc: '封口夹料、虚封两类不良，质检员逐袋翻看，一天两万袋看不过来。想在线检测并联动剔除。',
      provides: [
        { k: '试测样品', v: '500 袋，含 40 袋不良' },
        { k: '现有设备', v: '4 条袋装线，无视觉' },
        { k: '交付方式', v: '需到厂安装' },
        { k: '验收标准', v: '漏检 ≤ 1%，误检 ≤ 3%' }
      ],
      publisher: { name: '吴主管', title: '生产经理', initial: '吴', color: 'green', active: '昨天活跃', reply: '平均 1 天内回复' },
      is_mine: false,
      status: 'open',
      created_at: now - 1 * D - 4 * H
    },
    {
      id: 'n7',
      code: 'DG-2512-11',
      title: '说明书印刷错字检测，返工成本高',
      budget: '3-8K',
      industry: 'print',
      scenes: ['print_qc'],
      techs: ['ocr', 'vision'],
      provisions: ['sample', 'remote'],
      company_id: 'co4',
      company: '东莞永盛彩印',
      company_size: '50-100 人',
      city: '东莞',
      duration: '2–3 周',
      start: '1 个月内启动',
      desc: '说明书版式多、字小，错字和漏行靠人核对，一年返工五六次，每次赔几千。想在上机前比对电子稿和印张。',
      provides: [
        { k: '试测样品', v: '200 张印张 + 对应 PDF' },
        { k: '交付方式', v: '远程' },
        { k: '验收标准', v: '错字漏检 ≤ 0，误报可人工复核' }
      ],
      publisher: { name: '陈经理', title: '生产总监', initial: '陈', color: 'slate', active: '3 天前活跃', reply: '平均 1 天内回复' },
      is_mine: false,
      status: 'closed',
      closed_at: now - 6 * H,
      created_at: now - 6 * D
    }
  ]

  /* ---------------- 服务方案例：写着做到哪一步 ---------------- */

  const cases = [
    {
      id: 'ca1',
      provider_id: 'p1',
      title: '药盒喷码批号核对',
      industry: 'print',
      scenes: ['label_qc'],
      techs: ['vision', 'ocr', 'defect'],
      what: '给一家药包厂做喷码字符核对，错印、漏印、模糊三类一起判',
      mine: '算法和小样本训练全是我做的，现场采图是厂里配合',
      result: 'sample',
      proof: '可提供脱敏测试报告与判定样例图',
      metric: '演示样本 300 张，26 张缺陷中漏检 1 张，274 张正常中误检 3 张'
    },
    {
      id: 'ca2',
      provider_id: 'p1',
      title: '标签字符 OCR 复核',
      industry: 'print',
      scenes: ['label_qc', 'print_qc'],
      techs: ['ocr', 'vision'],
      what: '标签文字与工单比对，查错字和漏行',
      mine: 'OCR 选型与后处理规则',
      result: 'algo',
      proof: '可现场演示比对结果',
      metric: '字符准确率 99.2%'
    },
    {
      id: 'ca3',
      provider_id: 'p2',
      title: '标签机在线质检改造',
      industry: 'print',
      scenes: ['label_qc', 'print_qc'],
      techs: ['vision', 'defect', 'plc'],
      what: '在标签机上装相机和剔除机构，实现在线检测并联动停机',
      mine: '相机光源选型、控制柜、PLC 对接与现场调试',
      result: 'online',
      proof: '有现场视频，可安排到已交付厂参观',
      metric: '线速 80 米/分下漏检 0.05%'
    },
    {
      id: 'ca4',
      provider_id: 'p3',
      title: '采购单与送货单自动核对',
      industry: 'logistics',
      scenes: ['doc_extract'],
      techs: ['ocr', 'workflow'],
      what: '把供应商送货单和采购单逐条比对，差异标出来',
      mine: '单据解析与差异规则',
      result: 'online',
      proof: '可演示脱敏单据',
      metric: '日均处理 600 单，差异召回 97%'
    },
    {
      id: 'ca5',
      provider_id: 'p4',
      title: '印刷报价核算自动化',
      industry: 'print',
      scenes: ['quote', 'payment'],
      techs: ['rpa', 'mes', 'workflow'],
      what: '按纸价、版费、工艺参数自动生成报价单，并对接 ERP 取历史价',
      mine: '全流程开发与 ERP 接口',
      result: 'online',
      proof: '可演示报价单生成过程',
      metric: '单张报价从 40 分钟到 3 分钟'
    },
    {
      id: 'ca6',
      provider_id: 'p5',
      title: '车间损耗归因看板',
      industry: 'print',
      scenes: ['loss', 'stock'],
      techs: ['timeseries', 'workflow'],
      what: '按机台、班组、活件拆损耗，定位超耗来源',
      mine: '数据建模与看板',
      result: 'sample',
      proof: '可提供脱敏看板截图',
      metric: '帮客户把损耗从 3.4% 降到 2.7%'
    },
    {
      id: 'ca7',
      provider_id: 'p6',
      title: '药包标签小样本缺陷检测',
      industry: 'print',
      scenes: ['label_qc'],
      techs: ['vision', 'fewshot', 'defect'],
      what: '在只有 200 张标注样本的条件下做缺陷检测，验证可行性',
      mine: '实验室出算法与测试报告，不接现场施工',
      result: 'algo',
      proof: '可出测试报告，可寄样试测',
      metric: '小样本条件下漏检 0.3%'
    }
  ]

  /* ---------------- 服务方 ---------------- */

  const providers = [
    {
      id: 'p1',
      name: '张明',
      role: '视觉算法工程师',
      org: '个人',
      city: '长沙',
      location: { latitude: 28.23, longitude: 112.94, source: 'demo' },
      locationVisible: true,
      travelKm: 30,
      price: '6K 起',
      color: 'blue',
      initial: '张',
      years: '6 年',
      exp: '做过 3 个印刷包装质检项目，能出样品试测报告',
      techs: ['vision', 'ocr', 'defect', 'fewshot'],
      scenes: ['label_qc', 'print_qc'],
      provisions: ['sample', 'remote', 'onsite'],
      cases: ['ca1', 'ca2'],
      tags: ['本周可接 2 单'],
      tag_hl: 0,
      visible: true,
      active: '刚刚活跃'
    },
    {
      id: 'p2',
      name: '陈工',
      role: '视觉集成',
      org: '恒曦智能 · 区域集成商',
      city: '长沙',
      location: { latitude: 28.22, longitude: 112.96, source: 'demo' },
      locationVisible: true,
      travelKm: 100,
      price: '30K 起',
      color: 'slate',
      initial: '陈',
      years: '11 年',
      exp: '2 条标签机在线改造，含相机、光源、剔除机构与现场调试',
      techs: ['vision', 'defect', 'plc'],
      scenes: ['label_qc', 'print_qc'],
      provisions: ['onsite', 'line'],
      cases: ['ca3'],
      tags: ['需现场评估'],
      tag_hl: -1,
      visible: false,
      active: '2 小时前活跃'
    },
    {
      id: 'p3',
      name: '李静',
      role: 'OCR / 文档',
      org: '个人',
      city: '深圳',
      location: { latitude: 22.55, longitude: 114.05, source: 'demo' },
      locationVisible: true,
      travelKm: 10,
      price: '8K 起',
      color: 'green',
      initial: '李',
      years: '5 年',
      exp: '4 个单据识别项目，做过 200 万条单据的字段抽取',
      techs: ['ocr', 'rag', 'workflow'],
      scenes: ['doc_extract', 'stock'],
      provisions: ['remote', 'data'],
      cases: ['ca4'],
      tags: ['本周可接 1 单'],
      tag_hl: 0,
      visible: true,
      active: '今天活跃'
    },
    {
      id: 'p4',
      name: '王强',
      role: '全栈 + ERP',
      org: '个人',
      city: '东莞',
      location: { latitude: 23.03, longitude: 113.76, source: 'demo' },
      locationVisible: true,
      travelKm: 50,
      price: '12K 起',
      color: 'orange',
      initial: '王',
      years: '8 年',
      exp: '印刷厂报价与回款系统各做过一套，能对接国产 ERP',
      techs: ['rpa', 'mes', 'workflow'],
      scenes: ['quote', 'payment'],
      provisions: ['data', 'remote'],
      cases: ['ca5'],
      tags: ['可接单'],
      tag_hl: 0,
      visible: true,
      active: '今天活跃'
    },
    {
      id: 'p5',
      name: '赵敏',
      role: '数据分析',
      org: '个人',
      city: '苏州',
      location: { latitude: 31.30, longitude: 120.59, source: 'demo' },
      locationVisible: true,
      travelKm: 30,
      price: '4K 起',
      color: 'purple',
      initial: '赵',
      years: '4 年',
      exp: '5 个制造业报表项目，损耗归因做过 3 次',
      techs: ['timeseries', 'workflow'],
      scenes: ['loss', 'stock'],
      provisions: ['data', 'remote'],
      cases: ['ca6'],
      tags: ['本周可接 3 单'],
      tag_hl: 0,
      visible: true,
      active: '昨天活跃'
    },
    {
      id: 'p6',
      name: '星禾视觉实验室',
      role: '高校实验室',
      org: '高校实验室',
      city: '南昌',
      location: { latitude: 28.68, longitude: 115.86, source: 'demo' },
      locationVisible: true,
      travelKm: 0,
      price: '3K 起',
      color: 'green',
      initial: '星',
      years: '—',
      exp: '只接样品测试与算法验证，不做现场施工与整线改造',
      techs: ['vision', 'fewshot', 'defect'],
      scenes: ['label_qc', 'print_qc', 'pcb_qc'],
      provisions: ['sample'],
      cases: ['ca7'],
      tags: ['可寄样试测'],
      tag_hl: 0,
      visible: true,
      active: '今天活跃'
    }
  ]

  /* ---------------- 会话：里面有案例卡和试测卡 ---------------- */

  const convs = [
    {
      id: 'c1',
      need_id: 'n1',
      provider_id: 'p1',
      as_client: true,
      stage: 'sample',
      unread: 1,
      counterpart: { name: '张明', role: '视觉算法工程师', initial: '张', color: 'blue', active: '刚刚活跃' },
      updated_at: now - 20 * 60 * 1000,
      messages: [
        {
          id: 1,
          mine: false,
          kind: 'case',
          text: '看到您在找批号错漏印的检测，我做过一个很接近的',
          payload: { case_id: 'ca1', note: '这套的难点和您说的一样：漏印最难看出来。300 张足够判断可行性了。' },
          ts: now - 3 * H
        },
        { id: 2, mine: true, kind: 'text', text: '漏印那类你们怎么处理的？我们质检员最容易漏的就是这个', ts: now - 2.6 * H },
        { id: 3, mine: false, kind: 'text', text: '不是单帧判断，是连续几帧比对字符区域，喷码缺失会整片没有，比逐字识别稳。误检主要来自标签反光', ts: now - 2.2 * H },
        {
          id: 4,
          mine: true,
          kind: 'trial',
          text: '那先寄样品试一次',
          payload: { samples: '300 张', date: '12 月 10 日', criteria: '分别统计漏检、误检数量，附复核图', status: 'confirmed' },
          ts: now - 1 * H
        },
        { id: 5, mine: false, kind: 'text', text: '收到，试测报告 3 个工作日出，含误检样例图', ts: now - 20 * 60 * 1000 }
      ]
    },
    {
      id: 'c2',
      need_id: 'n1',
      provider_id: 'p6',
      as_client: true,
      stage: 'talking',
      unread: 1,
      counterpart: { name: '星禾视觉实验室', role: '高校实验室', initial: '星', color: 'green', active: '今天活跃' },
      updated_at: now - 4 * H,
      messages: [
        {
          id: 1,
          mine: false,
          kind: 'case',
          text: '我们只做样品测试，不做现场施工，如果只是想先看能不能做，这个我们合适',
          payload: { case_id: 'ca7', note: '200 张标注样本就能出结论，费用 3000 起。' },
          ts: now - 4 * H
        }
      ]
    },
    {
      id: 'c3',
      need_id: 'n4',
      provider_id: 'p5',
      as_client: true,
      stage: 'talking',
      unread: 0,
      counterpart: { name: '赵敏', role: '数据分析', initial: '赵', color: 'purple', active: '昨天活跃' },
      updated_at: now - 1 * D - 2 * H,
      messages: [
        { id: 1, mine: true, kind: 'text', text: '损耗那条需求，我们只有领料和产量的月表，够做吗', ts: now - 1 * D - 3 * H },
        { id: 2, mine: false, kind: 'text', text: '月表只能看趋势，定位机台要日表或班次表。有这个我两周能出看板', ts: now - 1 * D - 2 * H }
      ]
    }
  ]

  const me = {
    id: 'u_me',
    role: 'client',
    name: '李厂长',
    title: '质量负责人',
    company_id: 'co1',
    company: '湖南金彩印刷',
    provider_id: 'p1',
    color: 'orange',
    initial: '李'
  }

  return { version: 2, me, companies, needs, providers, cases, convs, favorites: [] }
}

module.exports = { build }
