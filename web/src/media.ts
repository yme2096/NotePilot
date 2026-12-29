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
    if (data.numberOfChannels === 1 && data.sampleRate === 16000) return data.getChannelData(0).slice()
    const target = new OfflineAudioContext(1, Math.ceil(data.duration * 16000), 16000)
    const source = target.createBufferSource()
    source.buffer = data
    source.connect(target.destination)
    source.start()
    return (await target.startRendering()).getChannelData(0).slice()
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


// Explicitly configured loopback-only companion fallback. Original media is
// preserved in IndexedDB. No network audio leaves the user's machine.
export async function decodeWithCompanion(file:Blob,key:string) {
  if(!key)throw new Error('Enter the local AI companion session token.')
  if(!file.size||file.size>maxBytes)throw new Error('Choose a media file between 1 byte and 100 MB.')
  const response=await fetch('http://127.0.0.1:8765/decode',{method:'POST',headers:{'Content-Type':'application/octet-stream',Authorization:'Bearer '+key},body:file,signal:AbortSignal.timeout(180000)})
  if(!response.ok)throw new Error('Local companion could not decode the recording (HTTP '+response.status+'). Original audio is preserved.')
  const raw=await response.arrayBuffer()
  if(!raw.byteLength||raw.byteLength%4||raw.byteLength>maxSeconds*16000*4)throw new Error('Local decoder returned invalid PCM.')
  const pcm=new Float32Array(raw)
  if(pcm.some(x=>!Number.isFinite(x)))throw new Error('Local decoder returned invalid samples.')
  return pcm
}

// A playable compatibility copy, not a replacement for the saved original.
export function pcmPlaybackWav(pcm:Float32Array){
  const data=new ArrayBuffer(44+pcm.length*2),view=new DataView(data)
  const ascii=(offset:number,text:string)=>{for(let i=0;i<text.length;i++)view.setUint8(offset+i,text.charCodeAt(i))}
  ascii(0,'RIFF');view.setUint32(4,data.byteLength-8,true);ascii(8,'WAVE');ascii(12,'fmt ')
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true)
  view.setUint32(24,16000,true);view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true)
  ascii(36,'data');view.setUint32(40,pcm.length*2,true)
  for(let i=0;i<pcm.length;i++){const x=Math.max(-1,Math.min(1,pcm[i]));view.setInt16(44+i*2,Math.round(x<0?x*32768:x*32767),true)}
  return new Blob([data],{type:'audio/wav'})
}
