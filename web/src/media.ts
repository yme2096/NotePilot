import { normalizeSpeech } from './audio-signal'
export const maxBytes = 100 * 1024 * 1024
export const maxSeconds = 60 * 60
export async function decode(file: Blob) {
  if (!file.size || file.size > maxBytes) throw new Error('Choose a media file between 1 byte and 100 MB.')
  const context = new AudioContext({sampleRate:16000})
  try {
    let data: AudioBuffer
    try { data = await context.decodeAudioData(await file.arrayBuffer()) }
    catch { throw new Error('Chrome could not decode this audio track. Try WAV, MP3 or WebM.') }
    if (data.duration > maxSeconds) throw new Error('Choose a recording of 60 minutes or less.')
    if (data.numberOfChannels === 1 && data.sampleRate === 16000) return normalizeSpeech(data.getChannelData(0))
    const target = new OfflineAudioContext(1, Math.ceil(data.duration * 16000), 16000)
    const source = target.createBufferSource()
    source.buffer = data
    source.connect(target.destination)
    source.start()
    return normalizeSpeech((await target.startRendering()).getChannelData(0))
  } finally { await context.close() }
}
export async function capture(source: 'mic' | 'tab', deviceId: string) {
  if (source === 'mic') return navigator.mediaDevices.getUserMedia({audio: deviceId ? {deviceId:{exact:deviceId}} : true})
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
  if (!stream.getAudioTracks().length) {
    stream.getTracks().forEach(t => t.stop())
    throw new Error('Select a tab and turn on tab audio sharing.')
  }
  return stream
}
