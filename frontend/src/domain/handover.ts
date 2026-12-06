/**
 * 交接候车视图 + 检伤接车凭条 的领域模型与纯状态机。
 *
 * 业务主线（与需求逐条对应）：
 * 1. 手机值守员按「目的地院 + 等候状态」在候车列中逐张触摸领取转运单，
 *    每次领取生成一张「检伤接车凭条」。
 * 2. 领取是原子的：同一转运单（同一名伤员）并发领取只产生一张有效凭条。
 * 3. 领单确认已发、检伤尚未签认时，转运单被改派到另一医院/候车组：
 *    原凭条随原候车列失效并留档（可查取舍与原凭条），转运单在新列回到
 *    「待领取」，只能由新候车组重新领取。
 * 4. 已被检伤采用（登记转运方式并签认）的凭条不可变，永久保存实际接车
 *    医院、车辆与转运方式；之后再改派只追加历史，不改变实际接车记录。
 * 5. 手势以按下时捕获的转运单为准：滑动/手势末尾落在同位的另一张卡片上
 *    （例如 T42 改派后 T43 移到原位置）绝不触发领取。
 */

export const HOSPITAL_A = '医院A'
export const HOSPITAL_B = '医院B'

export const WAITING_CLAIMABLE = '待领取'
export const WAITING_CLAIMED = '已领取待接车'
export const WAITING_PICKED = '已接车'
export const WAITING_STATUSES = [WAITING_CLAIMABLE, WAITING_CLAIMED, WAITING_PICKED] as const
export type WaitingStatus = (typeof WAITING_STATUSES)[number]

export const VOUCHER_PENDING = '待检伤签认'
export const VOUCHER_ADOPTED = '已检伤采用'
export const VOUCHER_INVALID = '改派失效'
export type VoucherStatus = typeof VOUCHER_PENDING | typeof VOUCHER_ADOPTED | typeof VOUCHER_INVALID

export const HOSPITAL_ORDER = [HOSPITAL_A, HOSPITAL_B]

export function groupForDestination(destination: string): string {
  if (destination === HOSPITAL_A) return 'A候车组'
  if (destination === HOSPITAL_B) return 'B候车组'
  return `${destination}候车组`
}

export interface Actor {
  id: string
  name: string
  group: string
  device: string
  role: string
}

export const ACTOR_ZHOU: Actor = {
  id: 'actor-zhou-01',
  name: '周宁',
  group: 'A候车组',
  device: '原手机（A组值守终端）',
  role: '手机值守员',
}

export const ACTOR_WU: Actor = {
  id: 'actor-wu-01',
  name: '吴凯',
  group: 'B候车组',
  device: 'B组手机（医院B值守终端）',
  role: '手机值守员',
}

export const ACTOR_LIN: Actor = {
  id: 'actor-lin-01',
  name: '林检伤',
  group: '检伤分类组',
  device: '检伤工作站',
  role: '检伤分类员',
}

export const ACTOR_LIST: Actor[] = [ACTOR_ZHOU, ACTOR_WU, ACTOR_LIN]

export function resolveActor(actor: Actor | string | undefined): Actor {
  if (!actor) return ACTOR_ZHOU
  if (typeof actor === 'string') {
    return ACTOR_LIST.find((item) => item.id === actor)
      ?? { id: actor, name: actor, group: '临时值守组', device: '临时终端', role: '手机值守员' }
  }
  return actor
}

export interface Reassignment {
  id: string
  orderId: string
  fromDestination: string
  toDestination: string
  fromGroup: string
  toGroup: string
  reason: string
  operator: string
  at: string
}

export type NoticeKind = '原单通知' | '领单确认' | '改派通知' | '接车完成' | '领取冲突' | '手势防护'

export interface HandoverNotice {
  id: string
  orderId: string
  kind: NoticeKind
  title: string
  body: string
  at: string
  actor?: string
}

export interface VoucherEvent {
  at: string
  type: string
  text: string
}

export interface PickupRecord {
  voucherId: string
  orderId: string
  claimant: Actor
  operator: string
  transportMethod: string
  vehicleNo: string
  /** 实际接车时的目的地院快照，签认后不可变 */
  pickupDestination: string
  pickupGroup: string
  at: string
}

export type AttemptResult = '可办' | '成功' | '拒绝'

export interface PickupAttempt {
  id: string
  orderId: string
  voucherId?: string
  actor: Actor
  at: string
  result: AttemptResult
  code: string
  message: string
}

export interface DecisionOption {
  key: 'original' | 'reclaim'
  label: string
  allowed: boolean
  reason: string
}

export interface HandoverDecision {
  id: string
  orderId: string
  at: string
  title: string
  question: string
  options: DecisionOption[]
  chosen: 'original' | 'reclaim'
  conclusion: string
  relatedVoucherIds: string[]
}

export interface PickupVoucher {
  id: string
  orderId: string
  casualtyId: string
  casualtyName: string
  claimant: Actor
  /** 领单确认发出时间 */
  issuedAt: string
  /** 领取瞬间的目的地院快照（原凭条证据） */
  destinationAtIssue: string
  groupAtIssue: string
  vehicleNo?: string
  status: VoucherStatus
  transportMethod?: string
  adoptedAt?: string
  pickup?: PickupRecord
  invalidatedAt?: string
  invalidateReason?: string
  decisionId?: string
  events: VoucherEvent[]
}

export interface HandoverOrder {
  id: string
  transportNo: string
  casualtyId: string
  casualtyName: string
  /** 当前目的地院（改派会更新） */
  destination: string
  /** 当前候车分组（随目的地派生） */
  group: string
  waitingStatus: WaitingStatus
  queuePosition: number
  priority: string
  vehicleNo?: string
  note?: string
  revision: number
  createdAt: string
  updatedAt: string
  voucherIds: string[]
  activeVoucherId: string | null
  pickup?: PickupRecord
  reassignments: Reassignment[]
}

export type GestureDecision = 'tap-claim' | 'ignored-scroll' | 'mismatch-abort' | 'cancelled'

export interface GestureGuardEvent {
  id: string
  at: string
  orderId: string
  releaseOrderId: string | null
  capturedColumnKey: string
  releaseColumnKey: string | null
  moved: boolean
  decision: GestureDecision
  detail: string
}

export interface HandoverState {
  schemaVersion: 1
  orders: HandoverOrder[]
  vouchers: PickupVoucher[]
  attempts: PickupAttempt[]
  decisions: HandoverDecision[]
  notices: HandoverNotice[]
  gestureLog: GestureGuardEvent[]
  lastFocusVoucherId: string | null
  seq: {
    notice: number
    attempt: number
    decision: number
    reassignment: number
    gesture: number
  }
  updatedAt: string
}

export interface ActionOutcome {
  ok: boolean
  code: string
  message: string
}

export interface ClaimOutcome extends ActionOutcome {
  voucher?: PickupVoucher
  order?: HandoverOrder
}

export interface ReassignOutcome extends ActionOutcome {
  mode?: 'moved-claimable' | 'invalidated-pending-claim' | 'after-pickup'
  voucher?: PickupVoucher
  decision?: HandoverDecision
  order?: HandoverOrder
}

export interface PickupOutcome extends ActionOutcome {
  attempt?: PickupAttempt
  voucher?: PickupVoucher
  order?: HandoverOrder
  pickup?: PickupRecord
}

export interface BoardColumn {
  key: string
  destination: string
  status: WaitingStatus
  title: string
  orders: HandoverOrder[]
}

export function columnKey(destination: string, status: WaitingStatus): string {
  return `${destination}｜${status}`
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getMonth() + 1}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function nowIso(): string {
  return new Date().toISOString()
}

function nextId(state: HandoverState, kind: keyof HandoverState['seq'], prefix: string): string {
  state.seq[kind] += 1
  return `${prefix}-${String(state.seq[kind]).padStart(3, '0')}`
}

/** 首次打开时的示例现场：T41 待领、T42 已领未签、T43 在 A 列排队、T40 已接车留档。 */
export function createSeedState(now: string = '2026-12-06T08:30:00+08:00'): HandoverState {
  const t = (minute: number) => `2026-12-06T08:${String(minute).padStart(2, '0')}:00+08:00`

  const t40Voucher: PickupVoucher = {
    id: 'JCPZ-T40-01',
    orderId: 'T40',
    casualtyId: 'T40',
    casualtyName: 'T40 号伤员',
    claimant: ACTOR_ZHOU,
    issuedAt: t(50),
    destinationAtIssue: HOSPITAL_A,
    groupAtIssue: 'A候车组',
    vehicleNo: '救护A-09',
    status: VOUCHER_ADOPTED,
    transportMethod: '救护车',
    adoptedAt: t(58),
    pickup: {
      voucherId: 'JCPZ-T40-01',
      orderId: 'T40',
      claimant: ACTOR_ZHOU,
      operator: ACTOR_LIN.name,
      transportMethod: '救护车',
      vehicleNo: '救护A-09',
      pickupDestination: HOSPITAL_A,
      pickupGroup: 'A候车组',
      at: t(58),
    },
    events: [
      { at: t(50), type: '领取', text: '周宁（A候车组·原手机）触摸领取，凭条 JCPZ-T40-01 生成' },
      { at: t(58), type: '检伤采用', text: '林检伤登记转运方式「救护车」、车辆「救护A-09」后签认接车' },
    ],
  }

  const t42Voucher: PickupVoucher = {
    id: 'JCPZ-T42-01',
    orderId: 'T42',
    casualtyId: 'T42',
    casualtyName: 'T42 号伤员',
    claimant: ACTOR_ZHOU,
    issuedAt: t(24),
    destinationAtIssue: HOSPITAL_A,
    groupAtIssue: 'A候车组',
    vehicleNo: '救护A-07',
    status: VOUCHER_PENDING,
    events: [
      { at: t(24), type: '领取', text: '周宁（A候车组·原手机）触摸领取，领单确认已发，凭条 JCPZ-T42-01 生成' },
      { at: t(24), type: '确认', text: '领单确认已推送原手机与候车清单，等待检伤登记转运方式签认' },
    ],
  }

  const orders: HandoverOrder[] = [
    {
      id: 'T40',
      transportNo: 'TRAN-T40',
      casualtyId: 'T40',
      casualtyName: 'T40 号伤员',
      destination: HOSPITAL_A,
      group: 'A候车组',
      waitingStatus: WAITING_PICKED,
      queuePosition: 0,
      priority: '红色 · 危重',
      vehicleNo: '救护A-09',
      note: '已完成接车，凭条留档可查车辆与目的地。',
      revision: 3,
      createdAt: t(40),
      updatedAt: t(58),
      voucherIds: ['JCPZ-T40-01'],
      activeVoucherId: null,
      pickup: t40Voucher.pickup,
      reassignments: [],
    },
    {
      id: 'T41',
      transportNo: 'TRAN-T41',
      casualtyId: 'T41',
      casualtyName: 'T41 号伤员',
      destination: HOSPITAL_A,
      group: 'A候车组',
      waitingStatus: WAITING_CLAIMABLE,
      queuePosition: 0,
      priority: '黄色 · 优先',
      vehicleNo: '救护A-12',
      note: '医院A候车列，疑似多发伤，等待值守员触摸领取。',
      revision: 1,
      createdAt: t(12),
      updatedAt: t(12),
      voucherIds: [],
      activeVoucherId: null,
      reassignments: [],
    },
    {
      id: 'T42',
      transportNo: 'TRAN-T42',
      casualtyId: 'T42',
      casualtyName: 'T42 号伤员',
      destination: HOSPITAL_A,
      group: 'A候车组',
      waitingStatus: WAITING_CLAIMED,
      queuePosition: 0,
      priority: '红色 · 危重',
      vehicleNo: '救护A-07',
      note: '已由原手机周宁领取，领单确认已发，检伤尚未签认。',
      revision: 2,
      createdAt: t(10),
      updatedAt: t(24),
      voucherIds: ['JCPZ-T42-01'],
      activeVoucherId: 'JCPZ-T42-01',
      reassignments: [],
    },
    {
      id: 'T43',
      transportNo: 'TRAN-T43',
      casualtyId: 'T43',
      casualtyName: 'T43 号伤员',
      destination: HOSPITAL_A,
      group: 'A候车组',
      waitingStatus: WAITING_CLAIMABLE,
      queuePosition: 1,
      priority: '绿色 · 常规',
      vehicleNo: '救护A-15',
      note: '排队在 T42 卡片之后；T42 改派移走后会上移到原卡位。',
      revision: 1,
      createdAt: t(14),
      updatedAt: t(14),
      voucherIds: [],
      activeVoucherId: null,
      reassignments: [],
    },
    {
      id: 'T44',
      transportNo: 'TRAN-T44',
      casualtyId: 'T44',
      casualtyName: 'T44 号伤员',
      destination: HOSPITAL_A,
      group: 'A候车组',
      waitingStatus: WAITING_CLAIMABLE,
      queuePosition: 2,
      priority: '黄色 · 优先',
      vehicleNo: '救护A-18',
      note: '医院A同目的地还可领的单。',
      revision: 1,
      createdAt: t(16),
      updatedAt: t(16),
      voucherIds: [],
      activeVoucherId: null,
      reassignments: [],
    },
    {
      id: 'T45',
      transportNo: 'TRAN-T45',
      casualtyId: 'T45',
      casualtyName: 'T45 号伤员',
      destination: HOSPITAL_B,
      group: 'B候车组',
      waitingStatus: WAITING_CLAIMABLE,
      queuePosition: 0,
      priority: '黄色 · 优先',
      vehicleNo: '救护B-02',
      note: '医院B候车列可领单。',
      revision: 1,
      createdAt: t(18),
      updatedAt: t(18),
      voucherIds: [],
      activeVoucherId: null,
      reassignments: [],
    },
  ]

  return {
    schemaVersion: 1,
    orders,
    vouchers: [t40Voucher, t42Voucher],
    attempts: [],
    decisions: [],
    notices: [
      {
        id: 'N-T42-01',
        orderId: 'T42',
        kind: '原单通知',
        title: '原单下达：T42 → 医院A',
        body: '转运单 T42（伤员 T42）目的地院为医院A，等候状态进入 A 候车组交接列，车辆 救护A-07。',
        at: t(10),
      },
      {
        id: 'N-T41-01',
        orderId: 'T41',
        kind: '原单通知',
        title: '原单下达：T41 → 医院A',
        body: '转运单 T41（伤员 T41）目的地院为医院A，等待 A 组手机值守员触摸领取。',
        at: t(12),
      },
      {
        id: 'N-T42-02',
        orderId: 'T42',
        kind: '领单确认',
        title: '领单确认已发：T42 / JCPZ-T42-01',
        body: '周宁（A候车组·原手机）已领取 T42，检伤接车凭条 JCPZ-T42-01 已生成；检伤未签认前暂不能办成检伤接车。',
        at: t(24),
        actor: ACTOR_ZHOU.name,
      },
    ],
    gestureLog: [],
    lastFocusVoucherId: null,
    seq: { notice: 3, attempt: 0, decision: 0, reassignment: 0, gesture: 0 },
    updatedAt: now,
  }
}

function findOrder(state: HandoverState, orderId: string): HandoverOrder | undefined {
  return state.orders.find((order) => order.id === orderId)
}

function findVoucher(state: HandoverState, voucherId: string): PickupVoucher | undefined {
  return state.vouchers.find((voucher) => voucher.id === voucherId)
}

/**
 * 原子领取：在同一临界区内完成「校验 + 建凭条 + 回写候车清单」。
 * 并发调用由服务层互斥串行化；这里的状态检查是最后一道防线，
 * 保证同一伤员永远只有一张有效接车凭条。
 */
export function claimInState(
  state: HandoverState,
  orderId: string,
  actor: Actor,
  at: string = nowIso(),
): ClaimOutcome {
  const order = findOrder(state, orderId)
  if (!order) {
    return { ok: false, code: 'ORDER_NOT_FOUND', message: `候车清单中没有转运单 ${orderId}` }
  }
  if (order.waitingStatus === WAITING_PICKED || order.pickup) {
    return {
      ok: false,
      code: 'ALREADY_PICKED',
      message: `${order.id} 已完成检伤接车（实际接车医院：${order.pickup?.pickupDestination ?? order.destination}），不能重复领取。`,
      order,
    }
  }
  if (order.activeVoucherId) {
    const active = findVoucher(state, order.activeVoucherId)
    if (active && active.status === VOUCHER_PENDING) {
      return {
        ok: false,
        code: 'ALREADY_CLAIMED',
        message: `${order.id} 已由 ${active.claimant.name}（${active.claimant.group}）领取，凭条 ${active.id} 已有效生成；同一伤员只产生一张有效接车凭条。`,
        voucher: active,
        order,
      }
    }
  }
  if (order.waitingStatus !== WAITING_CLAIMABLE) {
    return {
      ok: false,
      code: 'NOT_CLAIMABLE',
      message: `${order.id} 当前等候状态为「${order.waitingStatus}」，不在可领取列。`,
      order,
    }
  }

  const suffix = state.vouchers.filter((voucher) => voucher.orderId === order.id).length + 1
  const voucherId = `JCPZ-${order.id}-${String(suffix).padStart(2, '0')}`
  const voucher: PickupVoucher = {
    id: voucherId,
    orderId: order.id,
    casualtyId: order.casualtyId,
    casualtyName: order.casualtyName,
    claimant: { ...actor },
    issuedAt: at,
    destinationAtIssue: order.destination,
    groupAtIssue: order.group,
    vehicleNo: order.vehicleNo,
    status: VOUCHER_PENDING,
    events: [
      {
        at,
        type: '领取',
        text: `${actor.name}（${actor.group}·${actor.device}）逐张触摸领取 ${order.id}，检伤接车凭条 ${voucherId} 生成，领单确认已发`,
      },
    ],
  }
  state.vouchers.push(voucher)
  order.voucherIds.push(voucherId)
  order.activeVoucherId = voucherId
  order.waitingStatus = WAITING_CLAIMED
  order.revision += 1
  order.updatedAt = at
  state.lastFocusVoucherId = voucherId
  state.notices.unshift({
    id: nextId(state, 'notice', 'N'),
    orderId: order.id,
    kind: '领单确认',
    title: `领单确认已发：${order.id} / ${voucherId}`,
    body: `${actor.name}（${actor.group}）已领取 ${order.id}（目的地 ${order.destination}）。检伤页登记转运方式后即可签认接车，结果回写候车清单。`,
    at,
    actor: actor.name,
  })
  state.updatedAt = at
  return {
    ok: true,
    code: 'CLAIMED',
    message: `已领取 ${order.id}，检伤接车凭条 ${voucherId} 已生成（领取人：${actor.name}）。`,
    voucher,
    order,
  }
}

/**
 * 改派：把转运单搬到另一目的地/候车分组，并按是否已检伤签认执行不同规则。
 */
export function reassignInState(
  state: HandoverState,
  orderId: string,
  toDestination: string,
  opts: { reason?: string; operator?: string; at?: string } = {},
): ReassignOutcome {
  const at = opts.at ?? nowIso()
  const reason = opts.reason?.trim() || '指挥中心根据医院床位与收治能力下达改派'
  const operator = opts.operator?.trim() || '指挥调度'
  const order = findOrder(state, orderId)
  if (!order) {
    return { ok: false, code: 'ORDER_NOT_FOUND', message: `候车清单中没有转运单 ${orderId}` }
  }
  if (toDestination.trim() === order.destination.trim()) {
    return { ok: false, code: 'SAME_DESTINATION', message: `${order.id} 当前目的地已是 ${order.destination}，无需改派。`, order }
  }

  const fromDestination = order.destination
  const fromGroup = order.group
  const toGroup = groupForDestination(toDestination)
  const reassignment: Reassignment = {
    id: nextId(state, 'reassignment', `GP-${order.id}`),
    orderId: order.id,
    fromDestination,
    toDestination,
    fromGroup,
    toGroup,
    reason,
    operator,
    at,
  }
  order.reassignments.push(reassignment)

  const baseNotice: HandoverNotice = {
    id: nextId(state, 'notice', 'N'),
    orderId: order.id,
    kind: '改派通知',
    title: `改派通知：${order.id} ${fromDestination} → ${toDestination}`,
    body: `改派原因：${reason}。操作人：${operator}。`,
    at,
    actor: operator,
  }

  // 情形一：已经检伤采用并实际接车 —— 实际接车快照不可变，只追加后续改派。
  if (order.waitingStatus === WAITING_PICKED || order.pickup) {
    const pickup = order.pickup
    order.destination = toDestination
    order.group = toGroup
    order.revision += 1
    order.updatedAt = at
    baseNotice.body += ` 该单于 ${formatDateTime(pickup?.at ?? at)} 已在 ${pickup?.pickupDestination ?? fromDestination} 完成实际接车（凭条 ${pickup?.voucherId ?? '—'}，车辆 ${pickup?.vehicleNo ?? '—'}，转运方式 ${pickup?.transportMethod ?? '—'}）；本次改派只更新后续目的地为 ${toDestination}，此前实际接车医院 ${fromDestination} 的记录永久保留可查。`
    state.notices.unshift(baseNotice)
    state.updatedAt = at
    return {
      ok: true,
      code: 'REASSIGNED_AFTER_PICKUP',
      mode: 'after-pickup',
      message: `${order.id} 已接车后改派至 ${toDestination}；实际接车医院 ${fromDestination} 的凭条与车辆记录保持不变。`,
      order,
    }
  }

  // 情形二：已有领单但检伤未签认 —— 原凭条失效，新列重新领取。
  if (order.activeVoucherId) {
    const voucher = findVoucher(state, order.activeVoucherId)
    if (voucher && voucher.status === VOUCHER_PENDING) {
      voucher.status = VOUCHER_INVALID
      voucher.invalidatedAt = at
      voucher.invalidateReason = `改派至 ${toDestination}（${toGroup}）：领单与 ${fromGroup} 候车列绑定，检伤尚未签认，原凭条不能凭原领单完成接车。`
      voucher.events.push({
        at,
        type: '改派失效',
        text: `转运单改派 ${fromDestination} → ${toDestination}，原凭条 ${voucher.id} 标记「改派失效」并留档；需由 ${toGroup} 重新领取。`,
      })

      const decision: HandoverDecision = {
        id: nextId(state, 'decision', `QS-${order.id}`),
        orderId: order.id,
        at,
        title: `改派交接取舍：${order.id} 原凭条能否继续接车`,
        question: `${order.id} 已由 ${voucher.claimant.name}（${voucher.claimant.group}，${voucher.claimant.device}）领取，领单确认 ${formatDateTime(voucher.issuedAt)} 已发，但检伤尚未签认；此刻转运单被改派到 ${toDestination}（${toGroup}）。原凭条 ${voucher.id}（领单时目的地快照：${voucher.destinationAtIssue}）是否仍可凭原领单完成检伤接车？`,
        options: [
          {
            key: 'original',
            label: `凭原领单 ${voucher.id} 在原手机（${fromGroup}）继续办理接车`,
            allowed: false,
            reason: `领单关系绑定 ${fromDestination}/${fromGroup} 候车列；单已搬到 ${toDestination}/${toGroup}，原列不再持有该伤员，检伤无法按原交接闭环签认，强行办理会出现一单人两组、两张有效凭条。`,
          },
          {
            key: 'reclaim',
            label: `原凭条留档失效，交 ${toGroup} 在新列重新触摸领取`,
            allowed: true,
            reason: `原凭条作为证据保留（仍可查领取人、领单时医院 ${voucher.destinationAtIssue} 与车辆 ${voucher.vehicleNo ?? '—'}）；${toGroup} 领取后生成新凭条，检伤只采用新凭条，保证同一伤员只有一张有效接车凭条、只有一人可办。`,
          },
        ],
        chosen: 'reclaim',
        conclusion: `取舍结果：${order.id} 被搬到另一列后，不能凭原领单 ${voucher.id} 完成接车；原凭条标记「改派失效」供原手机与 ${toGroup} 双方查询，T42 须由 ${toGroup} 重新领取并生成新凭条后方可检伤签认。`,
        relatedVoucherIds: [voucher.id],
      }
      state.decisions.unshift(decision)
      voucher.decisionId = decision.id

      order.activeVoucherId = null
      order.waitingStatus = WAITING_CLAIMABLE
      order.destination = toDestination
      order.group = toGroup
      order.queuePosition = Math.max(-1, ...state.orders
        .filter((item) => item.destination === toDestination && item.waitingStatus === WAITING_CLAIMABLE)
        .map((item) => item.queuePosition)) + 1
      order.revision += 1
      order.updatedAt = at

      baseNotice.body += ` 该单领单已确认但检伤未签：原凭条 ${voucher.id}（领取人 ${voucher.claimant.name}，领单时目的地 ${voucher.destinationAtIssue}）随原列失效，不能凭原领单完成接车；${toGroup} 需在「${toDestination} · ${WAITING_CLAIMABLE}」列重新触摸领取。取舍记录 ${decision.id} 双方可查。`
      state.notices.unshift(baseNotice)
      state.updatedAt = at
      return {
        ok: true,
        code: 'REASSIGNED_PENDING_CLAIM_INVALIDATED',
        mode: 'invalidated-pending-claim',
        message: `${order.id} 已改派至 ${toDestination}；原凭条 ${voucher.id} 失效留档，须由 ${toGroup} 重新领取。`,
        voucher,
        decision,
        order,
      }
    }
  }

  // 情形三：本来就在待领取列，直接换列。
  order.destination = toDestination
  order.group = toGroup
  order.queuePosition = Math.max(-1, ...state.orders
    .filter((item) => item.destination === toDestination && item.waitingStatus === WAITING_CLAIMABLE)
    .map((item) => item.queuePosition)) + 1
  order.revision += 1
  order.updatedAt = at
  state.notices.unshift(baseNotice)
  state.updatedAt = at
  return {
    ok: true,
    code: 'REASSIGNED_CLAIMABLE',
    mode: 'moved-claimable',
    message: `${order.id} 已移到 ${toDestination}（${toGroup}）的待领取列。`,
    order,
  }
}

/** 接车资格核验（“各试一次接车”的试办动作），每次尝试都留审计记录。 */
export function probePickupInState(
  state: HandoverState,
  orderId: string,
  voucherId: string | undefined,
  actor: Actor,
  at: string = nowIso(),
): PickupOutcome {
  const order = findOrder(state, orderId)
  if (!order) {
    return { ok: false, code: 'ORDER_NOT_FOUND', message: `没有转运单 ${orderId}` }
  }
  const voucher = voucherId
    ? findVoucher(state, voucherId)
    : (order.activeVoucherId ? findVoucher(state, order.activeVoucherId) : undefined)
      ?? [...state.vouchers].reverse().find((item) => item.orderId === orderId)
  if (voucher && voucher.orderId !== orderId) {
    return { ok: false, code: 'VOUCHER_ORDER_MISMATCH', message: `凭条 ${voucher.id} 不属于 ${orderId}` }
  }

  const attemptBase = {
    id: nextId(state, 'attempt', 'JT'),
    orderId,
    voucherId: voucher?.id,
    actor: { ...actor },
    at,
  }

  const reject = (code: string, message: string): PickupOutcome => {
    const attempt: PickupAttempt = { ...attemptBase, result: '拒绝', code, message }
    state.attempts.unshift(attempt)
    state.updatedAt = at
    return { ok: false, code, message, attempt, voucher, order }
  }

  if (!voucher) {
    return reject(
      'NO_VOUCHER',
      `${orderId} 还没有检伤接车凭条：请由 ${order.group} 的手机值守员在「${order.destination} · ${WAITING_CLAIMABLE}」列先触摸领取。`,
    )
  }
  if (voucher.status === VOUCHER_INVALID) {
    return reject(
      'VOUCHER_SUPERSEDED',
      `${orderId} 的原凭条 ${voucher.id} 已随改派失效（领单时目的地 ${voucher.destinationAtIssue}/${voucher.groupAtIssue}，现目的地 ${order.destination}/${order.group}）：检伤未签认，不能凭原领单完成接车；只能交 ${order.group} 重新领取（新凭条）后办理。取舍记录 ${voucher.decisionId ?? '—'} 与原凭条双方可查。`,
    )
  }
  if (voucher.status === VOUCHER_ADOPTED || voucher.pickup) {
    const pickup = voucher.pickup
    return reject(
      'ALREADY_ADOPTED',
      `凭条 ${voucher.id} 已被检伤采用并完成接车：实际接车医院 ${pickup?.pickupDestination ?? voucher.destinationAtIssue}，转运方式 ${pickup?.transportMethod ?? voucher.transportMethod ?? '—'}，车辆 ${pickup?.vehicleNo ?? voucher.vehicleNo ?? '—'}，无需重复办理。`,
    )
  }
  if (voucher.status !== VOUCHER_PENDING || order.activeVoucherId !== voucher.id) {
    return reject('VOUCHER_NOT_ACTIVE', `凭条 ${voucher.id} 当前不是有效待签认状态，不能办理接车。`)
  }
  if (order.destination !== voucher.destinationAtIssue || order.group !== voucher.groupAtIssue) {
    return reject(
      'VOUCHER_COLUMN_MOVED',
      `凭条 ${voucher.id} 的领单列（${voucher.destinationAtIssue}/${voucher.groupAtIssue}）与当前列（${order.destination}/${order.group}）不一致，按改派规则原凭条不能继续办理。`,
    )
  }

  const message = `凭条 ${voucher.id} 有效：${actor.name} 可在检伤页登记转运方式与车辆后签认接车，签认结果将回写候车清单。`
  const attempt: PickupAttempt = { ...attemptBase, result: '可办', code: 'ELIGIBLE', message }
  state.attempts.unshift(attempt)
  state.updatedAt = at
  return { ok: true, code: 'ELIGIBLE', message, attempt, voucher, order }
}

export interface AdoptPayload {
  transportMethod: string
  vehicleNo?: string
  operator?: string
  at?: string
}

/** 检伤分类登记转运方式 → 采用凭条、完成接车并把结果回写候车清单。 */
export function adoptVoucherInState(
  state: HandoverState,
  voucherId: string,
  payload: AdoptPayload,
  actor: Actor = ACTOR_LIN,
): PickupOutcome {
  const at = payload.at ?? nowIso()
  const voucher = findVoucher(state, voucherId)
  if (!voucher) {
    return { ok: false, code: 'VOUCHER_NOT_FOUND', message: `没有找到检伤接车凭条 ${voucherId}` }
  }
  const order = findOrder(state, voucher.orderId)
  if (!order) {
    return { ok: false, code: 'ORDER_NOT_FOUND', message: `凭条 ${voucherId} 关联的转运单不存在` }
  }
  const method = payload.transportMethod?.trim() ?? ''
  if (!method) {
    return { ok: false, code: 'METHOD_REQUIRED', message: '检伤分类登记转运方式后才能签认接车（如：救护车、担架转运）。', voucher, order }
  }

  const probe = probePickupInState(state, order.id, voucher.id, actor, at)
  if (!probe.ok) {
    // 资格核验已写入拒绝尝试记录。
    return probe
  }

  const vehicleNo = payload.vehicleNo?.trim() || voucher.vehicleNo || order.vehicleNo || '未登记车辆'
  const operator = payload.operator?.trim() || actor.name
  const pickup: PickupRecord = {
    voucherId: voucher.id,
    orderId: order.id,
    claimant: { ...voucher.claimant },
    operator,
    transportMethod: method,
    vehicleNo,
    pickupDestination: order.destination,
    pickupGroup: order.group,
    at,
  }
  voucher.status = VOUCHER_ADOPTED
  voucher.transportMethod = method
  voucher.vehicleNo = vehicleNo
  voucher.adoptedAt = at
  voucher.pickup = pickup
  voucher.events.push({ at, type: '检伤采用', text: `检伤登记转运方式「${method}」、车辆「${vehicleNo}」（${operator}），凭条被采用并完成接车` })

  order.waitingStatus = WAITING_PICKED
  order.pickup = pickup
  order.vehicleNo = vehicleNo
  order.revision += 1
  order.updatedAt = at

  state.attempts.unshift({
    id: nextId(state, 'attempt', 'JT'),
    orderId: order.id,
    voucherId: voucher.id,
    actor: { ...actor },
    at,
    result: '成功',
    code: 'PICKUP_CONFIRMED',
    message: `检伤已采用凭条 ${voucher.id}：${order.id} 按「${method}」由车辆 ${vehicleNo} 在 ${pickup.pickupDestination} 接车，结果已回写候车清单。`,
  })
  state.notices.unshift({
    id: nextId(state, 'notice', 'N'),
    orderId: order.id,
    kind: '接车完成',
    title: `接车完成回写：${order.id} / ${voucher.id}`,
    body: `转运方式「${method}」，车辆 ${vehicleNo}，实际接车医院 ${pickup.pickupDestination}（${pickup.pickupGroup}）；领取人 ${voucher.claimant.name}（${voucher.claimant.group}），检伤签认 ${operator}。候车清单状态已更新为「${WAITING_PICKED}」。`,
    at,
    actor: operator,
  })
  state.updatedAt = at
  return {
    ok: true,
    code: 'PICKUP_CONFIRMED',
    message: `${order.id} 检伤接车已办成：凭条 ${voucher.id} 已采用，${method} / ${vehicleNo} / 实际接车医院 ${pickup.pickupDestination}，结果已回写候车清单。`,
    voucher,
    order,
    pickup,
  }
}

export function logGestureInState(state: HandoverState, event: Omit<GestureGuardEvent, 'id' | 'at'> & { at?: string }): GestureGuardEvent {
  const full: GestureGuardEvent = {
    ...event,
    at: event.at ?? nowIso(),
    id: nextId(state, 'gesture', 'GS'),
  }
  state.gestureLog.unshift(full)
  if (state.gestureLog.length > 50) state.gestureLog.length = 50
  state.updatedAt = full.at
  return full
}

/** 候车视图分组：目的地 × 等候状态，组内按队列位置排序。 */
export function buildBoardColumns(state: HandoverState): BoardColumn[] {
  const destinations = [...new Set([...HOSPITAL_ORDER, ...state.orders.map((order) => order.destination)])]
  const columns: BoardColumn[] = []
  for (const destination of destinations) {
    for (const status of WAITING_STATUSES) {
      const orders = state.orders
        .filter((order) => order.destination === destination && order.waitingStatus === status)
        .sort((a, b) => a.queuePosition - b.queuePosition || a.id.localeCompare(b.id))
      if (orders.length > 0) {
        columns.push({
          key: columnKey(destination, status),
          destination,
          status,
          title: `${destination} · ${status}`,
          orders,
        })
      }
    }
  }
  return columns
}

export function pendingVouchers(state: HandoverState): PickupVoucher[] {
  return state.vouchers
    .filter((voucher) => voucher.status === VOUCHER_PENDING)
    .sort((a, b) => (a.issuedAt < b.issuedAt ? 1 : -1))
}

export function boardCounts(state: HandoverState): { claimable: number; claimed: number; picked: number; pendingVouchers: number; invalidVouchers: number } {
  return {
    claimable: state.orders.filter((o) => o.waitingStatus === WAITING_CLAIMABLE).length,
    claimed: state.orders.filter((o) => o.waitingStatus === WAITING_CLAIMED).length,
    picked: state.orders.filter((o) => o.waitingStatus === WAITING_PICKED).length,
    pendingVouchers: state.vouchers.filter((v) => v.status === VOUCHER_PENDING).length,
    invalidVouchers: state.vouchers.filter((v) => v.status === VOUCHER_INVALID).length,
  }
}
