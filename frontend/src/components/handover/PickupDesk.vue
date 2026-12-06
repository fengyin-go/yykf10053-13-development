<template>
  <section class="pickup-desk" :class="{ embedded }" data-testid="pickup-desk">
    <header class="pd-head">
      <div>
        <h3>检伤接车凭条</h3>
        <p class="pd-desc">
          手机值守员逐张触摸领取后在此生成凭条；检伤分类登记「转运方式」与车辆并签认，
          接车结果立即回写交接候车清单。改派失效的原凭条只留档查询，不能重复办理。
        </p>
      </div>
      <div class="pd-legend" data-testid="desk-counts">
        <span class="pd-count pending">待签认 {{ pendingVouchers.length }}</span>
        <span class="pd-count adopted">已采用 {{ adoptedVouchers.length }}</span>
        <span class="pd-count invalid">改派失效 {{ invalidVouchers.length }}</span>
      </div>
    </header>

    <div class="pd-grid">
      <div class="pd-list" data-testid="voucher-list" aria-label="检伤接车凭条列表">
        <button
          v-for="voucher in sortedVouchers"
          :key="voucher.id"
          type="button"
          class="pd-voucher-card"
          :class="{ selected: selectedId === voucher.id }"
          :data-testid="`select-voucher-${voucher.id}`"
          :data-voucher-id="voucher.id"
          :aria-pressed="selectedId === voucher.id"
          @click="selectVoucher(voucher.id)"
        >
          <span class="pd-vc-top">
            <strong class="pd-vc-id">{{ voucher.id }}</strong>
            <span class="ho-status-badge" :class="`voucher-${voucher.status}`">{{ voucher.status }}</span>
          </span>
          <span class="pd-vc-order">转运单 {{ voucher.orderId }} · {{ voucher.casualtyName }}</span>
          <span class="pd-vc-claim">领取人：{{ voucher.claimant.name }}（{{ voucher.claimant.group }}）</span>
          <span class="pd-vc-meta">领单目的地快照：{{ voucher.destinationAtIssue }} · {{ formatDateTime(voucher.issuedAt) }}</span>
        </button>
        <p v-if="!sortedVouchers.length" class="empty-state">还没有接车凭条，请先在交接候车视图触摸领取。</p>
      </div>

      <div class="pd-detail" data-testid="desk-selected" :data-voucher-id="selected?.id ?? ''" :data-order-id="selected?.orderId ?? ''">
        <template v-if="selected && selectedOrder">
          <div class="pd-selected-head">
            <div>
              <p class="pd-selected-kicker">当前选中凭条（检伤接车只办理这一张）</p>
              <h4 data-testid="desk-selected-voucher">{{ selected.id }}</h4>
              <p class="pd-selected-order" data-testid="desk-selected-order">转运单 {{ selected.orderId }} · {{ selectedOrder.casualtyName }} · 当前目的地 {{ selectedOrder.destination }}</p>
            </div>
            <span class="ho-status-badge" :class="`voucher-${selected.status}`" data-testid="desk-selected-status">{{ selected.status }}</span>
          </div>

          <dl class="ho-dl pd-dl">
            <dt>领取人</dt><dd>{{ selected.claimant.name }}（{{ selected.claimant.group }} · {{ selected.claimant.device }}）</dd>
            <dt>领单时目的地</dt><dd data-testid="desk-snapshot-hospital">{{ selected.destinationAtIssue }}（快照）</dd>
            <dt>领单时车辆</dt><dd>{{ selected.vehicleNo ?? selectedOrder.vehicleNo ?? '—' }}</dd>
          </dl>

          <div v-if="selected.status === '改派失效'" class="ho-callout danger" data-testid="desk-invalid-notice">
            <strong>该原凭条已因改派失效：</strong>{{ selected.invalidateReason }}
            <p v-if="selected.decisionId">取舍记录 {{ selected.decisionId }} 可在「原单/凭条」详情中查看；须由 {{ selectedOrder.group }} 重新领取新凭条。</p>
          </div>

          <div v-if="selected.pickup" class="ho-callout success" data-testid="desk-adopted-record">
            <strong>已完成检伤接车并回写候车清单：</strong>
            实际接车医院 <span data-testid="desk-actual-hospital">{{ selected.pickup.pickupDestination }}</span>；
            转运方式 {{ selected.pickup.transportMethod }}；车辆 {{ selected.pickup.vehicleNo }}；
            签认人 {{ selected.pickup.operator }}；时间 {{ formatDateTime(selected.pickup.at) }}。
          </div>

          <form v-if="selected.status === '待检伤签认'" class="pd-form" @submit.prevent="submitAdopt">
            <label class="ho-form-field">
              <span>转运方式 <em>*</em></span>
              <input
                v-model="transportMethod"
                class="ho-input"
                list="transport-method-options"
                placeholder="例如：救护车 / 担架转运 / 轮椅转运 / 直升机"
                data-testid="adopt-transport-method"
              />
              <datalist id="transport-method-options">
                <option value="救护车"></option>
                <option value="担架转运"></option>
                <option value="轮椅转运"></option>
                <option value="直升机转运"></option>
                <option value="私家车转运"></option>
              </datalist>
            </label>
            <label class="ho-form-field">
              <span>接车车辆编号</span>
              <input v-model="vehicleNo" class="ho-input" :placeholder="selected.vehicleNo ?? selectedOrder.vehicleNo ?? '例如：救护A-12'" data-testid="adopt-vehicle-no" />
            </label>
            <label class="ho-form-field">
              <span>检伤签认人</span>
              <input v-model="operator" class="ho-input" data-testid="adopt-operator" />
            </label>
            <div class="pd-actions">
              <button class="btn primary" type="submit" data-testid="adopt-voucher" :disabled="submitting">
                {{ submitting ? '签认回写中…' : '登记转运方式并签认接车' }}
              </button>
              <button class="btn" type="button" data-testid="attempt-pickup" :disabled="probing" @click="runProbe">
                {{ probing ? '核验中…' : '试办接车（资格核验）' }}
              </button>
            </div>
          </form>

          <div v-else-if="selected.status === '改派失效'" class="pd-actions">
            <button class="btn" type="button" data-testid="attempt-pickup" :disabled="probing" @click="runProbe">
              {{ probing ? '核验中…' : '以当前值守身份试办该原凭条' }}
            </button>
            <RouterLink class="btn primary" :to="{ path: '/handover', query: { tab: 'board' } }" data-testid="go-reclaim-board">
              前往新候车组列重新领取
            </RouterLink>
          </div>

          <div class="pd-feedback" aria-live="polite">
            <p v-if="resultMessage" class="pd-result" :class="resultOk ? 'ok' : 'fail'" data-testid="adopt-result" role="status">
              {{ resultMessage }}
            </p>
            <p v-if="probeMessage" class="pd-result" :class="probeOk ? 'ok' : 'fail'" data-testid="attempt-result" role="status">
              {{ probeMessage }}
            </p>
          </div>
        </template>
        <p v-else class="empty-state">请选择左侧一张检伤接车凭条。</p>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import { useHandover } from '@/composables/useHandover'
import { ACTOR_LIN, formatDateTime, type PickupOutcome, type PickupVoucher } from '@/domain/handover'

withDefaults(defineProps<{ embedded?: boolean }>(), { embedded: false })

const route = useRoute()
const { state, service } = useHandover()

const selectedId = ref<string | null>(null)
const transportMethod = ref('')
const vehicleNo = ref('')
const operator = ref(ACTOR_LIN.name)
const submitting = ref(false)
const probing = ref(false)
const resultMessage = ref('')
const resultOk = ref(false)
const probeMessage = ref('')
const probeOk = ref(false)

const sortedVouchers = computed<PickupVoucher[]>(() =>
  [...state.value.vouchers].sort((a, b) => new Date(b.issuedAt).getTime() - new Date(a.issuedAt).getTime()),
)
const pendingVouchers = computed(() => state.value.vouchers.filter((v) => v.status === '待检伤签认'))
const adoptedVouchers = computed(() => state.value.vouchers.filter((v) => v.status === '已检伤采用'))
const invalidVouchers = computed(() => state.value.vouchers.filter((v) => v.status === '改派失效'))

const selected = computed(() => state.value.vouchers.find((v) => v.id === selectedId.value) ?? null)
const selectedOrder = computed(() =>
  selected.value ? state.value.orders.find((o) => o.id === selected.value!.orderId) ?? null : null,
)

function prefillFor(voucher: PickupVoucher | null) {
  transportMethod.value = voucher?.transportMethod ?? ''
  vehicleNo.value = voucher?.vehicleNo ?? state.value.orders.find((o) => o.id === voucher?.orderId)?.vehicleNo ?? ''
  resultMessage.value = ''
  probeMessage.value = ''
}

function selectVoucher(id: string) {
  selectedId.value = id
  const voucher = state.value.vouchers.find((v) => v.id === id) ?? null
  prefillFor(voucher)
}

function initialSelection(): string | null {
  const queryVoucher = typeof route.query.voucher === 'string' ? route.query.voucher : null
  if (queryVoucher && state.value.vouchers.some((v) => v.id === queryVoucher)) return queryVoucher
  const focus = state.value.lastFocusVoucherId
  if (focus && state.value.vouchers.some((v) => v.id === focus && v.status === '待检伤签认')) return focus
  const newestPending = sortedVouchers.value.find((v) => v.status === '待检伤签认')
  return newestPending?.id ?? sortedVouchers.value[0]?.id ?? null
}

// 挂载 / 路由 query 变化时确定唯一选中项。
selectedId.value = initialSelection()
prefillFor(selected.value)

watch(
  () => route.query.voucher,
  (value) => {
    if (typeof value === 'string' && state.value.vouchers.some((v) => v.id === value)) {
      selectVoucher(value)
    }
  },
)

// 新领取产生 focus 凭条时，自动只选中那张（例如 T41 触摸领取后检伤页只选中 T41）。
watch(
  () => state.value.lastFocusVoucherId,
  (id) => {
    if (id && state.value.vouchers.some((v) => v.id === id)) selectVoucher(id)
  },
)

async function submitAdopt() {
  if (!selected.value) return
  submitting.value = true
  resultMessage.value = ''
  try {
    const outcome: PickupOutcome = await service.adopt(selected.value.id, {
      transportMethod: transportMethod.value,
      vehicleNo: vehicleNo.value,
      operator: operator.value,
    })
    resultOk.value = outcome.ok
    resultMessage.value = outcome.message
    if (outcome.ok) {
      transportMethod.value = outcome.voucher?.transportMethod ?? transportMethod.value
      vehicleNo.value = outcome.voucher?.vehicleNo ?? vehicleNo.value
    }
  } finally {
    submitting.value = false
  }
}

async function runProbe() {
  if (!selected.value) return
  probing.value = true
  probeMessage.value = ''
  try {
    const outcome = await service.probe(selected.value.orderId, selected.value.id)
    probeOk.value = outcome.ok
    probeMessage.value = outcome.message
  } finally {
    probing.value = false
  }
}
</script>

<style scoped>
.pickup-desk { display: flex; flex-direction: column; gap: 14px; }
.pd-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 14px; flex-wrap: wrap; }
.pd-head h3 { margin: 0; font-size: 20px; color: #173c32; }
.pd-desc { margin: 5px 0 0; font-size: 13px; line-height: 1.7; color: var(--muted, #50665e); max-width: 720px; }
.pd-legend { display: flex; gap: 8px; flex-wrap: wrap; }
.pd-count { font-size: 12.5px; font-weight: 700; border-radius: 999px; padding: 5px 12px; }
.pd-count.pending { background: #fff3d6; color: #8a5a12; }
.pd-count.adopted { background: #dff3e4; color: #1d6b3a; }
.pd-count.invalid { background: #fde4e2; color: #b42318; }
.pd-grid { display: grid; grid-template-columns: minmax(260px, 380px) 1fr; gap: 14px; align-items: start; }
.pd-list { display: flex; flex-direction: column; gap: 10px; max-height: 70vh; overflow-y: auto; padding: 2px; }
.pd-voucher-card {
  text-align: left; width: 100%; background: #fff; border: 1.5px solid var(--border, #cfdbd5); border-radius: 12px;
  padding: 12px 14px; cursor: pointer; display: flex; flex-direction: column; gap: 5px; font: inherit; color: inherit;
  transition: border-color 0.15s, box-shadow 0.15s, transform 0.1s;
}
.pd-voucher-card:hover { border-color: #708c70; }
.pd-voucher-card.selected { border-color: #175849; box-shadow: 0 0 0 2px rgb(23 88 73 / 18%); background: #f7fbf8; }
.pd-vc-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.pd-vc-id { font: 700 15px/1.3 "IBM Plex Mono", monospace; color: #163e32; }
.pd-vc-order { font-size: 13.5px; font-weight: 700; color: #1f2937; }
.pd-vc-claim, .pd-vc-meta { font-size: 12px; color: var(--muted, #50665e); line-height: 1.5; }
.ho-status-badge { font-size: 12px; font-weight: 700; border-radius: 999px; padding: 2px 10px; white-space: nowrap; }
.voucher-待检伤签认 { background: #fff3d6; color: #8a5a12; }
.voucher-已检伤采用 { background: #dff3e4; color: #1d6b3a; }
.voucher-改派失效 { background: #fde4e2; color: #b42318; }
.pd-detail { background: #fff; border: 1px solid var(--border, #cfdbd5); border-radius: 14px; padding: 16px 18px; display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.pd-selected-head { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; border-bottom: 1px dashed var(--border, #cfdbd5); padding-bottom: 12px; }
.pd-selected-kicker { margin: 0; font-size: 12px; color: var(--muted, #50665e); }
.pd-selected-head h4 { margin: 3px 0; font: 700 20px/1.3 "IBM Plex Mono", monospace; color: #163e32; }
.pd-selected-order { margin: 0; font-size: 13px; color: #344e40; }
.pd-dl { display: grid; grid-template-columns: 9em 1fr; gap: 7px 12px; margin: 0; font-size: 13px; }
.pd-dl dt { color: var(--muted, #50665e); }
.pd-dl dd { margin: 0; word-break: break-word; }
.ho-callout { border-radius: 9px; padding: 10px 12px; font-size: 13px; line-height: 1.7; }
.ho-callout.danger { background: #fef3f2; border: 1px solid #f3b4ad; color: #7a271a; }
.ho-callout.success { background: #f0f9f2; border: 1px solid #b7e0c2; color: #1d6b3a; }
.pd-form { display: flex; flex-direction: column; gap: 12px; }
.ho-form-field { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; color: var(--muted, #50665e); }
.ho-form-field em { color: #b42318; font-style: normal; }
.ho-input { font: inherit; border: 1px solid #9eafa4; border-radius: 8px; padding: 9px 10px; min-height: 42px; width: 100%; background: #fff; color: #192e27; }
.pd-actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.pd-feedback { display: flex; flex-direction: column; gap: 8px; }
.pd-result { margin: 0; font-size: 13px; line-height: 1.65; border-radius: 8px; padding: 9px 12px; flex-basis: 100%; }
.pd-result.ok { background: #f0f9f2; color: #1d6b3a; border: 1px solid #b7e0c2; }
.pd-result.fail { background: #fef3f2; color: #b42318; border: 1px solid #f3b4ad; }
.pickup-desk.embedded .pd-grid { grid-template-columns: minmax(240px, 340px) 1fr; }
@media (max-width: 860px) {
  .pd-grid, .pickup-desk.embedded .pd-grid { grid-template-columns: 1fr; }
  .pd-list { max-height: none; }
}
</style>
