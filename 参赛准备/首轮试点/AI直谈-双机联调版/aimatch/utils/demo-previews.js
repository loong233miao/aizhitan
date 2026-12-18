const samples = [
  { scene: 'video', tech: 'aigc_video', role: '视频制作', title: '产品介绍短视频',
    what: '把产品照片和卖点整理成竖屏宣传片，先确认样片再剪辑。', mine: '分镜、AI 辅助剪辑和字幕校对', metric: '示例：15 秒样片，确认后制作 30 秒成片', proof: '示例材料：授权说明与样片清单' },
  { scene: 'web', tech: 'web_dev', role: '网页制作', title: '产品展示网页',
    what: '为产品制作展示首页，兼顾电脑和手机访问，提供咨询入口。', mine: 'AI 辅助编写页面、移动端适配和链接测试', metric: '示例：先看首页，再核对手机显示和按钮', proof: '示例材料：首页预览和源码交付清单' }
]

function addDemoPreviews (state) {
  let changed = false
  for (const sample of samples) {
    const { scene, tech, role, title, what, mine, metric, proof } = sample
    const providerId = 'demo_' + scene
    const caseId = 'preview_' + scene
    if (state.providers.some(item => item.id === providerId)) continue
    state.cases.push({ id: caseId, provider_id: providerId, industry: 'business', scenes: [scene], techs: [tech],
      title: '演示：' + title, what, mine, metric, proof, result: 'preview' })
    state.providers.push({ id: providerId, name: role + '示例', role, org: '模拟服务方', city: '线上',
      locationVisible: false, location: null, travelKm: 0, price: '面议', color: scene === 'video' ? 'purple' : 'blue',
      initial: role[0], years: '仅供演示', exp: what, techs: [tech], scenes: [scene], provisions: ['remote'],
      cases: [caseId], tags: ['模拟案例'], tag_hl: 0, visible: false, active: '演示账号' })
    changed = true
  }
  return changed
}

module.exports = addDemoPreviews
