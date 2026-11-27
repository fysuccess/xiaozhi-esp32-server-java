/**
 * 统一聊天 Composable
 *
 * 通信走 WebSocket（复用 useWebSocket），历史走 REST API（复用 conversation / message 服务）。
 * 替代原 useChatSession（HTTP SSE）+ useWebSocket（FloatingChat 浮窗）的双轨实现。
 */

import { ref, computed, onBeforeUnmount } from 'vue'
import { message as antMessage } from 'ant-design-vue'
import { useI18n } from 'vue-i18n'
import { useUserStore } from '@/store/user'
import { useWebSocket } from '@/composables/useWebSocket'
import {
  queryConversations,
  renameConversation as renameConversationApi,
  deleteConversations as deleteConversationsApi,
} from '@/services/conversation'
import { queryMessages } from '@/services/message'
import type { Conversation } from '@/types/chat'
import type { Message as HistoryMessage } from '@/types/message'
import type { UnifiedMessage } from '@/types/unified-chat'
import type { WebSocketMessage } from '@/services/websocket'
import { createVadClient, type VadClient } from '@/services/vadClient'
import { getMediaStream } from '@/services/audioRecorder'

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

export function useUnifiedChat() {
  const { t } = useI18n()
  const userStore = useUserStore()

  // ---------- WebSocket 层 ----------
  const ws = useWebSocket()

  // ---------- 会话状态 ----------
  const sessionId = ref<string>('')
  const connecting = ref(false)

  // 历史会话列表
  const conversations = ref<Conversation[]>([])
  const loadingConversations = ref(false)

  // 统一消息列表
  const messages = ref<UnifiedMessage[]>([])
  const sending = ref(false)
  const messageIdCounter = ref(0)

  // 思考区域展开/收起状态
  const thinkingExpanded = ref<Record<number, boolean>>({})

  // 输入模式
  const isVoiceMode = ref(false)
  const isRecording = ref(false)
  /** manual: 按住说话；auto: VAD 自动断句 */
  const voiceInputMode = ref<'manual' | 'auto'>('manual')
  /** 实时音量（0-1），供可视化组件使用 */
  const voiceLevel = ref(0)

  // ---------- VAD 客户端（auto 模式） ----------
  let vadInstance: VadClient | null = null

  function getOrCreateVad(): VadClient {
    if (!vadInstance) {
      vadInstance = createVadClient(
        { speechThreshold: 0.02, silenceTimeoutMs: 1500 },
        {
          onVolumeChange: (level) => {
            voiceLevel.value = level
          },
          onSpeechEnd: () => {
            if (voiceInputMode.value === 'auto' && isRecording.value) {
              stopRecording()
            }
          },
        },
      )
    }
    return vadInstance
  }

  // ---------- WebSocket 配置 ----------
  const virtualDeviceId = computed(() =>
    userStore.userInfo?.userId ? `user_chat_${userStore.userInfo.userId}` : '',
  )

  const wsConfig = computed(() => ({
    url: userStore.wsConfig.url,
    deviceId: virtualDeviceId.value,
    token: userStore.token,
  }))

  // ---------- AI 回复构建状态 ----------
  // 当前正在构建的 AI 回复在 messages 数组中的引用
  let currentAssistant: UnifiedMessage | null = null
  // 情绪消息可能早于 sentence_start 到达，先暂存
  let pendingEmotion: string | null = null

  // ---------- WebSocket 消息处理 ----------
  function handleWsMessage(data: WebSocketMessage) {
    switch (data.type) {
      case 'stt':
        onSttMessage(data)
        break
      case 'tts':
        onTtsMessage(data)
        break
      case 'llm':
        onLlmMessage(data)
        break
    }
  }

  function onSttMessage(data: WebSocketMessage) {
    if (!data.text) return
    messages.value.push({
      id: ++messageIdCounter.value,
      role: 'user',
      content: data.text,
      timestamp: new Date(),
      isVoiceInput: true,
    })
  }

  function onTtsMessage(data: WebSocketMessage) {
    if (data.state === 'start') {
      // 新一轮 AI 回复开始，重置
      currentAssistant = null
      pendingEmotion = null
    } else if (data.state === 'sentence_start' && data.text) {
      if (!currentAssistant) {
        // 第一句：创建新的 AI 消息
        messages.value.push({
          id: ++messageIdCounter.value,
          role: 'assistant',
          content: data.text,
          timestamp: new Date(),
          streaming: true,
          emotion: pendingEmotion ?? undefined,
        })
        pendingEmotion = null
        // 回读响应式代理引用
        currentAssistant = messages.value[messages.value.length - 1]!
      } else {
        // 内容到达，标记思考完成
        if (currentAssistant.thinkingStartedAt && !currentAssistant.thinkingDone) {
          currentAssistant.thinkingDone = true
          currentAssistant.thinkingDurationMs = Date.now() - currentAssistant.thinkingStartedAt
        }
        // 后续句子追加
        currentAssistant.content += data.text
      }
    } else if (data.state === 'stop') {
      // 本轮 AI 回复结束
      if (currentAssistant) {
        currentAssistant.streaming = false
      }
      currentAssistant = null
      pendingEmotion = null
      sending.value = false
    }
  }

  function onLlmMessage(data: WebSocketMessage) {
    if (data.emotion) {
      if (currentAssistant) {
        currentAssistant.emotion = data.emotion
      } else {
        pendingEmotion = data.emotion
      }
    }

    // 思考过程：追加到当前 AI 消息的 thinking 字段
    const thinking = data['thinking'] as string | undefined
    if (thinking) {
      if (!currentAssistant) {
        // thinking 先于 tts/sentence_start 到达，先创建占位 AI 消息
        messages.value.push({
          id: ++messageIdCounter.value,
          role: 'assistant',
          content: '',
          timestamp: new Date(),
          streaming: true,
          thinking: thinking,
          thinkingStartedAt: Date.now(),
        })
        currentAssistant = messages.value[messages.value.length - 1]!
      } else {
        if (!currentAssistant.thinkingStartedAt) {
          currentAssistant.thinkingStartedAt = Date.now()
        }
        currentAssistant.thinking = (currentAssistant.thinking || '') + thinking
      }
    }
  }

  // 注册消息处理器
  ws.onMessage(handleWsMessage)

  // ---------- 连接管理 ----------
  async function ensureConnection(): Promise<boolean> {
    if (!virtualDeviceId.value) {
      antMessage.error(t('chat.connectFirst'))
      return false
    }
    if (ws.isConnected.value) return true

    connecting.value = true
    try {
      const ok = await ws.connect(wsConfig.value)
      if (!ok) {
        antMessage.error(t('chat.floating.connectFailed'))
        return false
      }
      return true
    } catch (e) {
      antMessage.error(t('chat.floating.connectError', { error: errorText(e) }))
      return false
    } finally {
      connecting.value = false
    }
  }

  // ---------- 历史会话 ----------
  async function loadConversations() {
    loadingConversations.value = true
    try {
      const res = await queryConversations({ pageNo: 1, pageSize: 50 })
      if (res.code !== 200) throw new Error(res.message)
      conversations.value = res.data.list
    } catch (e) {
      antMessage.error(t('chat.loadConversationsFailed', { error: errorText(e) }))
    } finally {
      loadingConversations.value = false
    }
  }

  async function selectConversation(
    conv: Conversation,
    onAfterLoad?: () => void,
  ): Promise<boolean> {
    if (sending.value) {
      antMessage.warning(t('chat.chatInProgress'))
      return false
    }
    if (sessionId.value === conv.sessionId) return false

    ws.disconnect()
    sessionId.value = conv.sessionId
    messages.value = []
    currentAssistant = null
    pendingEmotion = null

    try {
      const res = await queryMessages({
        pageNo: 1,
        pageSize: 100,
        sessionId: conv.sessionId,
      })

      const historyMsgs: UnifiedMessage[] = res.data.list.reverse().map((m: HistoryMessage) => ({
        id: ++messageIdCounter.value,
        role: m.sender === 'user' ? ('user' as const) : ('assistant' as const),
        content: m.message,
        timestamp: m.createTime ? new Date(m.createTime) : new Date(),
      }))

      messages.value = historyMsgs
      onAfterLoad?.()
      return true
    } catch (e) {
      antMessage.error(t('chat.loadMessagesFailed', { error: errorText(e) }))
      return false
    }
  }

  async function renameConversation(conv: Conversation, title: string): Promise<boolean> {
    try {
      const res = await renameConversationApi(conv.sessionId, title)
      if (res.code !== 200) {
        antMessage.error(res.message || t('common.updateFailed'))
        return false
      }
      conv.title = title
      return true
    } catch (e) {
      antMessage.error(t('chat.renameFailed', { error: errorText(e) }))
      return false
    }
  }

  async function removeConversations(sessionIds: string[]): Promise<boolean> {
    if (sending.value && sessionIds.includes(sessionId.value)) {
      antMessage.warning(t('chat.chatInProgress'))
      return false
    }
    try {
      const res = await deleteConversationsApi(sessionIds)
      if (res.code !== 200) {
        antMessage.error(res.message || t('common.deleteFailed'))
        return false
      }
    } catch (e) {
      antMessage.error(t('chat.deleteConversationsFailed', { error: errorText(e) }))
      return false
    }

    const removed = new Set(sessionIds)
    conversations.value = conversations.value.filter((c) => !removed.has(c.sessionId))
    if (removed.has(sessionId.value)) {
      ws.disconnect()
      sessionId.value = ''
      messages.value = []
    }
    return true
  }

  async function startNewChat() {
    ws.disconnect()
    ws.clearAllMessages()
    sessionId.value = ''
    messages.value = []
    sending.value = false
    currentAssistant = null
    pendingEmotion = null
  }

  // ---------- 发送文本消息 ----------
  async function sendTextMessage(text: string): Promise<boolean> {
    const trimmed = text.trim()
    if (!trimmed || sending.value) return false

    const connected = await ensureConnection()
    if (!connected) return false

    // 添加用户消息到统一列表
    messages.value.push({
      id: ++messageIdCounter.value,
      role: 'user',
      content: trimmed,
      timestamp: new Date(),
    })

    // 重置 AI 回复状态
    currentAssistant = null
    pendingEmotion = null
    sending.value = true

    const ok = ws.sendText(trimmed)
    if (!ok) {
      antMessage.error(t('chat.floating.sendFailed'))
      sending.value = false
      return false
    }

    return true
  }

  // ---------- 语音录制 ----------
  async function startRecording(): Promise<boolean> {
    if (isRecording.value) return false

    const connected = await ensureConnection()
    if (!connected) return false

    try {
      isRecording.value = true
      currentAssistant = null
      pendingEmotion = null
      await ws.startRecording()
      return true
    } catch {
      isRecording.value = false
      antMessage.error(t('chat.floating.micDenied'))
      return false
    }
  }

  async function stopRecording(): Promise<boolean> {
    if (!isRecording.value) return false

    // 停止 VAD 检测
    vadInstance?.stop()
    voiceLevel.value = 0

    try {
      isRecording.value = false
      sending.value = true
      await ws.stopRecording()
      return true
    } catch {
      antMessage.error(t('chat.floating.stopRecordFailed'))
      sending.value = false
      return false
    }
  }

  // ---------- 工具函数 ----------
  function toggleThinking(msgId: number) {
    thinkingExpanded.value[msgId] = !thinkingExpanded.value[msgId]
  }

  function toggleVoiceMode() {
    isVoiceMode.value = !isVoiceMode.value
    // 切换到文本模式时停止 auto 录音
    if (!isVoiceMode.value && isRecording.value) {
      stopRecording()
    }
  }

  function setVoiceInputMode(mode: 'manual' | 'auto') {
    voiceInputMode.value = mode
    // 切换模式时停止当前录音
    if (isRecording.value) {
      stopRecording()
    }
  }

  /**
   * Auto 模式：点击开始持续聆听，VAD 检测到说完后自动停止。
   */
  async function startAutoListening(): Promise<boolean> {
    const ok = await startRecording()
    if (!ok) return false

    // 获取 audioRecorder 的 MediaStream，启动 VAD 实时检测
    const stream = getMediaStream()
    if (stream) {
      getOrCreateVad().start(stream)
    }
    return true
  }

  function stopGeneration() {
    // WebSocket 模式下暂不支持中途停止，但保留接口兼容
    sending.value = false
    if (currentAssistant) {
      currentAssistant.streaming = false
    }
  }

  // ---------- 生命周期 ----------
  onBeforeUnmount(() => {
    ws.offMessage(handleWsMessage)
    vadInstance?.stop()
    vadInstance = null
  })

  return {
    // 连接状态
    isConnected: ws.isConnected,
    connectionStatus: ws.connectionStatus,
    reconnectSeconds: ws.reconnectSeconds,
    connecting,

    // 会话
    sessionId,
    conversations,
    loadingConversations,

    // 消息
    messages,
    sending,
    thinkingExpanded,

    // 输入模式
    isVoiceMode,
    isRecording,
    voiceInputMode,
    voiceLevel,

    // 操作
    ensureConnection,
    loadConversations,
    selectConversation,
    renameConversation,
    removeConversations,
    startNewChat,
    sendTextMessage,
    startRecording,
    stopRecording,
    toggleThinking,
    toggleVoiceMode,
    setVoiceInputMode,
    startAutoListening,
    stopGeneration,
  }
}
