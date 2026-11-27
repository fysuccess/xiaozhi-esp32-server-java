<script setup lang="ts">
import { useI18n } from 'vue-i18n'

defineProps<{
  /** 当前模式：manual（按住说话）或 auto（VAD 自动断句） */
  mode: 'manual' | 'auto'
}>()

defineEmits<{
  (e: 'update:mode', value: 'manual' | 'auto'): void
}>()

const { t } = useI18n()
</script>

<template>
  <div class="voice-mode-switch">
    <button
      type="button"
      class="mode-btn"
      :class="{ active: mode === 'manual' }"
      @click="$emit('update:mode', 'manual')"
    >
      {{ t('chat.voiceMode.manual') }}
    </button>
    <button
      type="button"
      class="mode-btn"
      :class="{ active: mode === 'auto' }"
      @click="$emit('update:mode', 'auto')"
    >
      {{ t('chat.voiceMode.auto') }}
    </button>
  </div>
</template>

<style scoped>
.voice-mode-switch {
  display: inline-flex;
  border-radius: 6px;
  overflow: hidden;
  border: 1px solid var(--ant-color-border);
}

.mode-btn {
  padding: 2px 10px;
  border: none;
  background: transparent;
  font-size: 11px;
  color: var(--ant-color-text-secondary);
  cursor: pointer;
  transition: all 0.2s;
}

.mode-btn.active {
  background: var(--ant-color-primary);
  color: #fff;
}

.mode-btn:not(.active):hover {
  background: var(--ant-color-fill-tertiary);
}
</style>
