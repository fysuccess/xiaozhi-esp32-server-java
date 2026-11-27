<script setup lang="ts">
import { ref, onBeforeUnmount, watch } from 'vue'

const props = defineProps<{
  /** 当前音量 0-1 */
  level: number
  /** 是否正在录音 */
  active: boolean
}>()

const elapsed = ref(0)
let timer: number | null = null

watch(
  () => props.active,
  (active) => {
    if (active) {
      elapsed.value = 0
      timer = window.setInterval(() => {
        elapsed.value++
      }, 1000)
    } else {
      if (timer !== null) {
        clearInterval(timer)
        timer = null
      }
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (timer !== null) clearInterval(timer)
})

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}
</script>

<template>
  <div v-if="active" class="voice-visualizer">
    <div class="bars">
      <span
        v-for="i in 5"
        :key="i"
        class="bar"
        :style="{
          height: `${Math.max(4, level * 28 * (0.5 + Math.random() * 0.5))}px`,
        }"
      ></span>
    </div>
    <span class="timer">{{ formatTime(elapsed) }}</span>
  </div>
</template>

<style scoped>
.voice-visualizer {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 0;
}

.bars {
  display: flex;
  align-items: center;
  gap: 3px;
  height: 28px;
}

.bar {
  width: 3px;
  min-height: 4px;
  border-radius: 2px;
  background: var(--ant-color-primary);
  transition: height 0.1s ease;
}

.timer {
  font-size: 12px;
  color: var(--ant-color-text-tertiary);
  font-variant-numeric: tabular-nums;
}
</style>
