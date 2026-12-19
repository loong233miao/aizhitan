const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { moderate, project } = require('./operations.js')
const { cliReader } = require('./read-only.js')
const proof = require('../小程序试点版/cloudfunctions/aimatch/utils/proof.js')
const trust = require('../小程序试点版/cloudfunctions/aimatch/utils/trust.js')
const { materials } = require('../小程序试点版/tools/verification-fixture.js')

function rehearsal () {
  const prefix = 'b2_' + randomBytes(12).toString('hex') + '_'
  const actor = { id: 'fixture-reviewer', name: '隔离演练', writable: true }
  const companies = ['甲', '乙'].map(code => ({ id: `mock_${code}`, name: `虚构测试企业${code}`, intro: '仅用于自动回滚演练' }))
  const providers = [{ id: 'mock_worker', name: '虚构测试人才' }]
  const room = { revision: 1, companies, providers, convs: [], verifications: [], restrictedUsers: [],
    needs: [{ id: 'mock_need', title: '虚构需求', company_id: companies[1].id, category: 'enterprise', status: 'open' }],
    reports: ['甲', '乙'].map(code => ({ id: `mock_report_${code}`, subject: companies[0].id, reporter: providers[0].id,
      status: 'pending', title: '虚构举报', category: '虚假信息' })) }
  const files = companies.map((company, index) => {
    const proofRef = 'vrp_' + randomBytes(12).toString('hex')
    trust.change(room, company, 'client', 'applyVerification', { ...materials(), proofRef }, `mock_${index}`, Date.now())
    return { ...proof.prepare(materials()), owner: company.id, application: room.verifications[index].id }
  })
  const initial = structuredClone(room)
  const steps = []
  function act (action, id) {
    const input = { revision: room.revision, confirmed: true, id, action, note: '仅用于隔离演练' }
    const index = room.verifications.findIndex(row => row.id === id && row.proofRef)
    let inspected
    if (action === 'approved') {
      inspected = { ...proof.inspect(proof.pending(room, id, actor.id), files[index], actor.id), application: id }
      Object.assign(input, { receipt: inspected.receipt, sourceChecked: true, ownerChecked: true })
    }
    const { field, log } = moderate(room, input, actor, Date.now(), inspected)
    steps.push({ patch: { ['room.' + field]: structuredClone(room[field]), 'room.revision': room.revision }, log, index })
  }
  act('rejected', room.verifications[0].id)
  act('approved', room.verifications[1].id)
  assert.equal(project(room).needs[0].status, 'open')
  act('handling', room.reports[0].id)
  act('resolved', room.reports[0].id)
  act('dismissed', room.reports[1].id)
  act('restrict', providers[0].id)
  act('release', providers[0].id)
  act('hide', room.needs[0].id)
  act('restore', room.needs[0].id)
  act('revoked', room.verifications[1].id)
  const view = project(room)
  assert.equal(view.needs[0].status, 'paused')
  assert.equal(view.users.find(user => user.id === providers[0].id).status, 'normal')
  assert.equal(view.totals.reviews + view.totals.reports, 0)
  assert.equal(view.audit.length, steps.length)
  return { prefix, initial, files, steps }
}

function rollbackCheck (env) {
  if (typeof env !== 'string' || !/^aizhitan-test-[a-z0-9]+$/.test(env)) throw new Error('仅限双机联调测试环境')
  const { prefix, initial, files, steps } = rehearsal()
  const roomId = prefix + 'room'
  const documents = [{ _id: roomId, room: initial }, ...files.map((file, index) => ({ _id: prefix + 'file' + index, ...file }))]
  const collection = 'aimatch_rooms'
  const operations = [{ command: { insert: collection, documents }, count: documents.length }]
  const update = (revision, patch) => ({ update: collection, updates: [{ q: { _id: roomId, 'room.revision': revision }, u: { $set: patch } }] })
  operations.push({ command: update(0, { 'room.revision': -1 }), count: 0 })
  const logs = []
  for (const [position, { patch, log, index }] of steps.entries()) {
    const command = update(position + 1, patch)
    command.updates[0].u.$push = { 'room.opsLog': { $each: [log], $position: 0 } }
    operations.push({ command, count: 1 })
    if (index >= 0) operations.push({ command: { delete: collection, deletes: [{ q: { _id: prefix + 'file' + index }, limit: 1 }] }, count: 1 })
    const entry = { _id: prefix + log.id, ...log }
    logs.push(entry)
    operations.push({ command: { insert: collection, documents: [entry] }, count: 1 })
  }
  const literal = value => `'${JSON.stringify(value).replaceAll("'", "''")}'`
  const ids = [...documents, ...logs].map(doc => doc._id)
  const find = literal({ find: collection, filter: { _id: { $in: ids } }, projection: { _id: 1, 'room.revision': 1, 'room.opsLog.action': 1, action: 1 } })
  const read = `SELECT pgdoc_core.bson_to_json_string(cursorpage)::text::jsonb #> '{cursor,firstBatch}' INTO STRICT batch
    FROM pgdoc.find_cursor_first_page(target_db, pgdoc_core.bson_json_to_bson(${find}));`
  const empty = `${read} IF batch IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'B2_NOT_EMPTY'; END IF;`
  const sql = `DO $b2$
    DECLARE target_db text; item jsonb; changed int; batch jsonb; result pgdoc_core.bson; success boolean;
    BEGIN
      SELECT database_name INTO STRICT target_db FROM pgdoc_catalog.collections WHERE collection_name = 'aimatch_rooms';
      IF target_db IS DISTINCT FROM '${env}' THEN RAISE EXCEPTION 'B2_ENV'; END IF;
      ${empty}
      BEGIN
        FOR item IN SELECT value FROM jsonb_array_elements(${literal(operations)}::jsonb) LOOP
          IF item->'command' ? 'insert' THEN
            SELECT p_result,p_success INTO STRICT result,success FROM pgdoc.insert(target_db,pgdoc_core.bson_json_to_bson((item->'command')::text));
          ELSIF item->'command' ? 'update' THEN
            SELECT p_result,p_success INTO STRICT result,success FROM pgdoc.update(target_db,pgdoc_core.bson_json_to_bson((item->'command')::text));
          ELSE
            SELECT p_result,p_success INTO STRICT result,success FROM pgdoc.delete(target_db,pgdoc_core.bson_json_to_bson((item->'command')::text));
          END IF;
          changed := pgdoc_core.bson_get_value_text(result,'n')::text::int;
          IF success IS NOT TRUE OR changed IS DISTINCT FROM (item->>'count')::int THEN RAISE EXCEPTION 'B2_COUNT'; END IF;
        END LOOP;
        ${read}
        IF jsonb_array_length(batch) IS DISTINCT FROM ${logs.length + 1}
          OR NOT EXISTS (SELECT FROM jsonb_array_elements(batch) rowdata WHERE rowdata->>'_id' = '${roomId}'
            AND rowdata #>> '{room,opsLog,0,action}' = 'revoked' AND jsonb_array_length(rowdata #> '{room,opsLog}') = ${logs.length})
          OR EXISTS (SELECT FROM jsonb_array_elements(${literal(logs.map(entry => ({ _id: entry._id, action: entry.action })))}::jsonb) expected
            WHERE NOT batch @> jsonb_build_array(expected)) THEN RAISE EXCEPTION 'B2_AUDIT'; END IF;
        RAISE SQLSTATE 'ZB201' USING MESSAGE = 'B2_ROLLBACK';
      EXCEPTION WHEN SQLSTATE 'ZB201' THEN
        IF SQLERRM <> 'B2_ROLLBACK' THEN RAISE; END IF;
      END;
      ${empty}
    END $b2$`
  assert.ok(sql.length < 28000 && !sql.includes('pilot_v1'))
  return { sql, prefix, actions: logs.map(log => log.action) }
}

function readiness (view) {
  const candidates = view.needs.filter(row => row.category === 'small' && (row.title.startsWith('【B2测试】') ||
    /^(?:【B2测试】|\[B2测试\]|B2测试)\s*网页制作联调$/i.test(row.title.normalize('NFKC').trim())))
  if (!candidates.length) return '没找到 B2 小型测试需求，请先在「需求管理」核对标题和草稿，不要重复发布。'
  if (candidates.length > 1) return '找到多条同类测试需求，请在只读后台按记录 ID 核对，不要重复提交。'
  if (!view.deskReady) return '已有测试需求，但审核协议未就绪。请核对云函数版本，不要重发。'
  const [need] = candidates
  if (need.status !== 'open') return '已找到测试需求，当前不在招。请核对撤销或下架状态，不要重复发布。'
  const summary = need.title.startsWith('【B2测试】')
    ? `找到一条在招的 B2 小型需求，记录 ID：${need.id}。请在只读后台核对后再备份。`
    : '发现标题写法不同的在招测试需求。仅供只读核对，不能直接下架或恢复；核对后可测举报，无需重发。'
  const reports = view.reports.filter(row => row.kind === 'need' && row.needId === need.id)
  if (!reports.length) return summary + '\n尚未收到该需求的举报，请用求职者身份在详情底部选择「举报这条需求 → 其他问题」。'
  if (reports.length !== 1) {
    return summary + '\n已有关联举报，请在只读后台核对记录和测试标记，勿重复提交。'
  }
  if (!reports[0].detail.startsWith('【B2测试】')) {
    return summary + '\n已有关联举报，但说明缺少【B2测试】前缀。本条仅供查看，独立审核员也不能处理，勿重复提交。'
  }
  return summary + '\n已收到一条带测试标记的需求举报，请在只读后台核对举报状态，勿重复提交。'
}

async function status () {
  const env = require('../AI直谈-双机联调版/aimatch/config/cloud.js').env
  const view = await cliReader(env).read()
  console.log(`测试云 · 只读检查 v${view.revision} · 新版审核协议${view.deskReady ? '已就绪' : '未就绪'}`)
  console.log(`联调档案 ${view.pilot.profiles}，需求 ${view.pilot.needs}，有消息会话 ${view.pilot.chats}。只核对统计，不输出聊天或用户资料。`)
  console.log(readiness(view))
  console.log('本次未写入，未验证备份、操作员、SDK 授权或企业申请开关。')
}

async function checkCloud () {
  const env = require('../AI直谈-双机联调版/aimatch/config/cloud.js').env
  const { sql, actions } = rollbackCheck(env)
  const observer = cliReader(env)
  const before = await observer.read()
  console.log(`测试云 · 只读基线 v${before.revision}。仅在独立虚构文档中演练，事务结束前强制回滚。`)
  const { stdout } = await promisify(execFile)(process.execPath, [require.resolve('@cloudbase/cli/bin/tcb'), 'db', 'execute', '--env-id', env, '--sql', sql, '--json'], {
    cwd: __dirname, windowsHide: true, timeout: 30000, env: { ...process.env, CI: 'true', TCB_NO_BROWSER: 'true', NO_COLOR: '1' }
  })
  const reply = JSON.parse(stdout)
  assert.ok(!reply.error && reply.data?.RequestId && reply.data.AffectedRows === 0)
  const after = await observer.read()
  for (const key of ['revision', 'deskReady', 'pilot', 'totals', 'audit']) assert.deepEqual(after[key], before[key])
  console.log(`通过 · ${actions.length} 项虚构操作、过期版本拒绝、两份凭证清理、日志读回和回滚后零残留。试点版本及统计未变。`)
  console.log('这是 PG Document 隔离演练，不代表 SDK 管理员授权、手机提交或正式审核验收。')
}

if (require.main === module) {
  if (process.argv.length === 3 && process.argv[2] === '--status') {
    status().catch(error => {
      const { OperationError } = require('./operations.js')
      console.error(error instanceof OperationError ? error.message : '未取得只读状态，请核对测试云配置。')
      process.exitCode = 1
    })
  } else if (process.argv.length === 3 && process.argv[2] === '--cloud-rollback') {
    checkCloud().catch(error => {
      let failure
      try { failure = JSON.parse(error.stdout || error.stderr).error } catch {}
      const reason = /B2_(?:COUNT|AUDIT|ENV|NOT_EMPTY)|SQLSTATE [A-Z0-9]{5}|DATABASE_[A-Z0-9]+/.exec(`${failure?.code} ${failure?.message}`)?.[0]
      console.error('隔离演练未确认通过，请先核对登录、测试环境与只读基线。' + (reason || ''))
      process.exitCode = 1
    })
  } else {
    console.log(`本机演练 · ${rehearsal().steps.length} 项操作通过。未连接云端。`)
  }
}

module.exports = { rollbackCheck, readiness }
