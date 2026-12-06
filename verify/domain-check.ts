// 纯领域状态机场景校验：覆盖 T41/T42/T43 叙事中的全部后端语义。
// 运行：node --experimental-strip-types domain-check.ts
import assert from 'node:assert/strict'
import {
  ACTOR_WU,
  ACTOR_ZHOU,
  adoptVoucherInState,
  buildBoardColumns,
  claimInState,
  createSeedState,
  probePickupInState,
  reassignInState,
} from '../frontend/src/domain/handover.ts'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed += 1
  console.log(`✓ ${name}`)
}

// 1. 种子现场
const seed = createSeedState()
check('种子：T41/T43 在医院A待领取，T42 已由周宁领取且未签', () => {
  const t41 = seed.orders.find((o) => o.id === 'T41')!
  const t42 = seed.orders.find((o) => o.id === 'T42')!
  const t43 = seed.orders.find((o) => o.id === 'T43')!
  assert.equal(t41.destination, '医院A')
  assert.equal(t41.waitingStatus, '待领取')
  assert.equal(t43.waitingStatus, '待领取')
  assert.equal(t42.waitingStatus, '已领取待接车')
  assert.equal(t42.activeVoucherId, 'JCPZ-T42-01')
  const v42 = seed.vouchers.find((v) => v.id === 'JCPZ-T42-01')!
  assert.equal(v42.claimant.name, '周宁')
  assert.equal(v42.status, '待检伤签认')
  assert.equal(v42.destinationAtIssue, '医院A')
  const cols = buildBoardColumns(seed).map((c) => c.key)
  assert.ok(cols.includes('医院A｜待领取'))
  assert.ok(cols.includes('医院A｜已领取待接车'))
})

// 2. 并发领取同一伤员只产生一张有效凭条
check('两人并发领取 T41 只有一张凭条', () => {
  const s = createSeedState()
  const r1 = claimInState(s, 'T41', ACTOR_ZHOU)
  const r2 = claimInState(s, 'T41', ACTOR_WU)
  assert.equal(r1.ok, true)
  assert.equal(r2.ok, false)
  assert.equal(r2.code, 'ALREADY_CLAIMED')
  const t41Vouchers = s.vouchers.filter((v) => v.orderId === 'T41')
  assert.equal(t41Vouchers.length, 1)
  assert.equal(t41Vouchers[0].id, 'JCPZ-T41-01')
  assert.equal(s.orders.find((o) => o.id === 'T41')!.waitingStatus, '已领取待接车')
})

// 3. T42 改派：原凭条失效 + 取舍 + B 组重新领取 + 只有一人可办
check('T42 未签先改派 A→B：原凭条失效，B 组新凭条办成，旧凭条不能采用', () => {
  const s = createSeedState()
  // 原手机试办旧凭条（改派前应可办）
  const before = probePickupInState(s, 'T42', 'JCPZ-T42-01', ACTOR_ZHOU)
  assert.equal(before.ok, true)
  assert.equal(before.code, 'ELIGIBLE')

  const move = reassignInState(s, 'T42', '医院B', { reason: 'A院满床' })
  assert.equal(move.ok, true)
  assert.equal(move.mode, 'invalidated-pending-claim')
  const t42 = s.orders.find((o) => o.id === 'T42')!
  assert.equal(t42.destination, '医院B')
  assert.equal(t42.group, 'B候车组')
  assert.equal(t42.waitingStatus, '待领取')
  assert.equal(t42.activeVoucherId, null)

  const oldV = s.vouchers.find((v) => v.id === 'JCPZ-T42-01')!
  assert.equal(oldV.status, '改派失效')
  assert.ok(oldV.decisionId)
  const decision = s.decisions.find((d) => d.id === oldV.decisionId)!
  assert.equal(decision.chosen, 'reclaim')
  assert.equal(decision.options.find((o) => o.key === 'original')!.allowed, false)
  assert.equal(decision.options.find((o) => o.key === 'reclaim')!.allowed, true)
  assert.match(decision.conclusion, /不能凭原领单/)

  // 原手机再试旧凭条 → 拒绝，说明只能新组重领
  const origTry = probePickupInState(s, 'T42', 'JCPZ-T42-01', ACTOR_ZHOU)
  assert.equal(origTry.ok, false)
  assert.equal(origTry.code, 'VOUCHER_SUPERSEDED')
  assert.match(origTry.message, /JCPZ-T42-01/)
  assert.match(origTry.message, /B候车组/)

  // B 组直接试办（尚无新凭条）→ NO_VOUCHER
  const bEmpty = probePickupInState(s, 'T42', undefined, ACTOR_WU)
  assert.equal(bEmpty.ok, false)
  assert.equal(bEmpty.code, 'VOUCHER_SUPERSEDED') // 会解析到最近的旧失效凭条

  // 旧凭条即使提交转运方式也不能采用
  const adoptOld = adoptVoucherInState(s, 'JCPZ-T42-01', { transportMethod: '救护车' })
  assert.equal(adoptOld.ok, false)
  assert.equal(adoptOld.code, 'VOUCHER_SUPERSEDED')

  // B 组重新领取 → 新凭条 02
  const reclaim = claimInState(s, 'T42', ACTOR_WU)
  assert.equal(reclaim.ok, true)
  assert.equal(reclaim.voucher!.id, 'JCPZ-T42-02')
  const bTry = probePickupInState(s, 'T42', 'JCPZ-T42-02', ACTOR_WU)
  assert.equal(bTry.ok, true)

  const adoptNew = adoptVoucherInState(s, 'JCPZ-T42-02', {
    transportMethod: '救护车',
    vehicleNo: '救护B-03',
    operator: '林检伤',
  })
  assert.equal(adoptNew.ok, true)
  const t42After = s.orders.find((o) => o.id === 'T42')!
  assert.equal(t42After.waitingStatus, '已接车')
  assert.equal(t42After.pickup!.pickupDestination, '医院B')
  assert.equal(t42After.pickup!.vehicleNo, '救护B-03')

  const adopted = s.vouchers.filter((v) => v.orderId === 'T42' && v.status === '已检伤采用')
  assert.equal(adopted.length, 1)
  assert.equal(adopted[0].id, 'JCPZ-T42-02')
  const invalid = s.vouchers.find((v) => v.id === 'JCPZ-T42-01')!
  assert.equal(invalid.status, '改派失效')
  // 双方审计都在
  const codes = s.attempts.map((a) => a.code)
  assert.ok(codes.includes('VOUCHER_SUPERSEDED'))
  assert.ok(codes.includes('PICKUP_CONFIRMED'))
  assert.ok(s.notices.some((n) => n.kind === '改派通知' && n.title.includes('T42')))
})

// 4. T41 先接车（医院A）后改派 B：A 记录与 B 历史都可查
check('T41 接车后改派：实际接车医院A 与后来B 同时保留', () => {
  const s = createSeedState()
  const claim = claimInState(s, 'T41', ACTOR_ZHOU)
  assert.equal(claim.voucher!.id, 'JCPZ-T41-01')
  const adopt = adoptVoucherInState(s, 'JCPZ-T41-01', {
    transportMethod: '担架转运',
    vehicleNo: '救护A-12',
  })
  assert.equal(adopt.ok, true)
  const move = reassignInState(s, 'T41', '医院B', { reason: '后续分流' })
  assert.equal(move.mode, 'after-pickup')
  const t41 = s.orders.find((o) => o.id === 'T41')!
  assert.equal(t41.destination, '医院B')
  assert.equal(t41.pickup!.pickupDestination, '医院A')
  assert.equal(t41.pickup!.transportMethod, '担架转运')
  assert.equal(t41.pickup!.vehicleNo, '救护A-12')
  const v = s.vouchers.find((x) => x.id === 'JCPZ-T41-01')!
  assert.equal(v.status, '已检伤采用')
  assert.equal(v.pickup!.pickupDestination, '医院A')
  assert.equal(v.vehicleNo, '救护A-12')
  assert.equal(t41.reassignments[0].fromDestination, '医院A')
  assert.equal(t41.reassignments[0].toDestination, '医院B')
})

// 5. 已采用的 T40 原凭条可查车辆与目的地
check('种子 T40 已采用凭条保留车辆与医院A', () => {
  const s = createSeedState()
  const v = s.vouchers.find((x) => x.id === 'JCPZ-T40-01')!
  assert.equal(v.status, '已检伤采用')
  assert.equal(v.vehicleNo, '救护A-09')
  assert.equal(v.pickup!.pickupDestination, '医院A')
})

// 6. 缺少转运方式不能签认
check('未登记转运方式不能完成接车', () => {
  const s = createSeedState()
  claimInState(s, 'T44', ACTOR_ZHOU)
  const r = adoptVoucherInState(s, 'JCPZ-T44-01', { transportMethod: '' })
  assert.equal(r.ok, false)
  assert.equal(r.code, 'METHOD_REQUIRED')
})

console.log(`\n全部 ${passed} 组领域场景通过`)
