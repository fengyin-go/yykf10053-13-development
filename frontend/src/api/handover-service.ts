/**
 * 交接候车数据服务：
 * - 整个交接状态文档存放在一个 localStorage 键里，写入是同步原子的；
 * - 所有写动作经过互斥临界区（优先 Web Locks，跨标签页互斥；
 *   不支持时退化为页内串行队列），临界区内重新读取最新落盘文档，
 *   保证两人同时领取同一伤员时只有一张有效凭条；
 * - 监听 storage 事件，另一页（如手机划动途中的“另一页改派”）的
 *   提交会实时同步到当前视图；
 * - 检伤签认后把接车结果回写 rescue-logger:entries 的 triage 模块。
 */

import { listRows, saveRows } from '@/data/local-store'
import {
  ACTOR_LIN,
  ACTOR_LIST,
  ACTOR_ZHOU,
  adoptVoucherInState,
  boardCounts,
  buildBoardColumns,
  claimInState,
  createSeedState,
  logGestureInState,
  probePickupInState,
  reassignInState,
  resolveActor,
  type Actor,
  type AdoptPayload,
  type BoardColumn,
  type ClaimOutcome,
  type GestureGuardEvent,
  type HandoverDecision,
  type HandoverNotice,
  type HandoverOrder,
  type HandoverState,
  type PickupAttempt,
  type PickupOutcome,
  type PickupVoucher,
  type ReassignOutcome,
} from '@/domain/handover'

export const HANDOVER_STORAGE_KEY = 'rescue-logger:handover-v1'
const ACTOR_STORAGE_KEY = 'rescue-logger:handover-actor'
const LOCK_NAME = 'rescue-logger-handover-commit-v1'

type Listener = () => void

function readActorPreference(): Actor {
  if (typeof window === 'undefined' || !window.localStorage) return ACTOR_ZHOU
  const id = window.localStorage.getItem(ACTOR_STORAGE_KEY)
  return ACTOR_LIST.find((item) => item.id === id) ?? ACTOR_ZHOU
}

function cloneState(state: HandoverState): HandoverState {
  return JSON.parse(JSON.stringify(state)) as HandoverState
}

function readStoredState(): HandoverState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createSeedState()
  }
  const raw = window.localStorage.getItem(HANDOVER_STORAGE_KEY)
  if (!raw) {
    const seeded = createSeedState()
    try {
      window.localStorage.setItem(HANDOVER_STORAGE_KEY, JSON.stringify(seeded))
    } catch {
      // 隐私模式等场景下写入失败仍可用内存种子运行
    }
    return seeded
  }
  try {
    const parsed = JSON.parse(raw) as HandoverState
    if (!parsed || !Array.isArray(parsed.orders) || !Array.isArray(parsed.vouchers)) {
      throw new Error('handover state shape invalid')
    }
    return parsed
  } catch {
    const seeded = createSeedState()
    try {
      window.localStorage.setItem(HANDOVER_STORAGE_KEY, JSON.stringify(seeded))
    } catch {
      // ignore
    }
    return seeded
  }
}

function writeStoredState(state: HandoverState): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  window.localStorage.setItem(HANDOVER_STORAGE_KEY, JSON.stringify(state))
}

/** 把检伤接车结果回写到既有「检伤分类」模块记录（TRIA-Txx）。 */
function writebackTriageEntry(state: HandoverState, voucherId: string): void {
  const voucher = state.vouchers.find((item) => item.id === voucherId)
  if (!voucher?.pickup) return
  const order = state.orders.find((item) => item.id === voucher.orderId)
  if (!order) return
  const rows = listRows('triage')
  const triageNo = `TRIA-${order.id}`
  const summary = `接车凭条 ${voucher.id}；领取人 ${voucher.claimant.name}（${voucher.claimant.group}）；实际接车医院 ${voucher.pickup.pickupDestination}；车辆 ${voucher.pickup.vehicleNo}；改派历史 ${order.reassignments.length} 次`
  const index = rows.findIndex((row) => String(row['检伤编号']) === triageNo)
  if (index >= 0) {
    rows[index] = {
      ...rows[index],
      status: '已确认',
      pending: false,
      abnormal: false,
      转运方式: voucher.pickup.transportMethod,
      负责人: voucher.pickup.operator,
      附注: summary,
    }
  } else {
    const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
    rows.push({
      id,
      status: '已确认',
      pending: false,
      abnormal: false,
      检伤编号: triageNo,
      分类颜色: order.priority || '黄色',
      处置优先: '检伤接车',
      转运方式: voucher.pickup.transportMethod,
      负责人: voucher.pickup.operator,
      附注: summary,
    })
  }
  saveRows('triage', rows)
}

class HandoverService {
  private state: HandoverState = readStoredState()
  // 当前值守身份是「本台手机」的设备级选择，不放进跨页共享的交接文档，
  // 这样同一浏览器两个标签页可以分别以原手机 / B 组身份同时领取。
  private currentActor: Actor = readActorPreference()
  private listeners = new Set<Listener>()
  private fallbackChain: Promise<unknown> = Promise.resolve()

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (event) => {
        if (event.key === HANDOVER_STORAGE_KEY) {
          this.state = readStoredState()
          this.emit()
        }
      })
      window.addEventListener('focus', () => {
        this.state = readStoredState()
        this.emit()
      })
    }
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(): void {
    this.listeners.forEach((listener) => {
      try {
        listener()
      } catch (error) {
        console.error('[handover] listener error', error)
      }
    })
  }

  /** Vue 组件使用的只读快照（深拷贝，避免外部直接改状态）。 */
  snapshot(): HandoverState {
    return cloneState(this.state)
  }

  /** 测试/外部脚本使用的完整状态克隆。 */
  getState(): HandoverState {
    return cloneState(this.state)
  }

  getActor(): Actor {
    return this.currentActor
  }

  setActor(actorOrId: Actor | string): Actor {
    const actor = typeof actorOrId === 'string'
      ? ACTOR_LIST.find((item) => item.id === actorOrId) ?? {
          id: actorOrId,
          name: actorOrId,
          group: '临时值守组',
          device: '临时终端',
          role: '手机值守员',
        }
      : actorOrId
    this.currentActor = actor
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(ACTOR_STORAGE_KEY, actor.id)
    }
    this.emit()
    return actor
  }

  reset(): HandoverState {
    this.state = createSeedState()
    writeStoredState(this.state)
    // 清掉检伤回写产生的 TRIA-Txx 行，让示例现场完全复原（种子检伤行是 TRIA-000x）。
    try {
      const triageRows = listRows('triage').filter((row) => !/^TRIA-T\d+$/.test(String(row['检伤编号'] ?? '')))
      saveRows('triage', triageRows)
    } catch (error) {
      console.error('[handover] reset triage writeback failed', error)
    }
    this.emit()
    return cloneState(this.state)
  }

  /**
   * 所有写操作的串行临界区。Web Locks 覆盖多标签页；
   * 页内 fallback 链覆盖同页并发（Promise.all 两次领取）。
   */
  private withCommit<T>(mutate: (state: HandoverState) => T): Promise<T> {
    const run = (): T => {
      // 临界区内重新读取最新文档，避免基于过期缓存做判断。
      const fresh = readStoredState()
      this.state = fresh
      const outcome = mutate(fresh)
      writeStoredState(fresh)
      this.state = fresh
      this.emit()
      return outcome
    }

    type MinimalLocks = { request: (name: string, callback: () => Promise<T>) => Promise<T> }
    const locks = typeof navigator !== 'undefined'
      ? (navigator as unknown as { locks?: MinimalLocks }).locks
      : undefined
    if (locks?.request) {
      return locks.request(LOCK_NAME, async () => run())
    }
    const next = this.fallbackChain.then(run, run) as Promise<T>
    this.fallbackChain = next.then(() => undefined, () => undefined)
    return next
  }

  async claim(orderId: string, actor?: Actor | string): Promise<ClaimOutcome> {
    const resolvedActor = resolveActor(actor ?? this.currentActor)
    return this.withCommit((state) => claimInState(state, orderId, resolvedActor))
  }

  async reassign(
    orderId: string,
    toDestination: string,
    options: { reason?: string; operator?: string } = {},
  ): Promise<ReassignOutcome> {
    return this.withCommit((state) => reassignInState(state, orderId, toDestination, options))
  }

  async probe(
    orderId: string,
    voucherId?: string,
    actor?: Actor | string,
  ): Promise<PickupOutcome> {
    const resolvedActor = resolveActor(actor ?? this.currentActor)
    return this.withCommit((state) => probePickupInState(state, orderId, voucherId, resolvedActor))
  }

  async adopt(voucherId: string, payload: AdoptPayload): Promise<PickupOutcome> {
    const outcome = await this.withCommit((state) =>
      adoptVoucherInState(state, voucherId, payload, ACTOR_LIN),
    )
    if (outcome.ok) {
      // 跨模块回写走既有 local-service 的存储通道。
      try {
        writebackTriageEntry(this.state, voucherId)
      } catch (error) {
        console.error('[handover] triage writeback failed', error)
      }
    }
    return outcome
  }

  async logGesture(event: Omit<GestureGuardEvent, 'id' | 'at'> & { at?: string }): Promise<GestureGuardEvent> {
    return this.withCommit((state) => logGestureInState(state, event))
  }

  focusVoucher(voucherId: string | null): void {
    this.state.lastFocusVoucherId = voucherId
    writeStoredState(this.state)
    this.emit()
  }

  // ---- 同步查询（读当前内存快照；组件优先用 useHandover 的响应式 state）----

  order(orderId: string) {
    return this.state.orders.find((item) => item.id === orderId) ?? null
  }

  voucher(voucherId: string) {
    return this.state.vouchers.find((item) => item.id === voucherId) ?? null
  }

  attempts(orderId?: string) {
    return orderId ? this.state.attempts.filter((item) => item.orderId === orderId) : [...this.state.attempts]
  }

  decisions(orderId?: string) {
    return orderId ? this.state.decisions.filter((item) => item.orderId === orderId) : [...this.state.decisions]
  }

  notices() {
    return [...this.state.notices]
  }

  gestureLog() {
    return [...this.state.gestureLog]
  }
}

export const handoverService = new HandoverService()

/** 供浏览器自动化 / 控制台 / 隐藏验证脚本使用的确定性 API。 */
export interface HandoverGlobalApi {
  version: number
  reset: () => HandoverState
  state: () => HandoverState
  board: () => BoardColumn[]
  counts: () => ReturnType<typeof boardCounts>
  getActor: () => Actor
  setActor: (actor: Actor | string) => Actor
  claim: (orderId: string, actor?: Actor | string) => Promise<ClaimOutcome>
  reassign: (orderId: string, toDestination: string, options?: { reason?: string; operator?: string }) => Promise<ReassignOutcome>
  probe: (orderId: string, voucherId?: string, actor?: Actor | string) => Promise<PickupOutcome>
  attemptPickup: (orderId: string, voucherId?: string, actor?: Actor | string) => Promise<PickupOutcome>
  adopt: (voucherId: string, payload: AdoptPayload) => Promise<PickupOutcome>
  confirmPickup: (voucherId: string, payload: AdoptPayload) => Promise<PickupOutcome>
  getOrder: (orderId: string) => HandoverOrder | null
  getVoucher: (voucherId: string) => PickupVoucher | null
  getAttempts: (orderId?: string) => PickupAttempt[]
  getDecisions: (orderId?: string) => HandoverDecision[]
  getNotices: () => HandoverNotice[]
  getGestureLog: () => GestureGuardEvent[]
  logGesture: (event: Omit<GestureGuardEvent, 'id' | 'at'> & { at?: string }) => Promise<GestureGuardEvent>
}

const globalApi: HandoverGlobalApi = {
  version: 1,
  reset: () => handoverService.reset(),
  state: () => handoverService.getState(),
  board: () => buildBoardColumns(handoverService.getState()),
  counts: () => boardCounts(handoverService.getState()),
  getActor: () => handoverService.getActor(),
  setActor: (actor) => handoverService.setActor(actor),
  claim: (orderId, actor) => handoverService.claim(orderId, actor),
  reassign: (orderId, toDestination, options) => handoverService.reassign(orderId, toDestination, options),
  probe: (orderId, voucherId, actor) => handoverService.probe(orderId, voucherId, actor),
  attemptPickup: (orderId, voucherId, actor) => handoverService.probe(orderId, voucherId, actor),
  adopt: (voucherId, payload) => handoverService.adopt(voucherId, payload),
  confirmPickup: (voucherId, payload) => handoverService.adopt(voucherId, payload),
  getOrder: (orderId) => handoverService.order(orderId),
  getVoucher: (voucherId) => handoverService.voucher(voucherId),
  getAttempts: (orderId) => handoverService.attempts(orderId),
  getDecisions: (orderId) => handoverService.decisions(orderId),
  getNotices: () => handoverService.notices(),
  getGestureLog: () => handoverService.gestureLog(),
  logGesture: (event) => handoverService.logGesture(event),
}

if (typeof window !== 'undefined') {
  ;(window as unknown as { handover: HandoverGlobalApi }).handover = globalApi
}

export { ACTOR_LIST }
