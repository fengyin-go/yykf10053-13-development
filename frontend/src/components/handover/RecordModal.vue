<template>
  <div class="ho-modal-backdrop" data-testid="record-modal" @click.self="emit('close')">
    <div class="ho-modal" role="dialog" aria-modal="true" :aria-label="modalTitle">
      <header class="ho-modal-head">
        <div>
          <h3>{{ modalTitle }}</h3>
          <p v-if="voucher" class="ho-modal-sub">
            凭条编号 <strong data-testid="modal-voucher-id">{{ voucher.id }}</strong>
            <span class="ho-status-badge" :class="`voucher-${voucher.status}`">{{ voucher.status }}</span>
          </p>
          <p v-else-if="order" class="ho-modal-sub">转运单 <strong>{{ order.id }}</strong> · {{ order.destination }} · {{ order.waitingStatus }}</p>
        </div>
        <button class="btn ghost" type="button" data-testid="close-record" @click="emit('close')">关闭</button>
      </header>

      <div class="ho-modal-body">
        <template v-if="order">
          <section class="ho-record-section" data-testid="original-order">
            <h4>原转运单</h4>
            <dl class="ho-dl">
              <dt>转运编号</dt><dd>{{ order.transportNo }}</dd>
              <dt>伤员</dt><dd>{{ order.casualtyId }} / {{ order.casualtyName }}</dd>
              <dt>当前目的地院</dt><dd data-testid="modal-current-destination">{{ order.destination }}（{{ order.group }}）</dd>
              <dt>等候状态</dt><dd>{{ order.waitingStatus }}</dd>
              <dt>优先级</dt><dd>{{ order.priority }}</dd>
              <dt>随车车辆</dt><dd>{{ order.vehicleNo ?? '—' }}</dd>
              <dt>原单附注</dt><dd>{{ order.note ?? '—' }}</dd>
            </dl>
          </section>

          <section v-if="voucher" class="ho-record-section" data-testid="original-voucher">
            <h4>检伤接车凭条（原凭条快照）</h4>
            <dl class="ho-dl">
              <dt>领取人</dt>
              <dd data-testid="modal-claimer">
                {{ voucher.claimant.name }}（{{ voucher.claimant.group }} · {{ voucher.claimant.device }}）
              </dd>
              <dt>领单时间</dt><dd>{{ formatDateTime(voucher.issuedAt) }}</dd>
              <dt>领单时目的地院</dt>
              <dd data-testid="modal-destination-snapshot">
                {{ voucher.destinationAtIssue }}（{{ voucher.groupAtIssue }}）
                <span class="ho-snapshot-tag">快照不可变</span>
              </dd>
              <dt>凭条车辆</dt><dd data-testid="modal-voucher-vehicle">{{ voucher.vehicleNo ?? '领单时未登记' }}</dd>
              <dt>凭条状态</dt><dd>{{ voucher.status }}</dd>
              <dt v-if="voucher.transportMethod">转运方式</dt><dd v-if="voucher.transportMethod">{{ voucher.transportMethod }}</dd>
            </dl>

            <div v-if="voucher.invalidateReason" class="ho-callout danger" data-testid="voucher-invalidate-reason">
              <strong>改派失效说明：</strong>{{ voucher.invalidateReason }}
            </div>

            <div v-if="decision" class="ho-decision" :data-testid="`decision-${decision.id}`">
              <h4>{{ decision.title }}</h4>
              <p class="ho-decision-question">{{ decision.question }}</p>
              <ul class="ho-option-list">
                <li
                  v-for="option in decision.options"
                  :key="option.key"
                  class="ho-option"
                  :class="{ chosen: decision.chosen === option.key, rejected: !option.allowed }"
                  :data-testid="`decision-option-${option.key}`"
                >
                  <span class="ho-option-mark">{{ option.allowed ? '可办' : '不可办' }}</span>
                  <div>
                    <strong>{{ option.label }}</strong>
                    <p>{{ option.reason }}</p>
                  </div>
                  <span v-if="decision.chosen === option.key" class="ho-chosen-tag">取舍结果</span>
                </li>
              </ul>
              <p class="ho-decision-conclusion" data-testid="decision-conclusion">{{ decision.conclusion }}</p>
            </div>

            <div v-if="voucher.pickup" class="ho-callout success" data-testid="pickup-record">
              <h4>已检伤采用 · 实际接车记录（永久可查）</h4>
              <dl class="ho-dl">
                <dt>实际接车医院</dt><dd data-testid="actual-pickup-hospital">{{ voucher.pickup.pickupDestination }}</dd>
                <dt>转运方式</dt><dd>{{ voucher.pickup.transportMethod }}</dd>
                <dt>车辆</dt><dd data-testid="actual-pickup-vehicle">{{ voucher.pickup.vehicleNo }}</dd>
                <dt>检伤签认人</dt><dd>{{ voucher.pickup.operator }}</dd>
                <dt>接车时间</dt><dd>{{ formatDateTime(voucher.pickup.at) }}</dd>
              </dl>
            </div>

            <div class="ho-modal-actions">
              <button
                v-if="voucher.status === '待检伤签认'"
                class="btn primary"
                type="button"
                data-testid="modal-attempt-pickup"
                :disabled="probing"
                @click="runProbe"
              >
                {{ probing ? '核验中…' : `以当前值守员「${currentActorName}」试办接车` }}
              </button>
              <button
                v-if="voucher.status === '待检伤签认'"
                class="btn"
                type="button"
                data-testid="modal-go-desk"
                @click="goTriage"
              >
                去检伤页登记转运方式
              </button>
              <p v-if="probeResult" class="ho-probe-result" :class="probeResult.ok ? 'ok' : 'fail'" data-testid="modal-attempt-result">
                {{ probeResult.message }}
              </p>
            </div>
          </section>

          <section v-if="order.reassignments.length" class="ho-record-section" data-testid="reassign-timeline">
            <h4>改派通知时间线</h4>
            <ol class="ho-timeline">
              <li v-for="item in order.reassignments" :key="item.id" :data-testid="`reassign-item-${item.id}`">
                <div class="ho-timeline-head">
                  <strong>{{ item.fromDestination }} → {{ item.toDestination }}</strong>
                  <span>{{ formatDateTime(item.at) }}</span>
                </div>
                <p>{{ item.fromGroup }} → {{ item.toGroup }}；原因：{{ item.reason }}；操作人：{{ item.operator }}</p>
              </li>
            </ol>
          </section>

          <section v-if="orderAttempts.length" class="ho-record-section" data-testid="attempt-list">
            <h4>接车尝试 / 办理审计（原手机与新组均可查）</h4>
            <ul class="ho-attempt-list">
              <li v-for="attempt in orderAttempts" :key="attempt.id" :data-testid="`attempt-${attempt.id}`">
                <span class="ho-attempt-result" :class="`result-${attempt.result}`">{{ attempt.result }}</span>
                <div>
                  <strong>{{ attempt.actor.name }}（{{ attempt.actor.group }}）</strong>
                  <span class="ho-attempt-time">{{ formatDateTime(attempt.at) }} · 凭条 {{ attempt.voucherId ?? '无' }}</span>
                  <p>{{ attempt.message }}</p>
                </div>
              </li>
            </ul>
          </section>
        </template>

        <p v-else class="empty-state">未找到对应的转运单或凭条。</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import { useHandover } from '@/composables/useHandover'
import { formatDateTime, type PickupOutcome } from '@/domain/handover'

const props = defineProps<{ orderId?: string | null; voucherId?: string | null }>()
const emit = defineEmits<{ close: [] }>()

const router = useRouter()
const { state, service } = useHandover()

const order = computed(() => state.value.orders.find((item) => item.id === props.orderId) ?? null)
const voucher = computed(() => {
  if (props.voucherId) return state.value.vouchers.find((item) => item.id === props.voucherId) ?? null
  if (order.value?.activeVoucherId) {
    return state.value.vouchers.find((item) => item.id === order.value!.activeVoucherId) ?? null
  }
  return [...state.value.vouchers].reverse().find((item) => item.orderId === props.orderId) ?? null
})
const decision = computed(() => {
  const id = voucher.value?.decisionId
  return state.value.decisions.find((item) => item.id === id)
    ?? state.value.decisions.find((item) => item.orderId === props.orderId) ?? null
})
const orderAttempts = computed(() =>
  state.value.attempts.filter((item) => item.orderId === props.orderId).slice(0, 20),
)
const modalTitle = computed(() => (voucher.value ? '检伤接车凭条详情' : '转运单交接详情'))
const currentActorName = computed(() => {
  // 依赖响应式 state：值守身份切换并 emit 后重新读取服务端当前身份。
  void state.value.updatedAt
  return service.getActor().name
})

const probing = ref(false)
const probeResult = ref<PickupOutcome | null>(null)

async function runProbe() {
  if (!order.value || !voucher.value) return
  probing.value = true
  probeResult.value = null
  try {
    probeResult.value = await service.probe(order.value.id, voucher.value.id)
  } finally {
    probing.value = false
  }
}

function goTriage() {
  if (voucher.value) {
    void router.push({ path: '/triage', query: { voucher: voucher.value.id } })
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') emit('close')
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))
</script>

<style scoped>
.ho-modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgb(15 23 42 / 42%);
  display: grid;
  place-items: center;
  padding: 16px;
  z-index: 60;
}
.ho-modal {
  width: min(720px, 100%);
  max-height: 92dvh;
  overflow: auto;
  background: #fff;
  border-radius: 14px;
  box-shadow: 0 24px 60px rgb(15 23 42 / 28%);
  border: 1px solid var(--border, #cfdbd5);
}
.ho-modal-head {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  padding: 16px 18px;
  background: #f4f8f5;
  border-bottom: 1px solid var(--border, #cfdbd5);
}
.ho-modal-head h3 { margin: 0; font-size: 19px; color: #163e32; }
.ho-modal-sub { margin: 6px 0 0; font-size: 13px; color: var(--muted, #50665e); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ho-modal-body { padding: 16px 18px 20px; display: flex; flex-direction: column; gap: 16px; }
.ho-record-section { border: 1px solid var(--border, #cfdbd5); border-radius: 10px; padding: 12px 14px; background: #fcfdfc; }
.ho-record-section h4 { margin: 0 0 10px; font-size: 14px; color: #173c32; }
.ho-dl { display: grid; grid-template-columns: 8.5em 1fr; gap: 6px 12px; margin: 0; font-size: 13px; }
.ho-dl dt { color: var(--muted, #50665e); }
.ho-dl dd { margin: 0; min-width: 0; word-break: break-word; }
.ho-snapshot-tag { display: inline-block; margin-left: 6px; font-size: 11px; color: #8a5a12; background: #fdf3e0; border-radius: 999px; padding: 1px 8px; }
.ho-status-badge { display: inline-block; font-size: 12px; border-radius: 999px; padding: 2px 10px; font-weight: 700; }
.voucher-待检伤签认 { background: #fff3d6; color: #8a5a12; }
.voucher-已检伤采用 { background: #dff3e4; color: #1d6b3a; }
.voucher-改派失效 { background: #fde4e2; color: #b42318; }
.ho-callout { border-radius: 9px; padding: 10px 12px; font-size: 13px; line-height: 1.65; margin-top: 10px; }
.ho-callout.danger { background: #fef3f2; border: 1px solid #f3b4ad; color: #7a271a; }
.ho-callout.success { background: #f0f9f2; border: 1px solid #b7e0c2; color: #1d6b3a; }
.ho-callout h4 { margin: 0 0 6px; color: inherit; }
.ho-decision { margin-top: 12px; border: 1px solid #e3c98f; background: #fffdf6; border-radius: 10px; padding: 12px 14px; }
.ho-decision h4 { margin: 0 0 8px; color: #8a5a12; font-size: 14px; }
.ho-decision-question { font-size: 13px; line-height: 1.7; margin: 0 0 10px; color: #43351c; }
.ho-option-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.ho-option { display: flex; gap: 10px; align-items: flex-start; border: 1px solid var(--border, #cfdbd5); border-radius: 9px; padding: 10px; background: #fff; position: relative; }
.ho-option.chosen { border-color: #2f8f5b; box-shadow: 0 0 0 1px #2f8f5b inset; background: #f4fbf6; }
.ho-option.rejected { opacity: 0.82; }
.ho-option-mark { flex: none; font-size: 12px; font-weight: 700; border-radius: 999px; padding: 2px 9px; background: #e7eef9; color: #23508a; }
.ho-option.chosen .ho-option-mark { background: #dff3e4; color: #1d6b3a; }
.ho-option.rejected .ho-option-mark { background: #fde4e2; color: #b42318; }
.ho-option strong { font-size: 13px; }
.ho-option p { margin: 4px 0 0; font-size: 12.5px; line-height: 1.6; color: var(--muted, #50665e); }
.ho-chosen-tag { position: absolute; top: 8px; right: 10px; font-size: 11px; font-weight: 700; color: #1d6b3a; background: #dff3e4; border-radius: 999px; padding: 1px 8px; }
.ho-decision-conclusion { margin: 10px 0 0; font-size: 13px; line-height: 1.7; font-weight: 600; color: #5c4413; }
.ho-modal-actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-top: 12px; }
.ho-probe-result { flex-basis: 100%; margin: 0; font-size: 13px; line-height: 1.65; border-radius: 8px; padding: 9px 12px; }
.ho-probe-result.ok { background: #f0f9f2; color: #1d6b3a; border: 1px solid #b7e0c2; }
.ho-probe-result.fail { background: #fef3f2; color: #b42318; border: 1px solid #f3b4ad; }
.ho-timeline { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.ho-timeline li { border-left: 3px solid #708c70; padding: 2px 0 2px 12px; }
.ho-timeline-head { display: flex; justify-content: space-between; gap: 10px; font-size: 13px; }
.ho-timeline-head span { color: var(--muted, #50665e); font-size: 12px; white-space: nowrap; }
.ho-timeline p { margin: 4px 0 0; font-size: 12.5px; line-height: 1.6; color: var(--muted, #50665e); }
.ho-attempt-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.ho-attempt-list li { display: flex; gap: 10px; align-items: flex-start; border: 1px solid var(--border, #cfdbd5); border-radius: 9px; padding: 9px 11px; background: #fff; }
.ho-attempt-result { flex: none; font-size: 12px; font-weight: 700; border-radius: 999px; padding: 2px 9px; }
.result-可办 { background: #fff3d6; color: #8a5a12; }
.result-成功 { background: #dff3e4; color: #1d6b3a; }
.result-拒绝 { background: #fde4e2; color: #b42318; }
.ho-attempt-list p { margin: 3px 0 0; font-size: 12.5px; line-height: 1.6; color: #37474f; }
.ho-attempt-time { display: block; font-size: 11.5px; color: var(--muted, #50665e); margin-top: 2px; }
@media (max-width: 640px) {
  .ho-dl { grid-template-columns: 7em 1fr; }
  .ho-chosen-tag { position: static; display: inline-block; margin-top: 6px; }
}
</style>
