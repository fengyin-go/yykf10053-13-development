import { onUnmounted, ref } from 'vue'

import { handoverService } from '@/api/handover-service'
import type { HandoverState } from '@/domain/handover'

/** 交接候车状态的响应式入口：服务每次提交或跨标签页 storage 事件都会刷新。 */
export function useHandover() {
  const state = ref<HandoverState>(handoverService.snapshot())
  const unsubscribe = handoverService.subscribe(() => {
    state.value = handoverService.snapshot()
  })
  onUnmounted(unsubscribe)
  return { state, service: handoverService }
}
