<p align="center">
  <img src="参赛准备/首轮试点/小程序试点版/aimatch/assets/brand-avatar.png" alt="AI直谈 Logo" width="88" />
</p>

<h1 align="center">AI直谈 — 微信小程序 × CloudBase 全栈开发项目</h1>

<p align="center">
  <strong>把企业定制需求、开发者案例、富媒体沟通、试做交付与运营风控串成一条可追踪的闭环。</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/WeChat-Mini_Program-07C160?style=flat-square&logo=wechat&logoColor=white" alt="WeChat Mini Program" />
  <img src="https://img.shields.io/badge/CloudBase-Serverless-165DFF?style=flat-square" alt="CloudBase" />
  <img src="https://img.shields.io/badge/Node.js-24-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js 24" />
  <img src="https://img.shields.io/badge/Beta-v0.4.2-059669?style=flat-square" alt="Beta v0.4.2" />
  <img src="https://img.shields.io/badge/Tests-142_Passed-16a34a?style=flat-square" alt="Tests Passed" />
</p>

> **参赛背景**：第三届「金种子杯」大学生创业大赛参赛项目 ｜ **角色**：全栈开发、测试与验收 ｜ **周期**：2026.11 – 至今  
> **数据声明**：仓库及演示截图中的企业、开发者、凭证与对话均为**虚构模拟数据**（印刷厂标签质检仅用于流程演示），不代表真实客户交付或商业业绩。

---

## 🎯 30 秒速览（给面试官）

- **业务目标**：针对小型 AI 定制与高校/自由开发者对接场景，用小程序串起「发布需求 → 双向推荐 → 即时沟通 → 试做与多版本交付 → 验收互评 → 运营审核与申诉」全流程。
- **核心架构亮点**：
  - **三层环境严格隔离**：在同一套公共源码基线上，分离 **本地缓存试点版**、**双机联调版（`aimatch` / `pilot_v1`）** 与 **多人内测版 0.4.2（独立云函数 `aimatchBeta` / 隔离库 `beta_v1`，限 20 个微信名额）**，数据库权限禁止客户端直接读写。
  - **双端工程化与可验证质量**：
    - `check-miniprogram.js aimatch` 静态检查：**22 个页面、3 个 Tab、0 错误**
    - 小程序试点版 `node --test tools/test-*.js`：**`110 / 110` 通过**
    - Node.js 运营后台 `node --test test-operations.js`：**`32 / 32` 通过**
  - **生产级安全与一致性细节**：短时请求去重回执（每身份最近 8 笔 / 5 分钟防弱网重复提交）、认证凭证 `vrp_` 文档独立隔离并在审核完成后同事务删除、B1 只读监控兼容经典文档与 PG Document 双模式、B2 单条授权事务写入 + 回滚演练 + 操作审计日志。

---

## 🔄 核心业务闭环

<p align="center">
  <img src="docs/images/business-flow.svg" alt="AI直谈核心业务闭环" width="100%" />
</p>

## 🏗️ 多环境隔离与 Serverless 架构

<p align="center">
  <img src="docs/images/architecture.svg" alt="AI直谈多环境隔离架构图" width="100%" />
</p>

### 关键技术决策

1. **为什么把试点版、双机联调版、多人内测版拆成三层？**  
   既让评审和面试官**免微信云账号即可本机跑通演示**，又确保真实测试数据互不污染。`内测源码/build.js` 从公共基线自动构建 `aimatchBeta` 与前端工程，并支持 `--check` 校验源码一致性，杜绝手改输出目录导致漂移。
2. **原生富媒体与弱网边界**：  
   封装文字、按住说话/上滑取消语音录制（手势中断自动丢弃录音并保留草稿）、播放与**按需腾讯云语音转写**（仅会话双方可请求、默认关闭且带用量限制），以及分段 PDF 收发与按试做版本关联图/PDF/网页预览。
3. **隐私保护与权限最小化**：  
   新求职身份默认隐藏学校、专业、毕业年份、实习与证书，仅对主动授权的企业可见；切换双身份时严格隔离消息正文与草稿，角标汇总未读但不越权泄密。
4. **运营后台安全分级（B0 / B1 / B2）**：  
   默认本机离线模拟演示；B1 通过 CloudBase CLI 只读查询指定字段（排除聊天正文、OpenID 与凭证）；B2 写入要求专用本地审核员账户、临时凭据、`revision` 乐观锁与备份版本号核对，避免误写线上测试库。

---

## 🖼️ 界面演示

> 下图为仓库内 **`AI直谈-运营后台`** 在本机离线模拟模式（`node server.js --temporary`，`127.0.0.1:17861`）下的实机截图，数据为虚构模拟数据；小程序客户端真实手机截图需在微信开发者工具或真机环境下截取（欢迎后续补图）。

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/images/ops-overview.png" alt="运营后台概览" width="100%" /><br/>
      <sub><b>运营管理后台 · 运营概览</b>：KPI 指标卡、近 7/14 天新增趋势图、待办事项与需求构成分布</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/images/ops-verify.png" alt="运营后台认证审核" width="100%" /><br/>
      <sub><b>运营管理后台 · 认证审核</b>：支持企业/学生/技能分项审核，凭证独立隔离、审结同事务清理</sub>
    </td>
  </tr>
</table>

---

## 🧰 技术栈与模块职责

| 模块 | 技术栈 | 关键能力 |
| --- | --- | --- |
| **小程序前端** | 微信小程序原生框架 · JavaScript · 本地缓存 | 22 页面 / 3 Tab、双身份切换、需求发布、双向推荐、历史消息检索、未读边界保护、富媒体聊天 |
| **Serverless 云端** | 微信云开发 CloudBase · 云函数 (`aimatch` / `aimatchBeta`) · 受控文档库 | 无服务器 API、事务乐观锁、短时幂等去重、认证凭证隔离、受控仅允许云函数读写 |
| **语音与文件** | 腾讯云按需语音转写 · PDF 本机选择页 | 按住说话/上滑取消、失败回退可编辑草稿、分段 PDF 收发与版本预览 |
| **运营管理后台** | Node.js 24 · CloudBase SDK / CLI · PG Document 兼容层 | 离线演示、B1 只读监控、B2 单条授权写入、回滚演练 (`check-b2.js`)、操作日志与积压提醒 |
| **工程脚手架与测试** | `初始化项目.js` · `build.js` · `check-miniprogram.js` · `node --test` | 一键初始化配置、源码一致性比对、静态结构校验、142 项自动化单测、发布前自检 |

---

## 📁 目录结构

```text
aizhitan/
├── 初始化项目.js                          # 一键生成本地 project.config.json 与 cloud.js 模板
└── 参赛准备/首轮试点/
    ├── 小程序试点版/                      # 公共源码基线（本地缓存运行，含 110 项单测与静态检查）
    │   ├── aimatch/                       # 小程序页面、组件、资产与品牌图标
    │   ├── cloudfunctions/                # 云函数参考实现
    │   └── tools/                         # check-miniprogram.js 与 test-*.js
    ├── AI直谈-双机联调版/                 # CloudBase pilot_v1 + 腾讯云语音转写联调工程
    ├── AI直谈-多人内测版/                 # 0.4.2 独立构建工程（build.js → aimatchBeta + beta_v1）
    ├── AI直谈-运营后台/                   # Node.js 后台（演示 / B1 只读 / B2 单条授权写入 + 32 项单测）
    ├── PDF本机选择页/                     # 本机 PDF 选择辅助页与接入说明
    ├── 05-聊天认证与简历隐私验收.md
    └── 06-内测验收与上线检查.md
```

---

## 🚀 快速启动与自检

环境要求：**Node.js 24**（运营后台兼容 Node.js 20+）及 **微信开发者工具**。

### 1. 初始化并运行自动化测试

```powershell
# 在仓库根目录生成本地配置模板
node 初始化项目.js

# 小程序静态检查与单元测试（110/110）
cd 参赛准备/首轮试点/小程序试点版
node tools/check-miniprogram.js aimatch
node --test tools/test-*.js

# 运营后台单元测试（32/32）
cd ../AI直谈-运营后台
node --test test-operations.js
```

### 2. 启动本机演示运营后台

```powershell
cd 参赛准备/首轮试点/AI直谈-运营后台
node server.js --temporary
# 访问 http://127.0.0.1:17861/（模拟数据，重启后自动还原）
```

### 3. 导入小程序与构建多人内测版

- 在微信开发者工具中导入 `参赛准备/首轮试点/小程序试点版`（包含 `project.config.json` 的目录）即可免云端预览试点版。
- 双机联调与多人内测 `0.4.2`（需自行配置以 `aizhitan-test-` 开头的测试环境与 AppID）详见：
  - [`多人内测版升级与操作说明`](参赛准备/首轮试点/AI直谈-多人内测版/先读-微信体验版与多人内测.md)
  - [`运营后台完整使用说明`](参赛准备/首轮试点/AI直谈-运营后台/使用说明.md)
  - [`内测验收与上线检查清单`](参赛准备/首轮试点/06-内测验收与上线检查.md)

---

## 📜 迭代更新记录（保留完整 Git 历史）

项目保留了从早期备赛快照到多人内测 `0.4.2` 的完整提交演进（`30` 条提交）：

| 阶段 / 提交 | 关键演进 |
| --- | --- |
| **2026-12-16 – 12-17**（备份补录 `43427c1`–`251207d`） | 验证需求/人才/聊天/附近与已读，扩展小型 AI 定制与试做预览，补齐双端同步测试与离线/凭证审核后台原型 |
| **2026-12-18**（`263ad86`–`69fad3c`） | 接入点按听写、按住说话/上滑取消语音 + 按需转写；补全企业认证、简历教育/项目、双端推荐、Node 16 XML 兼容锁版、B1 只读入口与内测验收清单 |
| **2026-12-19 上午**（`f5d592b`–`8174fb0`） | 运营后台兼容 CloudBase PG Document，增加 B2 单条授权、云端强制回滚演练（10 项操作）、关联举报差异核对与独立电脑审核员预检 |
| **2026-12-19 下午**（`36cc908`–`66b67d3`） | 优化全角技术词双向搜索、分版本交付（图/PDF/网页）、历史消息检索不破坏未读、防骚扰与分阶段履约申诉、协议/容量预警、上线独立多人内测构建 |
| **2026-12-20**（`6e7dc84`–`c11ddd7`） | 发布 **多人内测 `0.4.1` → `0.4.2`**：双身份切换、企业发布门槛、简历默认保护、跨身份未读、24h 积压提醒、平台通知与短时幂等去重 |
| **2026-12-21 – 12-22**（`4fc3a6d`–`9617dde`） | 用标签试做案例统一说明、精简联调文档与代码注释，升级项目 README |
| **2026-12-22**（本次升级） | 重构面试官可读版 `README.md`，补充业务闭环与多环境隔离 SVG 图、运营后台实机截图与完整迭代时间线 |

---

## ⚠️ 当前边界说明

- 仓库为开发与竞赛原型档案，**不含真实 AppID、云环境密钥与生产数据库**。
- 内测名额限制 `20` 个微信仅控制注册数，高并发压测与正式商业上线前需另行验证支付、实名、内容合规审查与备份策略。

- 更多子目录索引见 [`参赛准备/README.md`](参赛准备/README.md) 与 [`docs/README.md`](docs/README.md)。
