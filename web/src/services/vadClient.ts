/**
 * 浏览器端简易 VAD（Voice Activity Detection）
 *
 * 基于 Web Audio API 的 AnalyserNode 计算实时音量，
 * 用于前端 UI 反馈和 auto 模式触发，不替代服务端 silero VAD。
 */

export interface VadClientOptions {
  /** 判定为"开始说话"的音量阈值（0-1），默认 0.02 */
  speechThreshold?: number
  /** 判定为"说完"的静音持续时间（毫秒），默认 1500 */
  silenceTimeoutMs?: number
  /** 音量检测频率（毫秒），默认 50 */
  pollIntervalMs?: number
}

export interface VadClientCallbacks {
  onSpeechStart?: () => void
  onSpeechEnd?: () => void
  onVolumeChange?: (level: number) => void
}

export interface VadClient {
  start: (stream: MediaStream) => void
  stop: () => void
  /** 当前是否检测到语音 */
  isSpeaking: () => boolean
}

export function createVadClient(
  options: VadClientOptions = {},
  callbacks: VadClientCallbacks = {},
): VadClient {
  const {
    speechThreshold = 0.02,
    silenceTimeoutMs = 1500,
    pollIntervalMs = 50,
  } = options

  let audioContext: AudioContext | null = null
  let analyser: AnalyserNode | null = null
  let sourceNode: MediaStreamAudioSourceNode | null = null
  let pollTimer: number | null = null
  let speaking = false
  let silenceStart = 0

  function computeVolume(): number {
    if (!analyser) return 0
    const data = new Uint8Array(analyser.frequencyBinCount)
    analyser.getByteFrequencyData(data)
    let sum = 0
    for (let i = 0; i < data.length; i++) {
      sum += data[i]!
    }
    return sum / (data.length * 255)
  }

  function poll() {
    const level = computeVolume()
    callbacks.onVolumeChange?.(level)

    if (level >= speechThreshold) {
      silenceStart = 0
      if (!speaking) {
        speaking = true
        callbacks.onSpeechStart?.()
      }
    } else if (speaking) {
      if (silenceStart === 0) {
        silenceStart = Date.now()
      } else if (Date.now() - silenceStart >= silenceTimeoutMs) {
        speaking = false
        silenceStart = 0
        callbacks.onSpeechEnd?.()
      }
    }
  }

  function start(stream: MediaStream) {
    stop()
    audioContext = new AudioContext()
    analyser = audioContext.createAnalyser()
    analyser.fftSize = 256
    analyser.smoothingTimeConstant = 0.8

    sourceNode = audioContext.createMediaStreamSource(stream)
    sourceNode.connect(analyser)

    speaking = false
    silenceStart = 0
    pollTimer = window.setInterval(poll, pollIntervalMs)
  }

  function stop() {
    if (pollTimer !== null) {
      clearInterval(pollTimer)
      pollTimer = null
    }
    if (sourceNode) {
      sourceNode.disconnect()
      sourceNode = null
    }
    if (audioContext && audioContext.state !== 'closed') {
      audioContext.close().catch(() => {})
      audioContext = null
    }
    analyser = null
    speaking = false
    silenceStart = 0
  }

  return {
    start,
    stop,
    isSpeaking: () => speaking,
  }
}
