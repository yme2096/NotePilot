import { MarkdownPreview } from './markdown-preview'
import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { get as dbGet, set as dbSet, del as dbDel } from 'idb-keyval'
import { AudioLines, Plus, Mic, Monitor, Upload, FileText, Star, Trash2, Search, Moon, Download, Square, Pause, Play } from 'lucide-react'
import { capture, decode, decodeWithCompanion, pcmPlaybackWav, maxBytes, maxSeconds } from './media'
import { assessTranscript, eligibleReplacement } from './transcription-quality'
import { type Entry, type Segment, type Mode, modes, clock, cite, generate, retrieve, subtitles } from './notes'
import { Account } from './account'
import './style.css'

const empty = (): Entry => ({id:crypto.randomUUID(), title:'Untitled session', created:new Date().toISOString(), duration:0, segments:[], outputs:{}, favorite:false, deleted:false})
function App({identity,onSignOut}:{identity:string;onSignOut:()=>void}) {
  const storageKey=(key:string)=>'account:'+encodeURIComponent(identity)+':'+key
  const get=<T,>(key:string)=>dbGet<T>(storageKey(key))
  const set=(key:string,value:unknown)=>dbSet(storageKey(key),value)
  const del=(key:string)=>dbDel(storageKey(key))
  const [entries, list] = useState<Entry[]>([])
  const [ready, setReady] = useState(false)
  const [active, select] = useState<string>()
  const [view, show] = useState('All sessions')
  const [input, choose] = useState('Microphone')
  const [panel, showPanel] = useState<'Transcript'|'Notes'|'Ask'>('Transcript')
  const [consent, agree] = useState(false)
  const [language, setLanguage] = useState('english')
  const [model, setModel] = useState('parakeet')
  const [provider,setProvider] = useState<'local'|'groq'|'machine'>('groq')
  const [companionToken,setCompanionToken] = useState('')
  const [qualityMode,setQualityMode] = useState<'fast'|'accurate'|'multilingual'>('accurate')
  const [device, setDevice] = useState('')
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [seconds, tick] = useState(0)
  const [recording, record] = useState<'idle'|'recording'|'paused'>('idle')
  const [busy, setBusy] = useState(false)
  const [message, notify] = useState('')
  const [query, search] = useState('')
  const [paste, setPaste] = useState('')
  const [question, ask] = useState('')
  const [thread, setThread] = useState<{question:string; segments:Segment[]}[]>([])
  const [mode, setMode] = useState<Mode>('Detailed notes')
  const [focus, setFocus] = useState('')
  const [length, setLength] = useState('Medium')
  const [format, setFormat] = useState('Markdown')
  const [editingNotes,setEditingNotes] = useState(false)
  const [audioUrl, setAudioUrl] = useState('')
  const [playbackVersion,setPlaybackVersion] = useState(0)
  const [compatibilityPlayback,setCompatibilityPlayback] = useState(false)
  const [dark, setDark] = useState(localStorage.getItem('theme') === 'dark')
  const audio = useRef<HTMLAudioElement>(null)
  const recorder = useRef<MediaRecorder>(null)
  const worker = useRef<Worker>(null)
  const processingRun = useRef(0)
  const entry = entries.find(item => item.id === active)
  const quality = entry ? assessTranscript(entry.segments,entry.duration) : null
  const needsAudioReview=Boolean(entry && audioUrl && !entry.transcriptReviewed)
  const repetitionOnly=Boolean(quality?.blocking && quality.warnings.every(w=>/^(Repeated|Near-identical) phrases/.test(w)))
  const blocked = Boolean((quality?.blocking && !(repetitionOnly && entry?.transcriptReviewed)) || entry?.transcriptionIssue || needsAudioReview)
  const update = (item: Entry) => list(current => [item,...current.filter(other => other.id !== item.id)])
  const error = (cause: unknown) => notify(cause instanceof Error ? cause.message : String(cause))
  useEffect(() => { get<Entry[]>('sessions').then(items => { list(items ?? []); setReady(true) }).catch(error) }, [])
  useEffect(() => { if (ready) void set('sessions', entries).catch(error) }, [entries, ready])
  useEffect(() => {
    let current = true
    let url: string | undefined
    setAudioUrl('')
    setThread([])
    setCompatibilityPlayback(false)
    if (active) void get<Blob>('media-playback:' + active).then(async copy => {
      const blob=copy??await get<Blob>('media:' + active)
      if (blob && current) { url = URL.createObjectURL(blob); setAudioUrl(url);setCompatibilityPlayback(Boolean(copy)) }
    }).catch(error)
    return () => { current = false; if (url) URL.revokeObjectURL(url) }
  }, [active,playbackVersion])
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.setItem('theme', dark ? 'dark' : 'light')
  }, [dark])
  useEffect(() => {
    if (recording !== 'recording') return
    const timer = window.setInterval(() => tick(value => value + 1), 1000)
    return () => clearInterval(timer)
  }, [recording])
  useEffect(() => { if (seconds >= maxSeconds && recorder.current?.state === 'recording') recorder.current.stop() }, [seconds])

  function open(id: string) { setEditingNotes(false); select(id); show('Workspace'); showPanel('Transcript'); notify('') }
  function newSession() { select(undefined); show('New session'); notify('') }
  async function processMedia(blob: Blob, title: string, previous?: Entry) {
    setBusy(true)
    const run = ++processingRun.current
    notify('Decoding audio…')
    // Persist the original before decoding. Failed/cancelled retries never replace previous work.
    let current: Entry = previous ? {...previous} : { ...empty(), title, duration: 0, segments: [], outputs: {}, staleOutputs:[], transcriptReviewed:false, transcriptionIssue: 'Transcription not completed. Retry using the original recording.' }
    try {
      if (!blob.size || blob.size > maxBytes) throw new Error('Choose a media file between 1 byte and 100 MB.')
      if (!previous) {
        await set('media:' + current.id, blob)
        update(current)
        if (run !== processingRun.current) return
        open(current.id)
      }
      if(provider==='machine' && !companionToken.trim())throw new Error('Start the local AI companion and enter its session token. Original audio is saved.')
      let buffer:Float32Array|undefined
      let raw:Blob|undefined
      try {buffer=await decode(blob)}catch(cause){
        if(provider==='groq' && (blob.type.includes('mp4') || /\.m4a$/i.test(title))) {
          // Groq accepts M4A directly; avoid local AAC/FFmpeg/Python dependencies.
          raw=blob
          notify('Chrome cannot decode M4A; using the authenticated Groq audio fallback…')
        } else if(provider==='machine') {
          notify('Browser codec unavailable; decoding on your local CPU companion…')
          buffer=await decodeWithCompanion(blob,companionToken)
          if(run !== processingRun.current)return
          try {await set('media-playback:'+current.id,pcmPlaybackWav(buffer));setPlaybackVersion(v=>v+1)}catch { /* original retained */ }
        } else throw cause
      }
      if (run !== processingRun.current) return
      current.duration = buffer ? buffer.length / 16000 : 0
      if (provider==='groq' && current.duration > 600) throw new Error('Cloud demo supports up to 10-minute English recordings. Original media is saved.')
      if (!previous) update({...current})
      if (provider==='groq' && !confirm('Send this audio to Groq Free through the NotePilot server for English speech recognition? Your original recording stays saved in this browser.')) {
        notify('Cloud transcription not authorized. Original recording is preserved for later retry.')
        setBusy(false); return
      }
      notify(provider==='machine'?'Preparing local CPU Whisper Large-v3…':provider==='groq'?'Preparing Groq speech recognition…':model==='parakeet'?'Loading accurate English recognition…':'Loading local Whisper model…')
      const job = provider==='machine'?new Worker(new URL('./local-transcribe.worker.ts',import.meta.url),{type:'module'}):provider==='groq' ? new Worker(new URL('./cloud-transcribe.worker.ts',import.meta.url),{type:'module'}) :
        model==='parakeet'?new Worker(new URL('./parakeet.worker.ts',import.meta.url),{type:'module'}):new Worker(new URL('./transcribe.worker.ts', import.meta.url), {type:'module'})
      worker.current = job
      function complete(message: string) {
        job.terminate()
        if (run !== processingRun.current) return
        worker.current = null; notify(message); setBusy(false)
      }
      const fail = (message:string) => complete('Transcription failed: '+message+' Original audio and previous saved work are preserved.')
      job.onerror = e => fail(e.message || 'Transcription could not start.')
      job.onmessageerror = () => fail('Invalid message from transcription worker.')
      job.onmessage = ({data}) => {
        if (run !== processingRun.current) return
        if (data.type === 'error') return fail(data.message)
        if (data.type === 'status') notify(data.message)
        if (data.type === 'chunk') {
          current = {...current, segments:[...current.segments, ...data.segments]}
          notify('Transcribing '+(provider==='groq'?'with Groq':'locally')+' · ' + data.progress + '%')
        }
        if (data.type === 'done') {
          if(typeof data.duration==='number' && Number.isFinite(data.duration) && data.duration>0 && data.duration<=600)
            current={...current,duration:data.duration}
          const report = assessTranscript(current.segments,current.duration,Boolean(data.speechDetected))
          const issue = [...report.warnings, data.coverageWarning, data.languageWarning].filter(Boolean).join(' ')
          const replacement=eligibleReplacement<Entry>({...current,transcriptionIssue:issue || undefined},previous,issue)
          if (!replacement) {
            complete('Retry needs review: '+issue+' Previous transcript and notes were kept.')
            return
          }
          update(replacement)
          complete(issue ? 'Transcript needs review: ' + issue : 'Transcript ready.')
        }
      }
      job.postMessage({...(raw?{raw}:{audio:buffer}),model:'onnx-community/whisper-' + model,language,
        ...(provider==='machine'?{key:companionToken}:{})},buffer?[buffer.buffer]:[])
    } catch (cause) { if (run === processingRun.current) { error(cause); setBusy(false) } }
  }
  async function startRecording() {
    if (!consent || busy) return
    setBusy(true)
    notify('')
    let stream: MediaStream | undefined
    try {
      stream = await capture(input === 'Microphone' ? 'mic' : 'tab',device)
      const captured = stream
      const media = new MediaRecorder(new MediaStream(captured.getAudioTracks()))
      recorder.current = media
      const chunks: Blob[] = []
      media.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      media.onstop = () => {
        captured.getTracks().forEach(track => track.stop())
        recorder.current = null
        record('idle')
        void processMedia(new Blob(chunks,{type:media.mimeType}),input + ' recording')
      }
      captured.getTracks().forEach(track => track.addEventListener('ended',() => { if (media.state !== 'inactive') media.stop() }))
      media.start(1000)
      tick(0)
      record('recording')
    } catch (cause) { stream?.getTracks().forEach(track => track.stop()); error(cause) }
    finally { setBusy(false) }
  }
  async function exportEntry(item: Entry, requestedFormat=format) {
    try {
      const note = item.outputs[mode] ?? item.segments.map(cite).join('\n')
      let blob = new Blob([note],{type:'text/plain;charset=utf-8'})
      const ext = requestedFormat === 'Markdown' ? 'md' : requestedFormat.toLowerCase()
      let filename = (item.title.replace(/[^\p{L}\p{N} -]/gu,'') || 'NotePilot') + '.' + ext
      if (panel==='Notes' && requestedFormat!=='JSON' && requestedFormat!=='SRT' && requestedFormat!=='VTT' && !item.outputs[mode]?.trim()) throw new Error('Generate or edit notes before exporting this output.')
      if ((blocked || item.staleOutputs?.includes(mode)) && !confirm('This content has unresolved transcript warnings or notes based on an older transcript. Export unverified material anyway?')) return
      if (requestedFormat === 'JSON') blob = new Blob([JSON.stringify(item,null,2)],{type:'application/json'})
      if (requestedFormat === 'SRT' || requestedFormat === 'VTT') blob = new Blob([subtitles(item.segments,requestedFormat === 'VTT')],{type:'text/plain;charset=utf-8'})
      if (requestedFormat === 'DOCX') {
        const { Document, Packer, Paragraph } = await import('docx')
        blob = await Packer.toBlob(new Document({sections:[{children:note.split('\n').map(text => new Paragraph(text))}]}))
      }
      if (requestedFormat === 'PDF') {
        const { createNotesPdf, pdfFilename } = await import('./notes-pdf')
        const outputMode=item.outputs[mode]?.trim()?mode:'Transcript'
        blob=createNotesPdf({title:item.title,created:item.created,duration:item.duration,mode:outputMode,markdown:note})
        filename=pdfFilename(item.title,outputMode)
      }
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url; link.download = filename
      document.body.appendChild(link);link.click();link.remove();setTimeout(() => URL.revokeObjectURL(url),1000)
    } catch(cause) { error(cause) }
  }
  useEffect(() => {
    function receive(event: MessageEvent) {
      if (event.origin !== location.origin || event.source !== window ||
          event.data?.source !== 'notepilot-extension' || !(event.data.blob instanceof Blob)) return
      const accepted = ready && !busy && recording === 'idle' && event.data.blob.size > 0 && event.data.blob.size <= maxBytes
      window.postMessage({source:'notepilot-web', id:event.data.id, accepted}, location.origin)
      if (accepted) void processMedia(event.data.blob,'Browser tab recording')
    }
    window.addEventListener('message',receive)
    return () => window.removeEventListener('message',receive)
  }, [ready,busy,recording,language,model,provider,companionToken])

  function writeNotes(item: Entry) {
    const report = assessTranscript(item.segments,item.duration)
    if (blocked || (report.blocking && !item.transcriptReviewed) || item.transcriptionIssue) { notify('AI notes blocked: ' + [item.transcriptionIssue,...report.warnings].filter(Boolean).join(' ') + ' Review the audio, edit the transcript, or retry transcription.'); return }
    const passages = item.segments.filter(segment=>segment.text.trim())
    const transcript = passages.map(s=>provider==='groq' && !(item.duration>0 && Number.isFinite(s.start) && s.start>=0 && s.end>=s.start && s.end<=item.duration+1)?(s.speaker?s.speaker+': ':'')+s.text:cite(s)).join('\n')
    if (provider==='groq' && transcript.length > 40000) {
      notify('Cloud demo notes support shorter transcripts (up to 10 minutes). Previous notes are safe.');return
    }
    if (transcript.length > 120_000) {
      notify('This local AI run exceeds 120,000 transcript characters. Split into shorter sessions; the original recording is safe.')
      return
    }
    if(provider==='groq' && !confirm('Send this transcript to Groq Free through the NotePilot server to generate AI '+mode+'?')) {
      notify('Cloud notes not authorized. Previous notes remain intact.'); return
    }
    if(provider==='machine' && !companionToken.trim()) {notify('Start the local notes companion and enter its session token. Previous notes remain intact.');return}
    const job = provider==='machine'?new Worker(new URL('./local-notes.worker.ts',import.meta.url),{type:'module'}):provider==='groq'?new Worker(new URL('./cloud-notes.worker.ts',import.meta.url),{type:'module'}):
      new Worker(new URL('./generate.worker.ts',import.meta.url),{type:'module'})
    worker.current = job
    setBusy(true)
    notify(provider==='groq'?'Starting Groq AI…':'Starting local AI…')
    const run = ++processingRun.current
    const targetMode = mode
    const finish = (message:string) => {
      if (run !== processingRun.current) return
      job.terminate()
      worker.current = null
      setBusy(false)
      notify(message)
    }
    job.onerror = event => finish(event.message || 'The local writing model could not start.')
    job.onmessageerror = () => finish('AI failed: invalid worker message. Previous notes were kept.')
    job.onmessage = ({data}) => {
      if (run !== processingRun.current) return
      if (data.error) return finish('AI failed: '+data.error+' Previous notes were kept.')
      if (data.status) notify(data.status)
      if (Object.hasOwn(data,'text')) {
        if (typeof data.text !== 'string' || !data.text.trim()) return finish('AI returned empty notes. Previous notes were kept.')
        update({...item,outputs:{...item.outputs,[targetMode]:data.text},staleOutputs:item.staleOutputs?.filter(m=>m!==targetMode)})
        setEditingNotes(false)
        showPanel('Notes')
        finish((provider==='groq'?'Groq':'Local')+' AI draft ready. Review required; not verified against audio.')
      }
    }
    job.postMessage({text:transcript,mode:targetMode,focus,length,...(provider==='machine'?{key:companionToken}:{})})
  }
  const aiSettings = <div className="controls"><label>AI processing<select aria-label="AI processing" disabled={busy || recording!=='idle'} value={provider} onChange={e=>{const next=e.target.value as typeof provider;setProvider(next);if(next==='machine'||next==='local'&&!language)setLanguage('english')}}><option value="groq">Online AI · Groq Free (recommended; no installs)</option><option value="local">Advanced · browser-local experimental</option><option value="machine">Advanced · optional CPU companion</option></select></label>
    {provider==='machine' && <><label>Companion session token<input type="password" autoComplete="off" value={companionToken} onChange={e=>setCompanionToken(e.target.value.trim())} disabled={busy}/></label><small>Start the free CPU AI companion on this computer. Audio and transcript are sent only to its loopback address; nothing leaves this device. <a href="https://github.com/yme2096/NotePilot/blob/fix/transcription-notes-quality/AI_PROVIDER_CHECKPOINT.md" target="_blank" rel="noreferrer">Local setup</a>. No paid API.</small></>}
    {provider==='groq' && <small>English demo: 5–10 minutes. Groq Free is configured securely on the NotePilot server. Sign in; audio and transcripts are sent only after separate consent. Free-tier limits apply. No key, Python, or local model download is needed.</small>}
    </div>
  const visible = entries.filter(item => (view === 'Trash' ? item.deleted : !item.deleted && (view !== 'Favorites' || item.favorite)) &&
    [item.title,item.tags ?? '',...item.segments.map(s=>s.text)].some(text=>text.toLowerCase().includes(query.toLowerCase())))
  async function permanentlyDelete(item:Entry) {
    if(!confirm('Permanently delete this recording, its audio, transcript and notes?'))return
    try {
      const response=await fetch('/api/v1/recordings/'+item.id,{method:'DELETE'})
      if(!response.ok)throw new Error('Sign in and retry deletion. Your recording has been preserved.')
      await del('media:'+item.id)
      await del('media-playback:'+item.id)
      const remaining=entries.filter(i=>i.id!==item.id)
      await set('sessions',remaining)
      list(remaining);select(undefined);show('All sessions');notify('Recording deleted.')
    }catch(cause){error(cause)}
  }
  function rename(item:Entry) {
    const title=prompt('Recording name',item.title)?.trim()
    if(title && title.length<=160)update({...item,title})
  }
  async function importLegacy() {
    // The pre-login workspace used global IndexedDB keys. Never assign ownership
    // automatically: the signed-in user must explicitly confirm a copy-only import.
    const old=await dbGet<Entry[]>('sessions')
    if(!Array.isArray(old) || !old.length){notify('No legacy local recordings found in this browser.');return}
    const existing=new Set(entries.map(e=>(e as Entry & {legacySourceId?:string}).legacySourceId).filter(Boolean))
    const eligible=old.filter(item=>item && typeof item.id==='string'
      && typeof item.title==='string' && Array.isArray(item.segments)
      && item.outputs && typeof item.outputs==='object' && !existing.has(item.id))
    if(!eligible.length){notify('All eligible legacy recordings are already copied.');return}
    if(!confirm('Import '+eligible.length+' legacy recordings from this browser into '+identity+'? Only proceed if these recordings belong to you. This creates copies and leaves all original legacy audio and sessions untouched.'))return
    const copies:Entry[]=[]
    try {
      for(const item of eligible){
        const id=crypto.randomUUID()
        const original=await dbGet<Blob>('media:'+item.id)
        const playback=await dbGet<Blob>('media-playback:'+item.id)
        if(original instanceof Blob)await set('media:'+id,original)
        if(playback instanceof Blob)await set('media-playback:'+id,playback)
        copies.push({...item,id,legacySourceId:item.id} as Entry)
      }
      const updated=[...copies,...entries]
      await set('sessions',updated)
      list(updated)
      notify('Imported '+copies.length+' legacy recordings into this account. Originals remain untouched.')
    }catch(cause){error(cause)}
  }
  const saved = entries.filter(item => !item.deleted)
  return <div className="shell">
    <aside className="rail">
      <div className="brand"><span><AudioLines size={22}/></span><b>NotePilot</b></div>
      <button className="primary new" disabled={!ready || busy || recording !== 'idle'} onClick={newSession}><Plus size={18}/> New session</button>
      <nav>{(['All sessions','Favorites','Trash','Account'] as const).map((name,index) => { const Icon = [FileText,Star,Trash2,FileText][index]; return <button key={name} disabled={busy || recording !== 'idle'} className={view===name?'selected':''} onClick={() => { show(name); search(''); notify('') }}><Icon size={17}/>{name}</button> })}</nav>
      <div className="rail-bottom"><button onClick={() => setDark(!dark)}><Moon size={17}/> {dark?'Light appearance':'Dark appearance'}</button><small>{provider==='groq'?'Online AI requires your permission':provider==='machine'?'AI stays on this device':'Media stays in this browser'}</small></div>
    </aside>
    <main>
      <header className="top"><span>Workspace <span className="crumb">/</span> {view}</span><span className="status"><i/> Local workspace</span></header>
      <div className="content">
      {message && <div role="status" className="notice">{message} {busy && <button onClick={() => { processingRun.current++; worker.current?.terminate(); worker.current=null; setBusy(false); notify('Processing cancelled. Original recording and previous saved work are preserved.') }}>Cancel</button>}</div>}
      {view === 'Account' ? <Account onImportLegacy={importLegacy} onIdentity={value=>{if(!value)onSignOut()}} onImport={item=>{update(item);open(item.id)}}/> : view === 'New session' ? <>
        <h1>New session</h1><p className="lead">Record, import or paste a transcript to start taking notes.</p>
        <div className="choices">{['Microphone','Browser tab','Upload media','Paste transcript'].map((label,index) => { const Icon = [Mic,Monitor,Upload,FileText][index]; return <button disabled={busy || recording !== 'idle'} key={label} className={input===label?'picked':''} onClick={() => choose(label)}><Icon size={22}/>{label}</button> })}</div>
        <section className="card setup">
          <h2>{input}</h2>
          {aiSettings}
          {input !== 'Paste transcript' && <div className="controls"><label>Quality mode<select aria-label="Transcription quality mode" disabled={busy || recording!=='idle' || provider!=='local'} value={qualityMode} onChange={e=>{const next=e.target.value as typeof qualityMode;setQualityMode(next);setModel(next==='fast'?'tiny':next==='accurate'?(language==='english'?'parakeet':'base'):'small')}}><option value="fast">Fast · Tiny (lower accuracy)</option><option value="accurate">Accurate · Parakeet (English) / Base</option><option value="multilingual">Multilingual · Small (slow on CPU)</option></select></label><label>Language<select disabled={busy || recording!=='idle' || provider==='machine'} value={language} onChange={e=>{setLanguage(e.target.value);if(e.target.value!=='english'&&model==='parakeet')setModel('small')}}><option value="english">English</option>{provider==='groq' && <option value="">Auto-detect / mixed (experimental)</option>}<option value="telugu">Telugu (experimental)</option><option value="hindi">Hindi (experimental)</option></select></label><label>Speech model<select disabled={busy || recording!=='idle' || provider!=='local'} value={model} onChange={e=>{setModel(e.target.value);if(e.target.value==='parakeet')setLanguage('english');setQualityMode(e.target.value==='tiny'?'fast':e.target.value==='small'?'multilingual':'accurate')}}><option value="parakeet">Parakeet (English, accurate)</option><option value="tiny">Tiny</option><option value="base">Base</option><option value="small">Small (higher resource use)</option><option value="large-v3-turbo">Large-v3 Turbo (experimental; large download)</option></select></label></div>}
          {input === 'Paste transcript' ? <><textarea aria-label="Transcript" placeholder="Paste your transcript here…" value={paste} maxLength={250000} onChange={e=>setPaste(e.target.value)}/><button className="primary" disabled={!paste.trim()} onClick={() => { const item=empty(); item.title='Imported transcript'; item.segments=paste.trim().split(/\n+/).filter(line=>line.trim()).map(text=>({start:0,end:0,text:text.trim()})); update(item); open(item.id); setPaste('') }}>Create session</button></> :
          input === 'Upload media' ? <label className="upload"><Upload size={26}/> Select audio or video · Cloud demo up to 10 minutes<input type="file" accept="audio/*,video/*,.m4a,.mov" disabled={busy} onChange={e=>{ const file=e.target.files?.[0]; if(file) void processMedia(file,file.name.slice(0,160)) }}/></label> :
          <>{input === 'Microphone' && <div className="controls"><label>Input device<select value={device} onChange={e=>setDevice(e.target.value)}><option value="">System default</option>{devices.map(item=><option key={item.deviceId} value={item.deviceId}>{item.label || 'Microphone'}</option>)}</select></label><button onClick={async()=>{ try{const s=await capture('mic',''); s.getTracks().forEach(t=>t.stop()); setDevices((await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audioinput' && d.deviceId))}catch(cause){error(cause)} }}>Find microphones</button></div>}
          <label className="check"><input type="checkbox" checked={consent} disabled={recording!=='idle'} onChange={e=>agree(e.target.checked)}/> I have permission to record this session.</label>
          {recording === 'idle' ? <button className="primary" disabled={!consent || busy} onClick={startRecording}><Mic size={16}/> Start recording</button> : <div className="controls"><strong aria-live="polite" className="recording">{recording === 'paused' ? 'Paused' : '● Recording'} · {clock(seconds)}</strong><button onClick={() => { if (recording==='paused') { recorder.current?.resume(); record('recording') } else { recorder.current?.pause(); record('paused') } }}>{recording==='paused'?<Play size={15}/>:<Pause size={15}/>} {recording==='paused'?'Resume':'Pause'}</button><button onClick={()=>recorder.current?.stop()}><Square size={15}/> Stop</button></div>}</>}
        </section>
      </> : view === 'Workspace' && entry ? <>
        <input className="title" aria-label="Session name" value={entry.title} readOnly={busy} maxLength={160} onChange={e=>update({...entry,title:e.target.value})}/>
        <p className="lead">{new Date(entry.created).toLocaleDateString()} · {entry.duration ? clock(entry.duration) : 'Untimed transcript'}</p>
        {audioUrl && <><audio ref={audio} src={audioUrl} controls/>{compatibilityPlayback && <small>Compatible playback copy. Original recording is retained for retry.</small>}</>}
        {aiSettings}
        <div className="controls"><label>Tags<input aria-label="Tags" value={entry.tags ?? ''} disabled={busy} onChange={e=>update({...entry,tags:e.target.value})}/></label><button disabled={busy} onClick={()=>update({...entry,favorite:!entry.favorite})}><Star size={16} fill={entry.favorite?'currentColor':'none'}/> {entry.favorite?'Favorited':'Favorite'}</button>
        <button disabled={busy} onClick={()=>{update({...entry,deleted:!entry.deleted});show(entry.deleted?'All sessions':'Trash')}}>{entry.deleted?'Restore':'Move to trash'}</button>
        {entry.deleted && <button onClick={()=>void permanentlyDelete(entry)}>Delete permanently</button>}
        {audioUrl && <label>Retry language<select aria-label="Retry language" value={language} disabled={busy || provider==='machine'} onChange={e=>{setLanguage(e.target.value);if(e.target.value!=='english'&&model==='parakeet')setModel('small')}}><option value="english">English</option>{provider==='groq' && <option value="">Auto-detect / mixed (experimental)</option>}<option value="telugu">Telugu (experimental)</option><option value="hindi">Hindi (experimental)</option></select></label>}
        {audioUrl && <label>Retranscription model<select aria-label="Retry with model" value={model} disabled={busy || provider!=='local'} onChange={e=>{setModel(e.target.value);if(e.target.value==='parakeet')setLanguage('english');setQualityMode(e.target.value==='tiny'?'fast':e.target.value==='small'?'multilingual':'accurate')}}><option value="parakeet">Parakeet (English, accurate)</option><option value="tiny">Fast · Tiny</option><option value="base">Accurate · Base</option><option value="small">Multilingual · Small</option><option value="large-v3-turbo">Large-v3 Turbo (experimental; large download)</option></select></label>}
        {audioUrl && <button disabled={busy} onClick={async()=>{try{const blob=await get<Blob>('media:'+entry.id); if(blob && (!entry.segments.length || confirm('Replace the current transcript and generated notes?'))) void processMedia(blob,entry.title,entry)}catch(cause){error(cause)}}}>Retry transcription</button>}
        <label>Export format<select value={format} onChange={e=>setFormat(e.target.value)}>{['Markdown','TXT','JSON','SRT','VTT','PDF','DOCX'].map(f=><option key={f}>{f}</option>)}</select></label><button onClick={()=>exportEntry(entry)}><Download size={16}/> Export</button></div>
        {blocked && <div role="alert" className="notice"><strong>{entry.transcriptionIssue || quality?.blocking?'Transcript quality warning.':'Review transcription before generating notes.'}</strong> {[entry.transcriptionIssue,...(quality?.warnings??[])].filter(Boolean).join(' ')} Compare with original audio; retry or edit any incorrect words. Notes generation requires a usable, reviewed transcript. {(needsAudioReview || entry.transcriptionIssue) && (!quality?.blocking || repetitionOnly && audioUrl) && <button disabled={busy} onClick={()=>{if(confirm('I checked the entire recording and corrected or confirmed the transcript, including any genuine repetitions.'))update({...entry,transcriptionIssue:undefined,transcriptReviewed:true})}}>Confirm reviewed transcript</button>}</div>}
        <div className="tabs">{(['Transcript','Notes','Ask'] as const).map(tab=><button key={tab} className={panel===tab?'selected':''} onClick={()=>showPanel(tab)}>{tab}</button>)}</div>
        <section className="card workspace">
        {panel === 'Transcript' && <><label className="search"><Search size={17}/><input value={query} placeholder="Find in transcript" onChange={e=>search(e.target.value)}/></label>
          {entry.segments.map((segment,index)=>segment.text.toLowerCase().includes(query.toLowerCase()) && <div className="segment" key={index}>
          <button disabled={!audioUrl} onClick={()=>{ if(audio.current) audio.current.currentTime=segment.start }}>{clock(segment.start)}</button>
          <input aria-label={'Speaker for segment ' + (index + 1)} placeholder="Speaker" value={segment.speaker ?? ''} disabled={busy} onChange={e=>update({...entry,segments:entry.segments.map((s,i)=>i===index?{...s,speaker:e.target.value}:s)})}/>
          <textarea aria-label={'Transcript segment ' + (index + 1)} value={segment.text} disabled={busy} onChange={e=>update({...entry,transcriptReviewed:false,staleOutputs:Object.keys(entry.outputs) as Mode[],transcriptionIssue:'Transcript edited. Review against the recording before generating fresh notes.',segments:entry.segments.map((s,i)=>i===index?{...s,text:e.target.value}:s)})}/><button disabled={busy} onClick={()=>{if(confirm('Remove this transcript segment? The original audio is preserved.'))update({...entry,transcriptReviewed:false,staleOutputs:Object.keys(entry.outputs) as Mode[],transcriptionIssue:'Transcript edited. Review against the recording before generating fresh notes.',segments:entry.segments.filter((_,i)=>index!==i)})}}>Remove segment</button></div>)}
          {!entry.segments.length && <p>No usable transcript yet. Retry transcription or enter the words while listening to the original recording.</p>}
          {audioUrl && <button disabled={busy} onClick={()=>{const start=Math.min(Math.max(0,audio.current?.currentTime??0),Math.max(0,entry.duration-.1));update({...entry,transcriptReviewed:false,staleOutputs:Object.keys(entry.outputs) as Mode[],transcriptionIssue:'Manual transcript editing in progress. Review the complete recording.',segments:[...entry.segments,{start,end:Math.min(entry.duration,start+5),text:''}].sort((a,b)=>a.start-b.start)})}}>Add transcript segment at playback position</button>}</>}
        {panel === 'Notes' && <><div className="controls"><label>Output<select disabled={busy} value={mode} onChange={e=>{setMode(e.target.value as Mode);setEditingNotes(false)}}>{modes.map(m=><option key={m}>{m}</option>)}</select></label>
          {mode==='Custom notes' && <><label>Focus<input value={focus} onChange={e=>setFocus(e.target.value)}/></label><label>Length<select value={length} onChange={e=>setLength(e.target.value)}>{['Very short','Short','Medium','Detailed','Comprehensive'].map(l=><option key={l}>{l}</option>)}</select></label></>}
          <button disabled={busy || !entry.segments.length || blocked} onClick={()=>{if(!entry.outputs[mode] || confirm('Replace the current notes for this output?'))update({...entry,outputs:{...entry.outputs,[mode]:generate(entry,mode,focus,length)},staleOutputs:entry.staleOutputs?.filter(m=>m!==mode)})}}>Generate source excerpts</button>{<button className="primary" disabled={busy || !entry.segments.length || blocked} onClick={()=>{if(!entry.outputs[mode] || confirm("Replace the current output with an AI draft?")) writeNotes(entry)}}>{provider==='groq'?'Generate AI notes (Groq)':provider==='machine'?'Generate AI notes (local 7B)':'Generate AI notes (local)'}</button>}</div>
          <small>AI drafts require review against the recording. Edits save automatically.</small>
          {entry.staleOutputs?.includes(mode) && <p role="alert">These notes were generated before the transcript was edited. Regenerate or verify and edit them before export.</p>}
          <div className="note-toolbar"><button className="primary" disabled={busy || !entry.outputs[mode]?.trim()} onClick={()=>void exportEntry(entry,'PDF')}><Download size={17}/> Download PDF</button><button disabled={busy} onClick={()=>setEditingNotes(v=>!v)}>{editingNotes?'Preview notes':'Edit notes'}</button></div>
          {editingNotes || !entry.outputs[mode]?.trim() ? <textarea className="editor" aria-label={mode} disabled={busy} value={entry.outputs[mode] ?? ''} placeholder="Generated notes appear here. Your edits save automatically." onChange={e=>{setEditingNotes(true);update({...entry,outputs:{...entry.outputs,[mode]:e.target.value},staleOutputs:entry.staleOutputs?.filter(m=>m!==mode)})}}/> : <MarkdownPreview text={entry.outputs[mode]??''}/>}</>}
        {panel === 'Ask' && <><p>Find passages related to a question.</p><form className="controls" onSubmit={e=>{e.preventDefault(); if(question.trim()){setThread(items=>[...items,{question,segments:retrieve(entry.segments,question)}]);ask('')}}}><input aria-label="Question" placeholder="What did the speaker say about…" value={question} onChange={e=>ask(e.target.value)}/><button className="primary">Find passages</button></form>
          {thread.map((item,index)=><article key={index}><h3>{item.question}</h3>{item.segments.length ? item.segments.map((s,i)=><p key={i}>{cite(s)}</p>) : <p>No matching information in this transcript.</p>}</article>)}</>}
        </section>
        {!busy && <Account onImportLegacy={importLegacy} onIdentity={value=>{if(!value)onSignOut()}} entry={entry} onImport={item=>{update(item);open(item.id)}}/>}
      </> : <>
        <div className="heading"><div><h1>{view==='All sessions'?'Your sessions':view}</h1><p className="lead">Recordings, transcripts and notes in one place.</p></div><button className="primary" disabled={!ready} onClick={newSession}><Plus size={18}/> New session</button></div>
        {view==='All sessions' && <div className="stats"><div><FileText size={19}/><strong>{saved.length}</strong><span>Sessions</span></div><div><AudioLines size={19}/><strong>{clock(saved.reduce((sum,item)=>sum+item.duration,0))}</strong><span>Recorded time</span></div><div><Star size={19}/><strong>{saved.reduce((sum,item)=>sum+Object.keys(item.outputs).length,0)}</strong><span>Notes saved</span></div></div>}
        <section className="card library"><div className="library-head"><h2>{view==='All sessions'?'Session history':view}</h2><label className="search"><Search size={17}/><input aria-label="Search sessions" placeholder="Search sessions" value={query} onChange={e=>search(e.target.value)}/></label></div>
        {visible.length ? visible.map(item=><div key={item.id} className="controls"><button className="row" onClick={()=>{search('');open(item.id)}}><FileText size={21}/><span><b>{item.title}</b><small>{new Date(item.created).toLocaleDateString()}</small></span><span>{item.duration ? clock(item.duration) : 'Text'}</span></button><button onClick={()=>open(item.id)}>Edit</button><button onClick={()=>rename(item)}>Rename</button><button onClick={()=>void permanentlyDelete(item)}>Delete</button></div>) :
        <div className="empty"><span><AudioLines size={27}/></span><h3>{query?'No matching sessions':view==='All sessions'?'No sessions yet':'Nothing here yet'}</h3><p>{view==='All sessions'&&!query?'Start with a recording, media file or pasted transcript.':''}</p>{view==='All sessions'&&!query&&<button className="primary" disabled={!ready} onClick={newSession}><Plus size={16}/> Create a session</button>}</div>}</section>
      </>}
      </div>
    </main>
  </div>
}
function AuthenticatedApp(){
  const [identity,setIdentity]=useState<string|null>(null)
  const [checking,setChecking]=useState(true)
  const channel=useRef<BroadcastChannel|null>(null)
  const changeIdentity=(email:string|null)=>{
    setIdentity(email)
    channel.current?.postMessage('authentication-changed')
  }
  useEffect(()=>{
    let live=true
    const bus=new BroadcastChannel('notepilot-account-session')
    channel.current=bus
    async function verify(){
      try {
        const response=await fetch('/api/v1/account',{
          credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(8000)
        })
        if(!live)return
        if(response.ok) {
          const profile=await response.json() as {email:string}
          if(typeof profile.email==='string')setIdentity(profile.email)
        } else if(response.status===401 || response.status===403) setIdentity(null)
      } catch { /* Keep existing work during temporary network loss; backend rejects expired sessions. */ }
    }
    bus.onmessage=()=>{void verify()}
    const onFocus=()=>{void verify()}
    window.addEventListener('focus',onFocus)
    const timer=window.setInterval(()=>void verify(),20000)
    void verify().finally(()=>{if(live)setChecking(false)})
    return ()=>{
      live=false;window.clearInterval(timer)
      window.removeEventListener('focus',onFocus);bus.close()
      if(channel.current===bus)channel.current=null
    }
  },[])
  if(checking)return <main>Checking account…</main>
  if(!identity)return <main className="content"><h1>NotePilot</h1><p>Sign in to access your personal recordings.</p><Account onIdentity={value=>changeIdentity(value||null)} onImport={()=>{}}/></main>
  return <App key={identity} identity={identity} onSignOut={()=>changeIdentity(null)}/>
}
createRoot(document.getElementById('root')!).render(<StrictMode><AuthenticatedApp/></StrictMode>)

