<template>
  <section class="waiting-board" data-testid="waiting-board">
    <div class="ho-actor-bar">
      <div class="ho-actor-current" data-testid="current-actor">
        <span class="ho-actor-role">当前手机值守员</span>
        <strong>{{ currentActor.name }}</strong>
        <span>{{ currentActor.group }} · {{ currentActor.device }}</span>
      </div>
      <label class="ho-actor-switch">
        <span>切换值守身份（模拟原手机 / B组 / 检伤）</span>
        <select
          :value="currentActor.id"
          class="ho-select"
          data-testid="actor-select"
          @change="onActorChange"
        >
          <option v-for="actor in ACTOR_LIST" :key="actor.id" :value="actor.id" :data-testid="`actor-option-${actor.id}`">
            {{ actor.name }}｜{{ actor.group }}｜{{ actor.device }}
          </option>
        </select>
      </label>
      <div class="ho-counts" data-testid="board-counts">
        <span class="ho-count chip-claim">可领 {{ counts.claimable }}</span>
        <span class="ho-count chip-claimed">已领待接 {{ counts.claimed }}</span>
        <span class="ho-count chip-picked">已接车 {{ counts.picked }}</span>
      </div>
    </div>

    <p v-if="boardMessage" class="ho-board-message" :class="`msg-${boardMessage.type}`" data-testid="board-message" role="status">
      {{ boardMessage.text }}
    </p>

    <div class="ho-notices" data-testid="notice-list" aria-label="原单与改派通知">
      <article v-for="notice in sortedNotices" :key="notice.id" class="ho-notice" :class="`notice-${notice.kind}`" :data-testid="`notice-item-${notice.id}`">
        <span class="ho-notice-kind">{{ notice.kind }}</span>
        <div class="ho-notice-body">
          <strong>{{ notice.title }}</strong>
          <p>{{ notice.body }}</p>
          <time>{{ formatDateTime(notice.at) }}</time>
        </div>
      </article>
      <p v-if="!sortedNotices.length" class="empty-state">暂无原单与改派通知</p>
    </div>

    <div class="ho-board-grid" data-testid="board-grid">
      <div
        v-for="col in columns"
        :key="col.key"
        class="ho-column"
        :data-testid="`waiting-column`"
        :data-col-key="col.key"
      >
        <header class="ho-column-head" :class="`head-${col.status}`">
          <h3>{{ col.title }}</h3>
          <span class="ho-column-count" :data-testid="`column-count-${col.key}`">{{ col.orders.length }} 张</span>
        </header>
        <div class="ho-column-cards">
          <article
            v-for="order in col.orders"
            :key="order.id"
            class="ho-card"
            :class="[`card-status-${order.waitingStatus}`, { 'card-gesture-active': gestureOrderId === order.id }]"
            :data-testid="`order-card-${order.id}`"
            :data-order-id="order.id"
            :data-column-key="col.key"
            :data-status="order.waitingStatus"
            @pointerdown="onCardPointerDown($event, order, col)"
            @touchstart="onCardTouchStart($event, order, col)"
          >
            <header class="ho-card-head">
              <span class="ho-order-id" :data-testid="`card-order-id-${order.id}`">{{ order.id }}</span>
              <span class="ho-status-badge" :class="`status-${order.waitingStatus}`" :data-testid="`card-status-${order.id}`">
                {{ order.waitingStatus }}
              </span>
            </header>

            <dl class="ho-card-fields">
              <div><dt>伤员</dt><dd>{{ order.casualtyName }}</dd></div>
              <div>
                <dt>目的地院</dt>
                <dd class="ho-destination" :data-testid="`card-destination-${order.id}`">{{ order.destination }}</dd>
              </div>
              <div><dt>等候分组</dt><dd>{{ order.group }}</dd></div>
              <div><dt>优先级</dt><dd>{{ order.priority }}</dd></div>
              <div v-if="order.vehicleNo"><dt>车辆</dt><dd>{{ order.vehicleNo }}</dd></div>
            </dl>

            <div
              v-if="activeVoucherOf(order)"
              class="ho-claimer"
              :data-testid="`claimer-${order.id}`"
            >
              <span class="ho-claimer-label">已领取人</span>
              <strong>{{ activeVoucherOf(order)!.claimant.name }}</strong>
              <span>{{ activeVoucherOf(order)!.claimant.group }} · {{ activeVoucherOf(order)!.claimant.device }}</span>
              <span class="ho-voucher-ref" :data-testid="`card-voucher-${order.id}`">凭条 {{ activeVoucherOf(order)!.id }}</span>
              <span class="ho-voucher-state" :class="`voucher-${activeVoucherOf(order)!.status}`">{{ activeVoucherOf(order)!.status }}</span>
            </div>

            <div v-if="order.pickup" class="ho-pickup-result" :data-testid="`pickup-result-${order.id}`">
              <span class="ho-pickup-title">检伤接车已回写</span>
              <p>实际接车医院：<strong :data-testid="`card-pickup-hospital-${order.id}`">{{ order.pickup.pickupDestination }}</strong></p>
              <p>{{ order.pickup.transportMethod }} · 车辆 {{ order.pickup.vehicleNo }} · {{ order.pickup.operator }} 签认</p>
            </div>

            <p v-if="order.note" class="ho-card-note">{{ order.note }}</p>

            <div class="ho-card-actions">
              <button
                v-if="order.waitingStatus === '待领取'"
                type="button"
                class="btn primary ho-touch-btn"
                :data-testid="`claim-${order.id}`"
                @click="onClaimButton(order)"
              >
                触摸领取 {{ order.id }}
              </button>
              <button
                type="button"
                class="btn"
                :data-testid="`detail-${order.id}`"
                @click="openRecord(order.id, null)"
              >
                原单/凭条
              </button>
              <button
                v-if="order.activeVoucherId"
                type="button"
                class="btn"
                :data-testid="`view-voucher-${order.id}`"
                @click="openRecord(order.id, order.activeVoucherId)"
              >
                查看凭条
              </button>
              <button
                v-if="order.waitingStatus !== '已接车'"
                type="button"
                class="btn ghost"
                :data-testid="`reassign-${order.id}`"
                @click="openReassign(order)"
              >
                改派换院
              </button>
            </div>
            <p class="ho-touch-hint">手机端可直接点按卡片逐张领取；滑动浏览不会误领</p>
          </article>
        </div>
      </div>
    </div>

    <details class="ho-gesture-log" data-testid="gesture-log">
      <summary>手势末尾防护记录（{{ state.gestureLog.length }}）</summary>
      <ul>
        <li v-for="entry in state.gestureLog" :key="entry.id" :data-testid="`gesture-log-entry-${entry.id}`">
          <span class="ho-gesture-decision" :class="`gesture-${entry.decision}`">{{ gestureDecisionLabel(entry.decision) }}</span>
          <span>{{ formatDateTime(entry.at) }} · 起始 {{ entry.orderId }} → 松手命中 {{ entry.releaseOrderId ?? '空白' }}</span>
          <p>{{ entry.detail }}</p>
        </li>
        <li v-if="!state.gestureLog.length" class="empty-state">暂无手势记录：在卡片上按下后轻点即领取，划动或松手落到别的卡片会被拦截。</li>
      </ul>
    </details>

    <div v-if="reassignTarget" class="ho-modal-backdrop" data-testid="reassign-modal" @click.self="closeReassign">
      <form class="ho-modal ho-reassign-modal" @submit.prevent="confirmReassign">
        <header class="ho-modal-head">
          <h3>改派转运单 {{ reassignTarget.id }}</h3>
          <button class="btn ghost" type="button" data-testid="cancel-reassign" @click="closeReassign">取消</button>
        </header>
        <div class="ho-modal-body">
          <p class="ho-reassign-current">
            当前目的地：<strong data-testid="reassign-current-destination">{{ reassignTarget.destination }}</strong>
            （{{ reassignTarget.group }}）
          </p>
          <label class="ho-form-field">
            <span>改派到目的地院 / 候车组</span>
            <select v-model="reassignTo" class="ho-select" data-testid="reassign-destination">
              <option :value="HOSPITAL_A">{{ HOSPITAL_A }}（A候车组）</option>
              <option :value="HOSPITAL_B">{{ HOSPITAL_B }}（B候车组）</option>
            </select>
          </label>
          <label class="ho-form-field">
            <span>改派原因 / 通知说明</span>
            <textarea v-model="reassignReason" rows="3" data-testid="reassign-reason" placeholder="例如：医院A床位已满，指挥中心改派至医院B"></textarea>
          </label>
          <p class="ho-reassign-rule">
            规则：若该单已领单但检伤未签认，原凭条将标记「改派失效」并留档，需由新候车组重新领取；若已完成检伤接车，实际接车医院与车辆记录保持不变。
          </p>
          <div class="ho-modal-actions">
            <button class="btn" type="button" @click="closeReassign">取消</button>
            <button class="btn primary" type="submit" data-testid="confirm-reassign" :disabled="reassignBusy">
              {{ reassignBusy ? '提交中…' : '提交改派并通知' }}
            </button>
          </div>
        </div>
      </form>
    </div>

    <RecordModal
      v-if="recordOrderId"
      :order-id="recordOrderId"
      :voucher-id="recordVoucherId"
      @close="closeRecord"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

import RecordModal from './RecordModal.vue'
import { useHandover } from '@/composables/useHandover'
import {
  ACTOR_LIST,
  HOSPITAL_A,
  HOSPITAL_B,
  buildBoardColumns,
  formatDateTime,
  type Actor,
  type BoardColumn,
  type GestureDecision,
  type HandoverOrder,
  type PickupVoucher,
} from '@/domain/handover'

const { state, service } = useHandover()

const columns = computed<BoardColumn[]>(() => buildBoardColumns(state.value))
const counts = computed(() => ({
  claimable: state.value.orders.filter((order) => order.waitingStatus === '待领取').length,
  claimed: state.value.orders.filter((order) => order.waitingStatus === '已领取待接车').length,
  picked: state.value.orders.filter((order) => order.waitingStatus === '已接车').length,
}))
const currentActor = ref<Actor>(service.getActor())

const sortedNotices = computed(() =>
  [...state.value.notices].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, 14),
)

function activeVoucherOf(order: HandoverOrder): PickupVoucher | null {
  if (order.activeVoucherId) {
    return state.value.vouchers.find((voucher) => voucher.id === order.activeVoucherId) ?? null
  }
  return [...state.value.vouchers].reverse().find((voucher) => voucher.orderId === order.id) ?? null
}

// ---- 消息条 ----
const boardMessage = ref<{ type: 'success' | 'error' | 'info'; text: string } | null>(null)
function showMessage(type: 'success' | 'error' | 'info', text: string) {
  boardMessage.value = { type, text }
}

function onActorChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  currentActor.value = service.setActor(value)
  showMessage('info', `已切换值守身份为 ${currentActor.value.name}（${currentActor.value.group}），之后触摸领取将记录为该人。`)
}

// ---- 领取动作 ----
const recentTapClaimAt = new Map<string, number>()

async function claimOrder(orderId: string, fromGesture = false) {
  const result = await service.claim(orderId)
  if (result.ok) {
    showMessage('success', result.message)
    return
  }
  if (result.code === 'ALREADY_CLAIMED') {
    if (!fromGesture) showMessage('info', result.message)
    return
  }
  showMessage('error', result.message)
}

function onClaimButton(order: HandoverOrder) {
  const tappedAt = recentTapClaimAt.get(order.id) ?? 0
  // 指针轻点路径在 pointerup 已完成领取，抑制随后的合成 click 重复提交。
  if (Date.now() - tappedAt < 1500) return
  void claimOrder(order.id)
}

// ---- 手势防护：以 pointerdown/touchstart 捕获的订单为准 ----
const TAP_SLOP_PX = 12
interface ActiveGesture {
  orderId: string
  columnKey: string
  revision: number
  x: number
  y: number
  swiped: boolean
}
let gesture: ActiveGesture | null = null
const gestureOrderId = ref<string | null>(null)

function detachGestureListeners() {
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerCancel)
  window.removeEventListener('touchmove', onTouchMove)
  window.removeEventListener('touchend', onTouchEnd)
  window.removeEventListener('touchcancel', onTouchCancel)
}

function beginGesture(order: HandoverOrder, column: BoardColumn, x: number, y: number) {
  detachGestureListeners()
  gesture = { orderId: order.id, columnKey: column.key, revision: order.revision, x, y, swiped: false }
  gestureOrderId.value = order.id
  window.addEventListener('pointermove', onPointerMove, { passive: true })
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerCancel)
  window.addEventListener('touchmove', onTouchMove, { passive: true })
  window.addEventListener('touchend', onTouchEnd)
  window.addEventListener('touchcancel', onTouchCancel)
}

function updateGesture(x: number, y: number) {
  if (!gesture) return
  if (Math.hypot(x - gesture.x, y - gesture.y) > TAP_SLOP_PX) gesture.swiped = true
}

function finishGesture(x: number, y: number) {
  const current = gesture
  gesture = null
  gestureOrderId.value = null
  detachGestureListeners()
  if (!current) return

  const hitCard = document.elementFromPoint(x, y)?.closest('[data-order-id]') as HTMLElement | null
  const releaseOrderId = hitCard?.dataset.orderId ?? null
  const releaseColumnKey = hitCard?.dataset.columnKey ?? null

  let decision: GestureDecision
  let detail: string
  if (current.swiped) {
    decision = 'ignored-scroll'
    detail = `位移超过 ${TAP_SLOP_PX}px，判定为划动/滚动，松手不触发领取（按下卡片 ${current.orderId}）。`
  } else if (releaseOrderId !== current.orderId || releaseColumnKey !== current.columnKey) {
    decision = 'mismatch-abort'
    detail = `按下时捕获 ${current.orderId}（列 ${current.columnKey}，版本 ${current.revision}）；松手坐标命中 ${releaseOrderId ?? '空白'}（列 ${releaseColumnKey ?? '无'}）。单据已在手势途中改派/换位，按身份绑定规则拦截，不领取任何卡片。`
  } else {
    decision = 'tap-claim'
    detail = `轻点 ${current.orderId}，松手仍命中同一张卡片与同一候车列，执行逐张触摸领取。`
  }

  void service.logGesture({
    orderId: current.orderId,
    releaseOrderId,
    capturedColumnKey: current.columnKey,
    releaseColumnKey,
    moved: current.swiped,
    decision,
    detail,
  })

  if (decision === 'tap-claim') {
    recentTapClaimAt.set(current.orderId, Date.now())
    void claimOrder(current.orderId, true)
  } else if (decision === 'mismatch-abort') {
    showMessage(
      'error',
      `手势末尾防护：${current.orderId} 已移动到另一候车分组，松手位置对应 ${releaseOrderId ?? '空白卡片'}；本次未领取 ${current.orderId}，也没有误领 ${releaseOrderId ?? '同位卡片'}。`,
    )
  } else {
    showMessage('info', `正在滚动/划动（起始卡片 ${current.orderId}），松手不触发领取，避免手势末尾误领换位后的单据。`)
  }
}

function cancelGesture() {
  const current = gesture
  gesture = null
  gestureOrderId.value = null
  detachGestureListeners()
  if (current) {
    void service.logGesture({
      orderId: current.orderId,
      releaseOrderId: null,
      capturedColumnKey: current.columnKey,
      releaseColumnKey: null,
      moved: current.swiped,
      decision: 'cancelled',
      detail: '手势被取消（pointercancel/touchcancel），不触发领取。',
    })
  }
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  const element = target instanceof Element ? target : null
  // 落在按钮/链接/表单控件上的按下交给控件自身的 click 处理，
  // 不启动卡片级触摸领取手势，避免点「详情/改派」时误领。
  return !!element?.closest('button, a, select, input, textarea, label, [role="button"]')
}

function onCardPointerDown(event: PointerEvent, order: HandoverOrder, column: BoardColumn) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  if (isInteractiveTarget(event.target)) return
  beginGesture(order, column, event.clientX, event.clientY)
}

function onCardTouchStart(event: TouchEvent, order: HandoverOrder, column: BoardColumn) {
  if (isInteractiveTarget(event.target)) return
  const touch = event.touches?.[0]
  if (touch) beginGesture(order, column, touch.clientX, touch.clientY)
}

function onPointerMove(event: PointerEvent) {
  updateGesture(event.clientX, event.clientY)
}
function onPointerUp(event: PointerEvent) {
  finishGesture(event.clientX, event.clientY)
}
function onPointerCancel() {
  cancelGesture()
}
function onTouchMove(event: TouchEvent) {
  const touch = event.touches?.[0]
  if (touch) updateGesture(touch.clientX, touch.clientY)
}
function onTouchEnd(event: TouchEvent) {
  const touch = event.changedTouches?.[0]
  if (touch) finishGesture(touch.clientX, touch.clientY)
  else cancelGesture()
}
function onTouchCancel() {
  cancelGesture()
}

function gestureDecisionLabel(decision: GestureDecision): string {
  return {
    'tap-claim': '轻点领取',
    'ignored-scroll': '划动忽略',
    'mismatch-abort': '换位拦截',
    cancelled: '手势取消',
  }[decision]
}

// ---- 改派弹窗 ----
const reassignTarget = ref<HandoverOrder | null>(null)
const reassignTo = ref<string>(HOSPITAL_B)
const reassignReason = ref('')
const reassignBusy = ref(false)

function openReassign(order: HandoverOrder) {
  reassignTarget.value = order
  reassignTo.value = order.destination === HOSPITAL_A ? HOSPITAL_B : HOSPITAL_A
  reassignReason.value = ''
}
function closeReassign() {
  if (reassignBusy.value) return
  reassignTarget.value = null
}
async function confirmReassign() {
  const target = reassignTarget.value
  if (!target) return
  reassignBusy.value = true
  try {
    const result = await service.reassign(target.id, reassignTo.value, { reason: reassignReason.value })
    if (result.ok) {
      showMessage('success', result.message)
      reassignTarget.value = null
    } else {
      showMessage('error', result.message)
    }
  } finally {
    reassignBusy.value = false
  }
}

// ---- 凭条/原单详情弹窗 ----
const recordOrderId = ref<string | null>(null)
const recordVoucherId = ref<string | null>(null)
function openRecord(orderId: string, voucherId: string | null) {
  recordOrderId.value = orderId
  recordVoucherId.value = voucherId
}
function closeRecord() {
  recordOrderId.value = null
  recordVoucherId.value = null
}
</script>

<style scoped>
.waiting-board { display: flex; flex-direction: column; gap: 14px; }
.ho-actor-bar {
  display: flex; flex-wrap: wrap; align-items: center; gap: 12px;
  background: #fff; border: 1px solid var(--border, #cfdbd5); border-radius: 12px; padding: 12px 14px;
}
.ho-actor-current { display: flex; flex-direction: column; gap: 2px; min-width: 200px; }
.ho-actor-role { font-size: 12px; color: var(--muted, #50665e); }
.ho-actor-current strong { font-size: 17px; color: #163e32; }
.ho-actor-current span:last-child { font-size: 12px; color: var(--muted, #50665e); }
.ho-actor-switch { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted, #50665e); flex: 1; min-width: 220px; }
.ho-select { font: inherit; border: 1px solid #9eafa4; border-radius: 8px; padding: 8px 10px; background: #fff; color: #192e27; min-height: 40px; width: 100%; }
.ho-counts { display: flex; gap: 8px; flex-wrap: wrap; }
.ho-count { font-size: 12.5px; font-weight: 700; border-radius: 999px; padding: 5px 12px; }
.chip-claim { background: #e7f0ff; color: #1d4ed8; }
.chip-claimed { background: #fff3d6; color: #8a5a12; }
.chip-picked { background: #dff3e4; color: #1d6b3a; }
.ho-board-message { margin: 0; border-radius: 10px; padding: 10px 14px; font-size: 13.5px; line-height: 1.6; border: 1px solid; }
.msg-success { background: #f0f9f2; border-color: #b7e0c2; color: #1d6b3a; }
.msg-error { background: #fef3f2; border-color: #f3b4ad; color: #b42318; }
.msg-info { background: #eef4ff; border-color: #bcd0f5; color: #23508a; }
.ho-notices { display: flex; flex-direction: column; gap: 8px; max-height: 240px; overflow-y: auto; padding-right: 4px; }
.ho-notice { display: flex; gap: 10px; background: #fff; border: 1px solid var(--border, #cfdbd5); border-left-width: 4px; border-radius: 10px; padding: 9px 12px; }
.ho-notice-kind { flex: none; font-size: 11.5px; font-weight: 700; border-radius: 999px; padding: 3px 9px; height: fit-content; background: #e6ede7; color: #344e40; white-space: nowrap; }
.notice-改派通知 { border-left-color: #d97706; }
.notice-改派通知 .ho-notice-kind { background: #fdecd2; color: #9a5b06; }
.notice-领单确认 { border-left-color: #1f6feb; }
.notice-领单确认 .ho-notice-kind { background: #e3edff; color: #1d4ed8; }
.notice-接车完成 { border-left-color: #16a34a; }
.notice-接车完成 .ho-notice-kind { background: #dff3e4; color: #1d6b3a; }
.notice-手势防护 { border-left-color: #b42318; }
.ho-notice-body strong { font-size: 13.5px; color: #192e27; }
.ho-notice-body p { margin: 3px 0; font-size: 12.5px; line-height: 1.6; color: #46584f; }
.ho-notice-body time { font-size: 11.5px; color: var(--muted, #50665e); }
.ho-board-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 14px; align-items: start; }
.ho-column { background: #eef2ee; border: 1px solid var(--border, #cfdbd5); border-radius: 14px; padding: 10px; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.ho-column-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 4px 6px 8px; border-bottom: 2px dashed #b9c8bf; }
.ho-column-head h3 { margin: 0; font-size: 15px; color: #173c32; letter-spacing: -0.01em; }
.ho-column-count { font-size: 12px; font-weight: 700; color: #344e40; background: #fff; border-radius: 999px; padding: 2px 10px; border: 1px solid var(--border, #cfdbd5); }
.head-待领取 h3 { color: #1d4ed8; }
.head-已领取待接车 h3 { color: #8a5a12; }
.head-已接车 h3 { color: #1d6b3a; }
.ho-column-cards { display: flex; flex-direction: column; gap: 10px; }
.ho-card {
  background: #fff; border: 1px solid var(--border, #cfdbd5); border-radius: 12px; padding: 12px;
  display: flex; flex-direction: column; gap: 9px;
  box-shadow: 0 1px 2px rgb(16 24 40 / 5%);
  user-select: none; -webkit-user-select: none; touch-action: pan-y;
  transition: box-shadow 0.15s, border-color 0.15s, transform 0.15s;
}
.ho-card.card-gesture-active { border-color: #ab6e29; box-shadow: 0 0 0 2px rgb(171 110 41 / 35%); }
.card-status-待领取 { border-top: 3px solid #3b82f6; }
.card-status-已领取待接车 { border-top: 3px solid #d97706; }
.card-status-已接车 { border-top: 3px solid #16a34a; background: #fbfdfb; }
.ho-card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.ho-order-id { font: 700 18px/1.2 "IBM Plex Mono", monospace; color: #163e32; background: #e6ede7; border-radius: 8px; padding: 3px 10px; }
.ho-status-badge { font-size: 12px; font-weight: 700; border-radius: 999px; padding: 3px 10px; white-space: nowrap; }
.status-待领取 { background: #e3edff; color: #1d4ed8; }
.status-已领取待接车 { background: #fff3d6; color: #8a5a12; }
.status-已接车 { background: #dff3e4; color: #1d6b3a; }
.ho-card-fields { margin: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 6px 10px; }
.ho-card-fields div { min-width: 0; }
.ho-card-fields dt { font-size: 11.5px; color: var(--muted, #50665e); }
.ho-card-fields dd { margin: 1px 0 0; font-size: 13px; color: #1f2937; word-break: break-word; }
.ho-destination { font-weight: 800; font-size: 15px !important; color: #b42318 !important; }
.ho-claimer { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; background: #fffaf0; border: 1px dashed #e0bd7e; border-radius: 9px; padding: 8px 10px; font-size: 12.5px; color: #6b4d12; }
.ho-claimer-label { font-size: 11px; background: #f3e2bd; border-radius: 999px; padding: 1px 8px; font-weight: 700; }
.ho-voucher-ref { font-family: "IBM Plex Mono", monospace; font-size: 11.5px; color: #8a5a12; }
.ho-voucher-state { margin-left: auto; font-size: 11px; font-weight: 700; border-radius: 999px; padding: 1px 8px; }
.voucher-待检伤签认 { background: #fff3d6; color: #8a5a12; }
.voucher-已检伤采用 { background: #dff3e4; color: #1d6b3a; }
.voucher-改派失效 { background: #fde4e2; color: #b42318; }
.ho-pickup-result { background: #f0f9f2; border: 1px solid #b7e0c2; border-radius: 9px; padding: 8px 10px; font-size: 12.5px; color: #1d6b3a; }
.ho-pickup-title { font-weight: 800; font-size: 12px; }
.ho-pickup-result p { margin: 3px 0 0; }
.ho-card-note { margin: 0; font-size: 12px; line-height: 1.6; color: var(--muted, #50665e); }
.ho-card-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 2px; }
.ho-card-actions .btn { min-height: 38px; padding: 7px 12px; font-size: 13px; }
.ho-touch-btn { flex: 1 1 150px; font-weight: 800; font-size: 14.5px; min-height: 46px !important; }
.ho-touch-hint { margin: 0; font-size: 11px; color: #8a9a90; text-align: center; }
.ho-gesture-log { background: #fff; border: 1px solid var(--border, #cfdbd5); border-radius: 12px; padding: 10px 14px; font-size: 12.5px; }
.ho-gesture-log summary { cursor: pointer; font-weight: 700; color: #344e40; }
.ho-gesture-log ul { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.ho-gesture-log li { border-top: 1px dashed var(--border, #cfdbd5); padding-top: 8px; }
.ho-gesture-decision { display: inline-block; font-size: 11px; font-weight: 700; border-radius: 999px; padding: 1px 9px; margin-right: 8px; }
.gesture-tap-claim { background: #dff3e4; color: #1d6b3a; }
.gesture-ignored-scroll { background: #e7eef9; color: #23508a; }
.gesture-mismatch-abort { background: #fde4e2; color: #b42318; }
.gesture-cancelled { background: #eef2f7; color: #50665e; }
.ho-gesture-log p { margin: 4px 0 0; color: #46584f; line-height: 1.6; }
.ho-modal-backdrop { position: fixed; inset: 0; background: rgb(15 23 42 / 42%); display: grid; place-items: center; padding: 16px; z-index: 60; }
.ho-modal { width: min(560px, 100%); max-height: 92dvh; overflow: auto; background: #fff; border-radius: 14px; box-shadow: 0 24px 60px rgb(15 23 42 / 28%); border: 1px solid var(--border, #cfdbd5); }
.ho-modal-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 14px 18px; background: #f4f8f5; border-bottom: 1px solid var(--border, #cfdbd5); }
.ho-modal-head h3 { margin: 0; font-size: 17px; color: #163e32; }
.ho-modal-body { padding: 16px 18px 20px; display: flex; flex-direction: column; gap: 12px; }
.ho-reassign-current { margin: 0; font-size: 14px; }
.ho-form-field { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; color: var(--muted, #50665e); }
.ho-form-field textarea { font: inherit; border: 1px solid #9eafa4; border-radius: 8px; padding: 9px 10px; resize: vertical; }
.ho-reassign-rule { margin: 0; font-size: 12.5px; line-height: 1.7; color: #6b4d12; background: #fffaf0; border: 1px dashed #e0bd7e; border-radius: 9px; padding: 9px 12px; }
.ho-modal-actions { display: flex; justify-content: flex-end; gap: 10px; }
@media (max-width: 720px) {
  .ho-board-grid { grid-template-columns: 1fr; }
  .ho-card-fields { grid-template-columns: 1fr 1fr; }
  .ho-actor-current { min-width: 0; flex: 1 1 100%; }
  .ho-notices { max-height: 200px; }
}
</style>
