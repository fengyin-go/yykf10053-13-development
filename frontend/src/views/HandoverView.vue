<template>
  <section class="page handover-page" data-testid="handover-page">
    <header class="page-head">
      <div>
        <h2>交接候车视图</h2>
        <p class="page-desc">
          手机值守员按目的地院与等候状态分列领单；逐张触摸生成检伤接车凭条，
          检伤登记转运方式后把实际领单与接车结果回写候车清单。
        </p>
      </div>
      <div class="page-actions">
        <RouterLink class="btn" to="/triage" data-testid="goto-triage-page">前往检伤分类页</RouterLink>
        <button class="btn" type="button" data-testid="handover-reset" @click="resetAll">恢复 T41–T45 示例现场</button>
      </div>
    </header>

    <div class="ho-policy-banner" data-testid="policy-banner">
      <strong>交接与改派规则：</strong>
      <ol>
        <li>候车视图按「目的地院 × 等候状态」分列，同目的地还可领的单逐张触摸领取，卡片列出已经由哪个人领取。</li>
        <li>领单确认已发、检伤未签认期间被改派到另一医院/候车组的单（如 T42），原凭条标记「改派失效」并留档：<em>不能凭原领单完成接车</em>，只能交新候车组重新领取；原手机与新组都能查到取舍记录和原凭条。</li>
        <li>已被检伤采用的原凭条仍可查到车辆、转运方式与实际接车医院（如 T41 先在医院A接车、后改派医院B，A 的接车记录不变）。</li>
        <li>两人同时领取同一名伤员只产生一张有效接车凭条；划动途中单据换位时，手势末尾落在同位的另一张卡片（如 T43）不会误领。</li>
      </ol>
    </div>

    <div class="ho-tabs" role="tablist" aria-label="交接候车与检伤凭条切换">
      <button
        type="button"
        role="tab"
        class="ho-tab"
        :class="{ active: tab === 'board' }"
        :aria-selected="tab === 'board'"
        data-testid="tab-board"
        @click="switchTab('board')"
      >
        交接候车列
        <span class="ho-tab-badge" data-testid="tab-board-badge">{{ counts.claimable + counts.claimed }}</span>
      </button>
      <button
        type="button"
        role="tab"
        class="ho-tab"
        :class="{ active: tab === 'desk' }"
        :aria-selected="tab === 'desk'"
        data-testid="tab-desk"
        @click="switchTab('desk')"
      >
        检伤接车凭条
        <span class="ho-tab-badge" data-testid="tab-desk-badge">{{ counts.pendingVouchers }}</span>
      </button>
    </div>

    <WaitingBoard v-if="tab === 'board'" :key="`board-${resetKey}`" />
    <PickupDesk v-else :key="`desk-${resetKey}`" />
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import PickupDesk from '@/components/handover/PickupDesk.vue'
import WaitingBoard from '@/components/handover/WaitingBoard.vue'
import { useHandover } from '@/composables/useHandover'
import { boardCounts } from '@/domain/handover'

const route = useRoute()
const router = useRouter()
const { state, service } = useHandover()

type TabKey = 'board' | 'desk'
const tab = ref<TabKey>(route.query.tab === 'desk' ? 'desk' : 'board')
const resetKey = ref(0)
const counts = computed(() => boardCounts(state.value))

function switchTab(next: TabKey) {
  tab.value = next
  void router.replace({ path: '/handover', query: next === 'desk' ? { tab: 'desk' } : {} })
}

function resetAll() {
  service.reset()
  resetKey.value += 1
  tab.value = 'board'
  void router.replace({ path: '/handover' })
}
</script>

<style scoped>
.handover-page { max-width: 1480px; }
.ho-policy-banner {
  background: linear-gradient(180deg, #fbf7ec, #fdf9f0);
  border: 1px solid #e3c98f;
  border-radius: 12px;
  padding: 12px 16px;
  margin: 4px 0 16px;
  font-size: 13px;
  line-height: 1.75;
  color: #5c4413;
}
.ho-policy-banner strong { color: #8a5a12; }
.ho-policy-banner ol { margin: 6px 0 0; padding-left: 20px; display: flex; flex-direction: column; gap: 3px; }
.ho-policy-banner em { font-style: normal; font-weight: 800; color: #b42318; }
.ho-tabs { display: flex; gap: 8px; margin-bottom: 16px; border-bottom: 2px solid var(--border, #cfdbd5); }
.ho-tab {
  appearance: none; border: none; background: transparent; cursor: pointer;
  padding: 10px 18px; font: inherit; font-size: 15px; font-weight: 700; color: var(--muted, #50665e);
  border-bottom: 3px solid transparent; margin-bottom: -2px; display: inline-flex; align-items: center; gap: 8px;
  min-height: 44px;
}
.ho-tab.active { color: #173c32; border-bottom-color: #175849; }
.ho-tab-badge { font-size: 12px; background: #e6ede7; color: #344e40; border-radius: 999px; padding: 1px 9px; font-weight: 700; }
.ho-tab.active .ho-tab-badge { background: #175849; color: #fff; }
@media (max-width: 720px) {
  .ho-policy-banner { font-size: 12.5px; padding: 10px 12px; }
  .ho-tab { padding: 10px 12px; font-size: 14px; flex: 1; justify-content: center; }
}
</style>
