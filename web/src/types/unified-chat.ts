/**
 * 统一聊天消息类型
 *
 * 合并了原 types/chat.ts 的 ChatMessage（SSE 文本流）和
 * services/websocket.ts 的 ChatMessage（WebSocket 语音+文本），
 * 统一用于 ChatView 的消息展示。
 */

/** 聊天消息（前端视图模型） */
export interface UnifiedMessage {
  id: number
  role: 'user' | 'assistant' | 'system'
  content: string
  timestamp: Date

  // --- 语音相关（原 FloatingChat） ---
  /** 服务端下发的情绪标签（neutral/happy/sad ...） */
  emotion?: string
  /** 该条用户消息是否通过语音输入 */
  isVoiceInput?: boolean

  // --- 思考相关（原 ChatView SSE） ---
  /** 思考过程内容（仅 assistant 且开启深度思考时有值） */
  thinking?: string
  /** 思考是否已完成（切换 UI：思考中... → 已完成思考） */
  thinkingDone?: boolean
  /** 首个思考片段到达的时间戳，用于计算本轮思考耗时 */
  thinkingStartedAt?: number
  /** 思考阶段耗时（毫秒） */
  thinkingDurationMs?: number

  // --- 流式状态 ---
  /** 流式接收中 */
  streaming?: boolean
}

/** 情绪标签到 emoji 映射，取值与后端 EmojiUtils.EMOTION_TO_EMOJIS 的首项一致 */
export const EMOTION_EMOJI: Record<string, string> = {
  neutral: '\u{1F610}',
  happy: '\u{1F60A}',
  laughing: '\u{1F600}',
  funny: '\u{1F602}',
  sad: '\u{1F622}',
  angry: '\u{1F620}',
  crying: '\u{1F62D}',
  loving: '\u{1F60D}',
  embarrassed: '\u{1F633}',
  surprised: '\u{1F62E}',
  shocked: '\u{1F631}',
  thinking: '\u{1F914}',
  winking: '\u{1F609}',
  cool: '\u{1F60E}',
  relaxed: '\u{1F60C}',
  delicious: '\u{1F60B}',
  kissy: '\u{1F618}',
  confident: '\u{1F4AA}',
  sleepy: '\u{1F634}',
  silly: '\u{1F61B}',
  confused: '\u{1F615}',
}

export function emotionToEmoji(emotion?: string): string {
  return emotion ? EMOTION_EMOJI[emotion] ?? '' : ''
}
