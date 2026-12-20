const prompt = `<view wx:if="{{missingBasics}}" class="profile-tip" bindtap="onProfile" aria-role="button" hover-class="pressed">
      <view><view class="profile-tip-title">{{isClient ? '发布需求前，请先完善企业资料' : '完善简历，让更多企业看见你'}}</view>
        <view class="profile-tip-note">{{isClient ? '还需填写：' : '补齐后才会推荐给企业。还缺：'}}{{missingBasics}}</view></view>
      <text>去完善 ›</text>
    </view>`

const tipStyle = `
.profile-tip { margin: 16rpx 24rpx 22rpx; padding: 22rpx 24rpx; display: flex; align-items: center; gap: 20rpx; border-radius: 22rpx; background: #e2f5ef; color: #075950; }
.profile-tip > view { flex: 1; min-width: 0; }
.profile-tip-title { font-size: 30rpx; font-weight: 600; line-height: 1.45; }
.profile-tip-note { margin-top: 6rpx; font-size: 26rpx; color: #39615f; line-height: 1.55; }
.profile-tip > text { flex: none; font-size: 27rpx; font-weight: 600; color: #006d64; }
`

function clientChanges (file, change) {
  if (file === 'aimatch/utils/backend.js') {
    change("  if (action === 'clearPrivate') nearbyOrigin = null", `  if (action === 'switchRole' || action === 'clearPrivate') nearbyOrigin = null
  if (action === 'sync' && view?.me && result.view?.me && view.me.id !== result.view.me.id) {
    nearbyOrigin = null
    view = null
    wx.reLaunch({ url: '/pages/welcome/index' })
    throw new Error('身份已更新，正在重新加载')
  }`)
    change('async function execute (action, data = {}) {', `async function execute (action, data = {}) {
  const owner = view?.me?.id`)
    change("      if (!view) throw new Error('请先连接云环境')", `      if (!view) throw new Error('请先连接云环境')
      if (owner !== view.me?.id) throw new Error('身份已切换，请重试')`)
  }
  if (file === 'aimatch/utils/store.js') {
    change("verified ? '企业认证通过'", "verified ? '企业认证 · 内测模拟'")
    change("title: '重新发布需要企业认证', content: '请先完成企业主体和发布权限核验。', confirmText: '去认证'", `title: '重新发布需要模拟审核', content: getMe().reviewEnabled ? '请先完成内测企业模拟审核。' : '暂未开放新申请。小型 AI 定制不受影响。', confirmText: '查看说明'`)
    change('let list = read().providers.slice()', `let list = read().providers.filter(person => person.recommendable !== false && require('./basics.js').ready('provider', person))`)
    change("    if (!closing && need.category === 'enterprise'", `    if (!closing) {
      const gaps = require('./basics.js').missing('client', getCompany(getMe().company_id))
      if (gaps.length) return wx.showModal({ title: '重新发布前，请完善企业资料', content: '还缺：' + gaps.join('、'), confirmText: '去完善',
        success: result => { if (result.confirm) wx.navigateTo({ url: '/pages/me/company/index' }) } })
    }
    if (!closing && need.category === 'enterprise'`)
  }
  if (file === 'aimatch/pages/welcome/index.js') {
    change("    this.connect(query.register !== '1')", `    if (['client', 'provider'].includes(query.create)) {
      const me = store.getMe()
      if (!me?.canSwitch || me.hasOtherRole || me.role === query.create) return wx.navigateBack()
      this.owner = me.id
      this.setData({ creating: true, screen: 'register', role: query.create, clientSelected: query.create === 'client' })
      return
    }
    this.connect(query.register !== '1')`)
    change('  onRetry () {', `  onCancel () {
    if (!this.data.submitting) wx.navigateBack()
  },

  onRetry () {`)
    change('  enter () {', `  enter () {
    if (this.owner) return require('../../utils/role-switch.js').enterHome()`)
    change("    const result = await store.execute('register', { role, name, direction: client ? '' : direction.trim(), accepted, policy: PRIVACY_VERSION })", `    const input = { role, name, direction: client ? '' : direction.trim(), accepted, policy: PRIVACY_VERSION }
    const result = this.owner ? await store.execute('switchRole', { ...input, owner: this.owner, confirm: true, existing: false }) : await store.execute('register', input)`)
  }
  if (file === 'aimatch/pages/welcome/index.wxml') {
    change('你想来这里做什么？', "{{creating ? (clientSelected ? '创建企业身份' : '创建求职身份') : '你想来这里做什么？'}}")
    change('先选一个身份，之后可在「我的」切换。企业资料与求职简历分开保存。', "{{creating ? '首次切换需要填写新身份。原身份的资料和消息会保留，可随时切回。' : '先选一个身份，之后可在「我的」切换。企业资料与求职简历分开保存。'}}")
    change('<view class="roles">', '<view wx:if="{{!creating}}" class="roles">')
    change('<view class="profile-form">', `<view class="join-tip">{{clientSelected ? '发布前须填写企业名称、所在城市和企业简介。企业级需求另需通过内测模拟审核。' : '补齐昵称、所在城市、期望方向和至少一项专业技能后，才会推荐给企业。'}}</view>
    <view class="profile-form">`)
    change("submitting ? '正在注册' : role === 'client'", "submitting ? '正在保存' : creating ? '创建并切换身份' : role === 'client'")
    change('  </block>\n</view>\n<view wx:else class="connection">', `    <button wx:if="{{creating}}" class="cancel-switch" disabled="{{submitting}}" bindtap="onCancel">取消，保留当前身份</button>
  </block>
</view>
<view wx:else class="connection">`)
  }
  if (file === 'aimatch/pages/welcome/index.wxss') change(/$/, `
.join-tip { margin: 24rpx 0; font-size: 27rpx; color: #006960; line-height: 1.6; }
.join .cancel-switch { background: transparent; color: #435868; font-size: 29rpx; margin: 16rpx auto; }
.cancel-switch::after { border: none; }
`)
  if (file === 'aimatch/pages/me/index.js') {
    change('    uploading: false,', '    uploading: false, switching: false,')
    change('      meBg: C.avaColor(me.color),', `      missingBasics: require('../../utils/basics.js').missing(me.role, profile).join('、'),
      meBg: C.avaColor(me.color),`)
    change('  onProfile () {', `  onSwitchIdentity () {
    return require('../../utils/role-switch.js').switchRole(this)
  },

  onProfile () {`)
    change('先发布需求，再从', '先填写企业名称、所在城市和简介，再发布需求。从')
    change('点击「在线简历」填写方向与技能，通过「添加案例」补充项目经历。', '点「在线简历」补齐昵称、所在城市、期望方向和专业技能后，才会推荐给企业。')
  }
  if (file === 'aimatch/pages/me/index.wxml') {
    change('<view class="identity">', `<view class="role-line"><text>当前身份 · {{roleLabel}}</text>
      <button class="switch-button" bindtap="onSwitchIdentity" disabled="{{uploading || switching}}" loading="{{switching}}">⇄  切换到{{isClient ? '求职者' : '企业方'}}</button>
    </view>
    <view class="identity">`)
    change('disabled="{{!online || uploading}}"', 'disabled="{{!online || uploading || switching}}"')
    change('<view class="grid quick">', prompt + '\n    <view class="grid quick">')
    change(/<navigator class="pref-row" hover-class="pressed" url="\/pages\/pipeline\/index">\n[^\n]+/, `<navigator wx:if="{{!isClient}}" class="pref-row" hover-class="pressed" url="/pages/pipeline/index">
      <image src="/assets/me/target.svg"/><view class="pref-main">我的项目<view class="pref-hint">感兴趣、已沟通、合作中和已结束</view></view>`)
  }
  if (file === 'aimatch/pages/me/index.wxss') change(/$/, `
.role-line { display: flex; align-items: center; justify-content: space-between; padding: 12rpx 32rpx 8rpx; color: #345b5a; font-size: 27rpx; }
.role-line .switch-button { margin: 0; width: auto; padding: 0 24rpx; font-size: 28rpx; font-weight: 600; color: #026961; line-height: 76rpx; background: #fff; border-radius: 40rpx; }
.switch-button::after { border: none; }
${tipStyle}.hero .profile-tip { background: rgba(255,255,255,.82); }
`)
  if (file === 'aimatch/pages/needs/list/index.js') {
    change('    const role = store.getMe().role', `    const me = store.getMe()
    const role = me.role
    const profile = this.data.isClient ? store.getCompany(me.company_id) : store.getProvider(me.provider_id)
    this.setData({ missingBasics: require('../../../utils/basics.js').missing(role, profile).join('、') })`)
    change('  onResume () {', `  onProfile () {
    if (this.data.isClient) wx.navigateTo({ url: '/pages/me/company/index' })
    else this.onResume()
  },

  onResume () {`)
  }
  if (file === 'aimatch/pages/needs/list/index.wxml') change('<view class="chips"', prompt + '\n  <view class="chips"')
  if (file === 'aimatch/pages/providers/list/index.wxml') change('<view wx:if="{{projects.length > 1}}"', prompt + '\n  <view wx:if="{{projects.length > 1}}"')
  if (file === 'aimatch/pages/needs/list/index.wxss') change(/$/, tipStyle + '.pressed { opacity: .7; }\n')
  if (file === 'aimatch/pages/me/company/index.js') change('请更新 aimatch 云函数', '请更新 aimatchBeta 云函数')
  if (file === 'aimatch/pages/me/company/index.wxml') {
    change("verified ? '已认证'", "verified ? '内测模拟通过'")
    change('<view class="form">', `<view class="form">
  <view class="basics-intro">发布或重新发布需求前，请填好企业名称、所在城市和企业简介。小型 AI 定制免认证，企业级需求还需通过内测模拟审核。</view>`)
    change('>公司名称</view>', '>企业名称 · 发布必填</view>')
    change('>城市</view>', '>所在城市 · 发布必填</view>')
    change('>企业简介</view>', '>企业简介 · 发布必填</view>')
  }
  if (file === 'aimatch/pages/me/trust/index.js') {
    change('    if (this.owner !== owner) this.closeEditor()', `    if (this.owner !== owner || !me.reviewEnabled) this.closeEditor()
    this.setData({ missingBasics: client ? require('../../../utils/basics.js').missing('client', profile).join('、') : '' })`)
    change('  onEdit (event) {', `  onEdit (event) {
    if (!this.data.enabled || this.data.restricted || event.currentTarget.dataset.type !== 'company') return
    if (this.data.missingBasics) return this.onCompany()`)
    change(/^  onCreditCode .*\n/m, '')
    change('    const rows = (client ? [\'company\'] : [\'student\', \'skill\'])', "    const rows = (client ? ['company'] : [])")
    change("    this.setData({ editing, documents:", "    this.setData({ editing, creditCode: '91000000A000000005', documents:")
    change('提交执照和发布授权书。企业名称须与登记全称一致，授权书须写明本账号标识、授权范围、日期并加盖企业公章。', '只用两张不同的虚构测试图，分别注明测试企业名称、账号标识和模拟授权范围。切勿上传真实证件或公章。')
    change('请确认已获授权且已遮盖隐私。仅授权审核员可查验材料，审核完成或撤回后删除材料，不在个人主页展示。测试环境请仅用模拟材料。', '请确认两张图片均为虚构示例，不含真实证照、公章或个人信息。仅限独立审核员查看，审核或撤回后删除。模拟通过不代表企业真实资质。')
    change("this.save('applyVerification', { type: editing,", "this.save('applyVerification', { betaSimulation: true, type: editing,")
  }
  if (file === 'aimatch/pages/me/trust/index.wxss') change(/^\.credit-input .*\n/m, '')
  if (file === 'aimatch/pages/me/trust/index.wxml') {
    change('>申请认证</view>', ">{{isClient ? '企业认证 · 内测模拟' : '个人认证'}}</view>")
    change("{{online ? '当前环境尚未启用凭证审核，请联系管理员。' : '本机演示不收集凭证，请在双机联调版使用模拟材料。'}}", "{{isClient ? '暂未开放新的模拟申请。补齐基本资料后，可发布小型 AI 定制。' : '本轮不收集个人证件，不影响完善简历和接单。'}}")
    change('企业 AI 定制需先认证。', '企业 AI 定制仅供通过模拟审核的企业试发。')
    change('wx:if="{{!item.entry || editing === item.type}}"', 'wx:if="{{enabled && (!item.entry || editing === item.type)}}"')
    change('disabled="{{!enabled}}" data-type="{{item.type}}" bindtap="onEdit">{{item.entry ? \'补交材料\' : \'提交凭证\'}}', `disabled="{{!enabled || restricted}}" data-type="{{item.type}}" bindtap="onEdit">{{!enabled ? '暂未开放' : missingBasics ? '完善企业资料' : item.entry ? '补交模拟材料' : '提交模拟材料'}}`)
    change(/<input class="credit-input"[^>]+\/>/, '<view class="trust-note">内测使用固定模拟代码，无需填写真实信用代码。</view>')
    change('请先遮盖证件号码、住址、联系方式及无关二维码。测试环境只用模拟图，勿上传真实证件。', '请只使用虚构测试图，不得上传真实执照、授权书或公章。')
    change('认证由平台人工核验，不是政府或学校背书。修改名称、学校或移除相关技能后，受影响的认证需重新申请。', '内测模拟结果仅用于验证发布流程，不代表真实资质。修改企业名称后需重新申请。')
  }
  if (file === 'aimatch/pages/company/index.wxml') {
    change(/'已核验'/g, "'内测模拟'")
    change('平台已审核企业主体和发布授权。地址由企业自行提供，认证不担保履约或付款。', '仅完成内测模拟流程，未核实真实企业主体或发布授权。')
  }
  if (file === 'aimatch/pages/needs/list/index.wxml' || file === 'aimatch/utils/search.js') change('企业已核验', '企业认证 · 内测模拟')
  if (file === 'aimatch/utils/trust.js') change("company: ['脱敏营业执照', '企业发布授权书']", "company: ['企业资料模拟图', '发布授权模拟图']")
  if (file === 'aimatch/pages/pipeline/index.json') change('跟进管理', '我的项目')
  if (file === 'aimatch/pages/pipeline/index.js') {
    change('function buildRows (me, isClient)', 'function buildRows (me)')
    change('collectProjects(threads, isClient)', 'collectProjects(threads, false)')
    change('isClient ? me.savedTalents : store.favNeeds()', 'store.favNeeds()')
    change('isClient ? thread.provider_id : thread.need_id', 'thread.need_id')
    change('isClient ? store.getProvider(row.id) : store.getNeed(row.id)', 'store.getNeed(row.id)')
    change('!isClient && !item.isOpen', '!item.isOpen')
    change(/name: isClient \? item.name[\s\S]*?item.categoryLabel \}\)/, 'name: item.title, subtitle: item.company, price: item.budget })')
    change('selected: [], comparison: [], ', '')
    change('    const key = workspaceKey(me)', `    if (me.role !== 'provider') {
      this.rows = []
      this.setData({ list: [], editing: '', note: '' })
      return wx.switchTab({ url: '/pages/me/index' })
    }
    const key = workspaceKey(me)`)
    change("group: 'all', selected: [], editing:", "group: 'all', editing:")
    change("this.data.isClient ? '人才跟进' : '我的项目'", "'我的项目'")
    change(/buildRows\(me, this.data.isClient\)/g, 'buildRows(me)')
    change(/, this.data.selected\)/g, ')')
    change('display (group, selected)', 'display (group)')
    change(/    const comparison =[\s\S]*?\n  edit \(event\)/, `    const list = this.rows.filter(row => matches(row, group))
    this.setData({ tabs, list, group })
  },

  changeGroup (event) { this.display(event.currentTarget.dataset.key) },

  edit (event)`)
    change("(this.data.isClient ? '/pages/provider/index?id=' : '/pages/needs/detail/index?id=')", "'/pages/needs/detail/index?id='")
  }
  if (file === 'aimatch/pages/pipeline/index.wxml') {
    change('wx:if="{{ready}}"', 'wx:if="{{ready && !isClient}}"')
    change("{{isClient ? '人才跟进' : '我的项目'}}", '我的项目')
    change("{{isClient ? '选两人对比技能、起报价和排期。' : '从收藏到合作，按最近一次试做更新进度。'}}", '从收藏到合作，按最近一次试做更新进度。')
    change(/  <view wx:if="\{\{comparison.length\}\}"[\s\S]*?(?=  <view wx:if="\{\{!list.length)/, '')
    change("{{isClient ? '去找人才' : '去找项目'}}", '去找项目')
    change(/<view wx:if="\{\{isClient\}\}" class="link" bindtap="select".*?<view wx:else class="link" bindtap="open"/, '<view class="link" bindtap="open"')
  }
  if (file === 'aimatch/pages/pipeline/index.wxss') {
    change(/\.compare, /g, '')
    change(/^\.column.*\n/gm, '')
  }
  if (file === 'aimatch/pages/me/company/index.wxss') change(/$/, '\n.basics-intro { padding: 24rpx 16rpx 8rpx; font-size: 28rpx; line-height: 1.65; color: #075950; }\n')
  if (file === 'aimatch/pages/me/resume/index.js') {
    change('    this.setData({ me, contactLine,', `    this.setData({ missingBasics: require('../../../utils/basics.js').missing('provider', profile).join('、'), me, contactLine,`)
    change("['exp', '个人优势', form.exp],\n      ['skills', '专业技能', form.techs.length]", "['skills', '专业技能', form.techs.length],\n      ['exp', '个人优势', form.exp]")
  }
  if (file === 'aimatch/pages/me/resume/index.wxml') {
    change('<view class="paper">', `<view wx:if="{{missingBasics}}" class="note" bindtap="onOpen" data-section="{{nextSection}}" aria-role="button">完善简历，让更多企业看见你。补齐后才会推荐给企业，还缺：{{missingBasics}}。去完善 ›</view>
    <view wx:else class="note">推荐所需的基本信息已齐全。补充项目经历和个人优势，让企业更了解你的能力。</view>
    <view class="paper">`)
    change('>所在城市</view>', '>所在城市 · 推荐必填</view>')
    change(' 项，可多选', ' 项，至少选择一项才会推荐给企业')
  }
  if (file === 'aimatch/pages/needs/publish/index.js') {
    change('    this.setData({ companyName: me.name,', `    this.setData({ reviewEnabled: !!me.reviewEnabled, missingBasics: require('../../../utils/basics.js').missing('client', store.getCompany(me.company_id)).join('、'), companyName: me.name,`)
    change('  onVerify () {', `  onBasics () {
    wx.navigateTo({ url: '/pages/me/company/index' })
  },

  onVerify () {`)
    change("    if (this.data.preview.proposal.category === 'enterprise'", "    if (this.data.missingBasics) return this.onBasics()\n    if (this.data.preview.proposal.category === 'enterprise'")
  }
  if (file === 'aimatch/pages/needs/publish/index.wxml') {
    change('已通过企业认证，可发布企业需求。', '内测模拟审核通过，可试发企业需求。')
    change("checking ? '企业认证审核中' : '发布前须通过企业认证'", "checking ? '模拟审核中' : reviewEnabled ? '企业级需求须先通过模拟审核' : '暂未开放企业模拟申请'")
    change('可先填写、预览或保存草稿，认证后再发布。', "{{checking || reviewEnabled ? '可先保存草稿，模拟通过后再发布。' : '企业级需求可先保存草稿。小型 AI 定制可以正常发布。'}}")
    change("checking ? '看进度' : '去认证'", "checking ? '看进度' : reviewEnabled ? '去申请' : '看说明'")
    change("checking ? '查看审核进度' : '先完成企业认证'", "checking ? '查看审核进度' : reviewEnabled ? '去模拟审核' : '查看内测说明'")
    const entry = `<view wx:if="{{missingBasics}}" class="verify-entry" bindtap="onBasics" aria-role="button">
      <view><view class="brief-heading">发布前请完善企业资料</view><view class="brief-note">还缺：{{missingBasics}}。可先存草稿，补齐后再发布。</view></view><text>去完善 ›</text>
    </view>`
    change('<view class="preview-kicker">', entry + '\n    <view class="preview-kicker">')
    change('<view wx:if="{{category === \'enterprise\' && !verified}}"', entry + '\n    <view wx:elif="{{category === \'enterprise\' && !verified}}"')
    change("'发布中…' : preview.proposal.category", "'发布中…' : missingBasics ? '完善企业资料' : preview.proposal.category")
  }
  if (file === 'aimatch/pages/privacy/index.wxml') {
    change('本机演示数据和草稿保存在当前设备。认证材料仅供授权审核，审核结束或撤回时删除。', '草稿保存在当前设备。企业模拟审核只允许使用虚构资料，切勿提交真实证照。模拟图片仅供授权审核员查看，审核结束或撤回时删除。')
    change('云端使用微信账号标识的摘要关联档案。', '同一微信可切换企业方与求职者，两份档案分开保存，切换不会隐藏另一身份已公开的资料。云端使用微信账号标识的摘要关联档案。')
    change('企业可查看求职者昵称', '求职者补齐昵称、城市、方向和至少一项技能后才进入企业推荐。已有会话仍可继续。企业可查看求职者昵称')
    change('注销测试账号<text>', '注销当前身份<text>')
  }
  if (file === 'aimatch/pages/privacy/index.js') {
    change('注销测试账号？', '注销当前身份？')
    change('将永久删除该测试账号、云端档案', '如有另一身份，将保留并切回该身份。仅永久删除当前身份、云端档案')
    change('永久注销当前账号', '永久注销当前身份')
    change('测试账号已注销', '当前身份已注销')
    change('云端账号已移除。', '当前身份已移除。')
  }
}

module.exports = { clientChanges }
