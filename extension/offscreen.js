let recorder, tab, microphone, context, chunks, limit, pendingBlob
async function setRecorderState(state) {
  const response = await chrome.runtime.sendMessage({target:'background',action:'recorder-state',state})
  if (!response?.ok) throw new Error(response?.error || 'The recording status could not be saved.')
}

async function stopResources() {
  clearTimeout(limit)
  tab?.getTracks().forEach(track => track.stop())
  microphone?.getTracks().forEach(track => track.stop())
  await context?.close()
  tab = microphone = context = undefined
  await setRecorderState({state:'idle', pending:Boolean(pendingBlob?.size)})
}

async function deliver(action, app) {
  if (!pendingBlob?.size) throw new Error('No recording is ready.')
  const url = URL.createObjectURL(pendingBlob)
  try {
    const result = await chrome.runtime.sendMessage({target:'background',action,url,app})
    if (result?.error) throw new Error(result.error)
    if (!result?.ok) throw new Error('The recording could not be delivered.')
    if (action === 'download') {
      pendingBlob = undefined
      await setRecorderState({pending:false})
    }
  } finally {
    if (action === 'download') setTimeout(()=>URL.revokeObjectURL(url),60000)
    else URL.revokeObjectURL(url)
  }
}

chrome.runtime.onMessage.addListener((msg,sender,send) => {
  if (msg.target !== 'recorder') return
  async function handle() {
    if (msg.action === 'start') {
      if (recorder && recorder.state !== 'inactive') throw new Error('A recording is already running.')
      if (pendingBlob?.size) throw new Error('Download or discard the previous capture before starting a new one.')
      try {
        tab = await navigator.mediaDevices.getUserMedia({audio:{mandatory:{chromeMediaSource:'tab',chromeMediaSourceId:msg.streamId}},video:false})
        context = new AudioContext()
        const source = context.createMediaStreamSource(tab)
        source.connect(context.destination)
        let recordingStream = tab
        if (msg.mic) {
          microphone = await navigator.mediaDevices.getUserMedia({audio:true})
          const mix = context.createMediaStreamDestination()
          source.connect(mix)
          context.createMediaStreamSource(microphone).connect(mix)
          recordingStream = mix.stream
        }
        await context.resume()
        recorder = new MediaRecorder(recordingStream)
        chunks = []
        let size = 0
        recorder.ondataavailable = event => {
          if (event.data.size) { chunks.push(event.data); size += event.data.size }
          if (size > 95*1024*1024 && recorder.state !== 'inactive') recorder.stop()
        }
        recorder.onstop = () => {
          pendingBlob = new Blob(chunks,{type:recorder.mimeType})
          chunks = []
          void stopResources().catch(error=>setRecorderState({error:error.message}))
        }
        tab.getAudioTracks()[0].onended = () => { if (recorder.state !== 'inactive') recorder.stop() }
        recorder.start(1000)
        limit = setTimeout(()=>{if(recorder.state!=='inactive')recorder.stop()},60*60000)
        await setRecorderState({state:'recording',started:Date.now(),error:''})
      } catch (error) { await stopResources(); throw error }
    }
    if (msg.action === 'pause' && recorder?.state === 'recording') recorder.pause()
    if (msg.action === 'resume' && recorder?.state === 'paused') recorder.resume()
    if (msg.action === 'stop' && recorder?.state !== 'inactive') recorder?.stop()
    if (msg.action === 'download' || msg.action === 'transfer') await deliver(msg.action,msg.app)
    if (msg.action === 'discard') { pendingBlob = undefined; await setRecorderState({pending:false}) }
    if (msg.action === 'pause' || msg.action === 'resume') await setRecorderState({state:recorder?.state ?? 'idle'})
    return {ok:true}
  }
  handle().then(send,error=>send({error:error.message}))
  return true
})