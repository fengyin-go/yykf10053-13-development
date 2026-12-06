// 端到端场景校验（Playwright + 本地 ARM64 Chromium 库前缀）。
// 覆盖：候车分组/领取人展示、T41 触摸领取→检伤只选中 T41→登记转运方式回写、
// 两人并发领取唯一凭条、T42 划动途中改派且松手不误领 T43、
// T42 改派后原手机与 B 组两边试接车的取舍/原凭条审计、T41 接车后改派的 A/B 历史。
import { chromium } from 'playwright'

const BASE = process.env.BASE || 'http://127.0.0.1:4173'
const LP = '/workspace/verify/chromelibs-arm64/usr/lib/aarch64-linux-gnu:/workspace/verify/chromelibs-arm64/lib/aarch64-linux-gnu'
process.env.LD_LIBRARY_PATH = LP

let pass = 0
let fail = 0
const failures = []
function check(name, cond, extra = '') {
  if (cond) {
    pass += 1
    console.log(`PASS  ${name}`)
  } else {
    fail += 1
    failures.push(name)
    console.log(`FAIL  ${name}  ${extra}`)
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function scenario(name, fn) {
  try {
    await fn()
    console.log(`--- 场景 ${name} 执行完毕 ---`)
  } catch (error) {
    fail += 1
    failures.push(`${name}: ${error.message.split('\n')[0]}`)
    console.log(`SCENARIO ERROR [${name}] ${error.message}`)
  }
}

const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  env: { ...process.env, LD_LIBRARY_PATH: LP },
})

const consoleErrors = []
function attachConsole(page, tag) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(`[${tag}] ${msg.text()}`)
  })
  page.on('pageerror', (err) => consoleErrors.push(`[${tag}][pageerror] ${err.message}`))
}

async function freshPage(contextOptions = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...contextOptions })
  const page = await context.newPage()
  attachConsole(page, 'page')
  await page.goto(`${BASE}/handover`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="handover-page"]', { timeout: 15000 })
  await page.waitForSelector('[data-testid="order-card-T41"]', { timeout: 15000 })
  return { context, page }
}

// ============ 场景 1：候车视图结构 + T41 触摸领取 + 检伤选中/回写 + T41 改派历史 ============
await scenario('1-T41全链路', async () => {
  const { context, page } = await freshPage()
  const bodyText = await page.locator('body').innerText()
  check('导航含「交接候车」入口', await page.locator('a.nav-item[href="/handover"]').count() === 1)
  check('页面标题与规则文案', bodyText.includes('交接候车视图') && bodyText.includes('检伤接车凭条'))
  check('政策横幅说明改派取舍规则', bodyText.includes('不能凭原领单完成接车') && bodyText.includes('重新领取'))

  const colA = page.locator('[data-col-key="医院A｜待领取"]')
  check('医院A·待领取分列存在且含 T41/T43/T44',
    await colA.count() === 1 &&
    (await colA.locator('[data-testid="order-card-T41"]').count()) === 1 &&
    (await colA.locator('[data-testid="order-card-T43"]').count()) === 1 &&
    (await colA.locator('[data-testid="order-card-T44"]').count()) === 1)
  check('医院B·待领取列含 T45',
    await page.locator('[data-col-key="医院B｜待领取"] [data-testid="order-card-T45"]').count() === 1)
  const claimedCol = page.locator('[data-col-key="医院A｜已领取待接车"]')
  check('T42 在 A 已领列且列出领取人周宁与原凭条',
    await claimedCol.locator('[data-testid="order-card-T42"]').count() === 1 &&
    (await page.locator('[data-testid="claimer-T42"]').innerText()).includes('周宁') &&
    (await page.locator('[data-testid="card-voucher-T42"]').innerText()).includes('JCPZ-T42-01'))
  check('通知流含原单与改派/领单通知',
    bodyText.includes('原单下达：T42 → 医院A') && bodyText.includes('领单确认已发：T42 / JCPZ-T42-01'))

  // 触摸（鼠标点击按钮）领取 T41
  await page.click('[data-testid="claim-T41"]')
  await page.waitForSelector('[data-testid="board-message"]', { timeout: 5000 })
  await page.waitForFunction(() => window.handover.getVoucher('JCPZ-T41-01') != null, null, { timeout: 5000 })
  const t41Claim = await page.evaluate(() => window.handover.getVoucher('JCPZ-T41-01'))
  check('T41 领取生成唯一凭条 JCPZ-T41-01，领取人周宁，快照医院A',
    t41Claim && t41Claim.status === '待检伤签认' && t41Claim.claimant.name === '周宁' &&
    t41Claim.destinationAtIssue === '医院A' &&
    (await page.evaluate(() => window.handover.state().vouchers.filter((v) => v.orderId === 'T41').length)) === 1)
  check('领取后卡片列出领取人', (await page.locator('[data-testid="claimer-T41"]').innerText()).includes('周宁'))

  // 切到检伤凭条页：只选中 T41
  await page.click('[data-testid="tab-desk"]')
  await page.waitForSelector('[data-testid="desk-selected-voucher"]', { timeout: 5000 })
  const selectedVoucher = (await page.locator('[data-testid="desk-selected-voucher"]').innerText()).trim()
  const selectedOrder = await page.locator('[data-testid="desk-selected-order"]').innerText()
  const selectedCardClass = await page.locator('[data-testid="select-voucher-JCPZ-T41-01"]').getAttribute('class')
  check('检伤接车只选中 T41 的凭条', selectedVoucher.includes('JCPZ-T41-01') && selectedOrder.includes('T41') &&
    selectedCardClass.includes('selected'))
  check('T42 凭条未被选中', !(await page.locator('[data-testid="select-voucher-JCPZ-T42-01"]').getAttribute('class')).includes('selected'))

  // 登记转运方式 + 车辆并签认
  await page.fill('[data-testid="adopt-transport-method"]', '救护车')
  await page.fill('[data-testid="adopt-vehicle-no"]', '救护A-12')
  await page.click('[data-testid="adopt-voucher"]')
  await page.waitForFunction(() => window.handover.getVoucher('JCPZ-T41-01')?.status === '已检伤采用', null, { timeout: 5000 })
  const adoptResult = await page.locator('[data-testid="adopt-result"]').innerText()
  check('检伤登记转运方式后签认成功并回写', adoptResult.includes('已办成') && adoptResult.includes('医院A'))
  const adopted41 = await page.evaluate(() => window.handover.getVoucher('JCPZ-T41-01'))
  check('T41 凭条记录转运方式/车辆/实际接车医院A',
    adopted41.transportMethod === '救护车' && adopted41.vehicleNo === '救护A-12' &&
    adopted41.pickup.pickupDestination === '医院A')

  // 回写候车清单卡片
  await page.click('[data-testid="tab-board"]')
  await page.waitForSelector('[data-testid="pickup-result-T41"]', { timeout: 5000 })
  check('候车清单 T41 卡片回写实际接车医院A与车辆',
    (await page.locator('[data-testid="card-pickup-hospital-T41"]').innerText()) === '医院A' &&
    (await page.locator('[data-testid="pickup-result-T41"]').innerText()).includes('救护A-12'))

  // 检伤分类页（/triage）同步凭条并把结果写回 triage 模块表
  await page.goto(`${BASE}/triage`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="triage-pickup-embed"] [data-testid="pickup-desk"]', { timeout: 15000 })
  await page.waitForSelector('[data-testid="row-4"]', { timeout: 8000 })
  const triageRow = await page.locator('[data-testid="row-4"]').innerText()
  check('检伤页内嵌接车凭条且 triage 记录回写 TRIA-T41/转运方式',
    triageRow.includes('TRIA-T41') && triageRow.includes('救护车') && triageRow.includes('JCPZ-T41-01'))

  // 转运记录页内嵌候车视图
  await page.goto(`${BASE}/transport`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="transport-handover-embed"] [data-testid="claim-T43"]', { timeout: 15000 })
  check('转运记录页内嵌交接候车视图且可领 T43',
    await page.locator('[data-testid="transport-handover-embed"]').count() === 1)

  // T41 已接车后改派 B：详情中 A 实际接车与 B 后来改派都可查
  await page.goto(`${BASE}/handover`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="order-card-T41"]', { timeout: 15000 })
  await page.evaluate(() => window.handover.reassign('T41', '医院B', { reason: '接车后院内分流' }))
  await page.waitForSelector('[data-col-key="医院B｜已接车"] [data-testid="order-card-T41"]', { timeout: 5000 })
  await page.click('[data-testid="detail-T41"]')
  await page.waitForSelector('[data-testid="record-modal"]', { timeout: 5000 })
  check('T41 详情：实际接车医院仍为A', (await page.locator('[data-testid="actual-pickup-hospital"]').innerText()).trim() === '医院A')
  check('T41 详情：当前目的地已为B', (await page.locator('[data-testid="modal-current-destination"]').innerText()).includes('医院B'))
  check('T41 改派时间线保留 A→B', (await page.locator('[data-testid="reassign-timeline"]').innerText()).includes('医院A → 医院B'))
  check('T41 原凭条仍可查车辆', (await page.locator('[data-testid="actual-pickup-vehicle"]').innerText()).includes('救护A-12'))
  await page.click('[data-testid="close-record"]')
  await context.close()
})

// ============ 场景 2：手机划动 T42 途中改派 B，松手不得领同位 T43 ============
await scenario('2-T42手势防护', async () => {
  const context = await browser.newContext({ viewport: { width: 420, height: 2400 }, hasTouch: false })
  const page = await context.newPage()
  attachConsole(page, 'gesture')
  await page.goto(`${BASE}/handover`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="order-card-T42"]', { timeout: 15000 })
  await page.evaluate(() => window.handover.reset())
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="order-card-T42"]', { timeout: 15000 })

  const t42Box = await page.locator('[data-testid="order-card-T42"]').boundingBox()
  const t42Tag = await page.locator('[data-testid="card-order-id-T42"]').boundingBox()
  const startX = t42Tag.x + t42Tag.width / 2
  const startY = t42Tag.y + t42Tag.height / 2
  // 按下 T42 卡片标识并产生明显位移（进入划动/滚动判定）
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + 6, t42Box.y + t42Box.height / 2 + 60, { steps: 5 })
  // 手势进行中：另一页/另一通道把 T42 改派到 B
  await page.evaluate(() => window.handover.reassign('T42', '医院B', { reason: '划动途中迟到的改派通知' }))
  await page.waitForSelector('[data-col-key="医院B｜待领取"] [data-testid="order-card-T42"]', { timeout: 5000 })
  // T43 因列表重排移到新位置；把拖动终点移到 T43 卡片中心后松手
  const t43Box = await page.locator('[data-testid="order-card-T43"]').boundingBox()
  await page.mouse.move(t43Box.x + t43Box.width / 2, t43Box.y + t43Box.height / 2, { steps: 6 })
  await page.mouse.up()
  await sleep(400)

  const t43 = await page.evaluate(() => window.handover.getOrder('T43'))
  const t43Vouchers = await page.evaluate(() => window.handover.state().vouchers.filter((v) => v.orderId === 'T43').length)
  const t42 = await page.evaluate(() => window.handover.getOrder('T42'))
  const oldV42 = await page.evaluate(() => window.handover.getVoucher('JCPZ-T42-01'))
  const gestureLog = await page.evaluate(() => window.handover.getGestureLog())
  const lastGesture = gestureLog.find((g) => g.orderId === 'T42')
  const msg = await page.locator('[data-testid="board-message"]').innerText().catch(() => '')
  check('划动松手后 T43 仍为待领取且无凭条（未误领同位卡片）',
    t43.waitingStatus === '待领取' && t43Vouchers === 0,
    JSON.stringify({ status: t43.waitingStatus, t43Vouchers }))
  check('T42 已改派到医院B且原凭条失效',
    t42.destination === '医院B' && t42.waitingStatus === '待领取' && oldV42.status === '改派失效')
  check('手势防护记录拦截了 T42 手势',
    !!lastGesture && ['ignored-scroll', 'mismatch-abort'].includes(lastGesture.decision) &&
    (lastGesture.releaseOrderId === 'T43' || lastGesture.moved === true),
    JSON.stringify(lastGesture))
  check('界面消息提示手势防护/划动未领', msg.includes('防护') || msg.includes('划动'))

  // 卡片表面轻点（非按钮）也能逐张领取 T44（pointer tap 路径）
  await page.locator('[data-testid="card-order-id-T44"]').click()
  await page.waitForFunction(() => window.handover.getVoucher('JCPZ-T44-01') != null, null, { timeout: 5000 })
  const t44 = await page.evaluate(() => window.handover.getVoucher('JCPZ-T44-01'))
  check('直接点按卡片表面可领取 T44', !!t44 && t44.claimant.name === '周宁')
  await context.close()
})

// ============ 场景 3：两人同时领取同一伤员 → 唯一有效凭条（同页 Promise.all + 双标签页点击） ============
await scenario('3-并发唯一凭条', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page1 = await context.newPage()
  const page2 = await context.newPage()
  attachConsole(page1, 'concurrency-1')
  attachConsole(page2, 'concurrency-2')
  await page1.goto(`${BASE}/handover`, { waitUntil: 'networkidle' })
  await page2.goto(`${BASE}/handover`, { waitUntil: 'networkidle' })
  await page1.waitForSelector('[data-testid="order-card-T44"]')
  await page2.waitForSelector('[data-testid="order-card-T44"]')
  await page1.evaluate(() => window.handover.reset())
  await Promise.all([page1.reload({ waitUntil: 'networkidle' }), page2.reload({ waitUntil: 'networkidle' })])
  await page1.waitForSelector('[data-testid="order-card-T44"]')
  await page2.waitForSelector('[data-testid="order-card-T44"]')

  // (a) 同一页面两个角色并发提交
  const concurrent = await page1.evaluate(async () => {
    const actorA = { id: 'p-jia', name: '值守员甲', group: 'A候车组', device: '甲手机', role: '手机值守员' }
    const actorB = { id: 'p-yi', name: '值守员乙', group: 'A候车组', device: '乙手机', role: '手机值守员' }
    const [r1, r2] = await Promise.all([
      window.handover.claim('T44', actorA),
      window.handover.claim('T44', actorB),
    ])
    return {
      results: [
        { ok: r1.ok, code: r1.code, claimant: r1.voucher?.claimant?.name ?? null },
        { ok: r2.ok, code: r2.code, claimant: r2.voucher?.claimant?.name ?? null },
      ],
      count: window.handover.state().vouchers.filter((v) => v.orderId === 'T44').length,
    }
  })
  const wins = concurrent.results.filter((r) => r.ok).length
  check('同页两人并发领取 T44 仅一人成功且只生成一张凭条',
    wins === 1 && concurrent.count === 1 &&
    concurrent.results.some((r) => !r.ok && r.code === 'ALREADY_CLAIMED'),
    JSON.stringify(concurrent))

  // (b) 两个标签页（共享 localStorage + Web Locks）分别以不同身份点击 T41
  await page2.selectOption('[data-testid="actor-select"]', 'actor-wu-01')
  await sleep(200)
  // 等两页都把 T41 恢复为可领（reset 后 T41 未领；上面的并发只用了 T44）
  await Promise.all([
    page1.click('[data-testid="claim-T41"]').catch((e) => ({ clickError: e.message })),
    page2.click('[data-testid="claim-T41"]').catch((e) => ({ clickError: e.message })),
  ])
  await page1.waitForFunction(() => window.handover.state().vouchers.filter((v) => v.orderId === 'T41').length === 1, null, { timeout: 8000 })
  await sleep(500)
  const t41Vouchers = await page1.evaluate(() =>
    window.handover.state().vouchers.filter((v) => v.orderId === 'T41').map((v) => ({ id: v.id, claimant: v.claimant.name, status: v.status })))
  check('双标签页同时点击领取 T41 只产生一张有效凭条', t41Vouchers.length === 1, JSON.stringify(t41Vouchers))
  // 另一页视图已通过 storage 事件同步出领取人
  await page2.waitForSelector('[data-testid="claimer-T41"]', { timeout: 5000 })
  const claimerOnPage2 = await page2.locator('[data-testid="claimer-T41"]').innerText()
  check('另一标签页实时看到 T41 已被某人领取', /周宁|吴凯/.test(claimerOnPage2), claimerOnPage2)
  await context.close()
})

// ============ 场景 4：T42 改派后原手机与 B 组各试接车，只有一人可办，两边可查取舍与原凭条 ============
await scenario('4-T42改派两边取舍', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  attachConsole(page, 't42')
  await page.goto(`${BASE}/handover`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="order-card-T42"]')
  await page.evaluate(() => window.handover.reset())
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="order-card-T42"]')

  // 另一页把 T42 改派到 B（领单已发、检伤未签）
  await page.evaluate(() => window.handover.reassign('T42', '医院B', { reason: '医院A接收能力饱和，迟到改派至医院B' }))
  await page.waitForSelector('[data-testid="decision-conclusion"]', { timeout: 5000 }).catch(() => {})
  // 打开原凭条详情查看取舍
  await page.click('[data-testid="detail-T42"]')
  await page.waitForSelector('[data-testid="record-modal"]', { timeout: 5000 })
  const decisionText = await page.locator('[data-testid="decision-conclusion"]').innerText()
  check('凭条详情说明 T42 不能凭原领单完成、须 B 组重领',
    decisionText.includes('不能凭原领单') && decisionText.includes('JCPZ-T42-01') && decisionText.includes('B候车组'),
    decisionText)
  check('取舍选项：原领单不可办 / 新组重领可办',
    (await page.locator('[data-testid="decision-option-original"]').getAttribute('class')).includes('rejected') &&
    (await page.locator('[data-testid="decision-option-reclaim"]').getAttribute('class')).includes('chosen'))
  await page.click('[data-testid="close-record"]')

  // 原手机（默认周宁/A组）在凭条桌对原凭条试办接车 → 明确拒绝
  await page.click('[data-testid="tab-desk"]')
  await page.waitForSelector('[data-testid="select-voucher-JCPZ-T42-01"]', { timeout: 5000 })
  await page.click('[data-testid="select-voucher-JCPZ-T42-01"]')
  await page.click('[data-testid="attempt-pickup"]')
  await page.waitForSelector('[data-testid="attempt-result"]', { timeout: 5000 })
  const origTry = await page.locator('[data-testid="attempt-result"]').innerText()
  check('原手机试办原凭条被拒并说明取舍',
    origTry.includes('VOUCHER') === false && origTry.includes('不能凭原领单完成接车') && origTry.includes('JCPZ-T42-01'),
    origTry)

  // 切到 B 组身份，在 B 列重新领取 T42
  await page.click('[data-testid="tab-board"]')
  await page.waitForSelector('[data-testid="actor-select"]')
  await page.selectOption('[data-testid="actor-select"]', 'actor-wu-01')
  await sleep(150)
  await page.waitForSelector('[data-col-key="医院B｜待领取"] [data-testid="claim-T42"]', { timeout: 5000 })
  await page.click('[data-col-key="医院B｜待领取"] [data-testid="claim-T42"]')
  await page.waitForFunction(() => window.handover.getVoucher('JCPZ-T42-02') != null, null, { timeout: 5000 })
  const newV = await page.evaluate(() => window.handover.getVoucher('JCPZ-T42-02'))
  check('B 组重新领取生成新凭条 JCPZ-T42-02（领取人吴凯，快照医院B）',
    newV.claimant.name === '吴凯' && newV.destinationAtIssue === '医院B' && newV.status === '待检伤签认')

  // B 组在检伤桌先试办新凭条（当前身份已是吴凯），再登记转运方式签认
  await page.click('[data-testid="tab-desk"]')
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="desk-selected-voucher"]')
    return el && el.textContent.includes('JCPZ-T42-02')
  }, null, { timeout: 5000 })
  await page.click('[data-testid="attempt-pickup"]')
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="attempt-result"]')
    return el && el.textContent.includes('有效')
  }, null, { timeout: 5000 })
  const bTry = await page.locator('[data-testid="attempt-result"]').innerText()
  check('B 组试办新凭条资格通过', bTry.includes('JCPZ-T42-02') && bTry.includes('有效'), bTry)

  await page.fill('[data-testid="adopt-transport-method"]', '救护车')
  await page.fill('[data-testid="adopt-vehicle-no"]', '救护B-03')
  await page.click('[data-testid="adopt-voucher"]')
  await page.waitForFunction(() => window.handover.getVoucher('JCPZ-T42-02')?.status === '已检伤采用', null, { timeout: 5000 })
  const finalT42 = await page.evaluate(() => window.handover.getOrder('T42'))
  const oldV = await page.evaluate(() => window.handover.getVoucher('JCPZ-T42-01'))
  const newV2 = await page.evaluate(() => window.handover.getVoucher('JCPZ-T42-02'))
  const attempts = await page.evaluate(() => window.handover.getAttempts('T42'))
  const decisions = await page.evaluate(() => window.handover.getDecisions('T42'))
  const adoptedCount = await page.evaluate(() =>
    window.handover.state().vouchers.filter((v) => v.orderId === 'T42' && v.status === '已检伤采用').length)
  check('T42 最终只有新凭条被采用、在医院B接车',
    finalT42.waitingStatus === '已接车' && finalT42.pickup.voucherId === 'JCPZ-T42-02' &&
    finalT42.pickup.pickupDestination === '医院B' && finalT42.pickup.vehicleNo === '救护B-03' &&
    newV2.status === '已检伤采用' && adoptedCount === 1)
  check('原凭条 JCPZ-T42-01 仍可查且为改派失效（周宁/医院A 快照）',
    oldV.status === '改派失效' && oldV.claimant.name === '周宁' && oldV.destinationAtIssue === '医院A' &&
    oldV.invalidateReason.includes('医院B'))
  check('审计：原手机拒绝 + B组可办 + 一次成功，取舍记录存在',
    attempts.some((a) => a.actor.name === '周宁' && a.code === 'VOUCHER_SUPERSEDED') &&
    attempts.some((a) => a.actor.name === '吴凯' && a.code === 'ELIGIBLE') &&
    attempts.filter((a) => a.code === 'PICKUP_CONFIRMED').length === 1 &&
    decisions.length === 1 && decisions[0].chosen === 'reclaim',
    JSON.stringify(attempts.map((a) => ({ actor: a.actor.name, code: a.code, result: a.result }))))

  // 另一边（第二个页面/B 组视角）也能查到取舍与原凭条
  const page2 = await context.newPage()
  attachConsole(page2, 't42-side')
  await page2.goto(`${BASE}/handover`, { waitUntil: 'networkidle' })
  await page2.waitForSelector('[data-testid="handover-page"]')
  const sideRead = await page2.evaluate(() => ({
    decision: window.handover.getDecisions('T42').length,
    oldVoucher: window.handover.getVoucher('JCPZ-T42-01')?.status,
    finalStatus: window.handover.getOrder('T42')?.waitingStatus,
  }))
  check('另一页面可查取舍记录、原凭条与最终结果',
    sideRead.decision === 1 && sideRead.oldVoucher === '改派失效' && sideRead.finalStatus === '已接车',
    JSON.stringify(sideRead))
  await context.close()
})

// ============ 收尾：控制台错误检查 ============
await browser.close()
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
if (consoleErrors.length) {
  console.log('\n控制台/页面错误（前 15 条）：')
  consoleErrors.slice(0, 15).forEach((e) => console.log('  ' + e))
}
if (fail > 0) {
  console.log('失败项：', failures.join('；'))
  process.exit(1)
}
