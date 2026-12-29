import { useEffect, useState } from 'react'
import type { Entry } from './notes'

async function request<T>(path:string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch('/api/v1' + path, {method, ...(body === undefined ? {} : {
    headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
  })})
  if (!response.ok) {
    const error = await response.json().catch(()=>null)
    throw new Error(error?.message || 'Account service returned HTTP ' + response.status + '.')
  }
  return (response.status === 204 || response.status === 201 ? undefined : await response.json()) as T
}
export function Account({entry,onImport,onIdentity,onImportLegacy}:{entry?:Entry;onImport:(item:Entry)=>void;onIdentity?:(email:string)=>void;onImportLegacy?:()=>Promise<void>}) {
  const [email,setEmail] = useState('')
  const [password,setPassword] = useState('')
  const [identity,setIdentity] = useState('')
  const [register,setRegister] = useState(false)
  const [message,notify] = useState('')
  const [saved,list] = useState<Entry[]>([])
  const [busy,wait] = useState(false)
  const [googleEnabled,setGoogleEnabled] = useState(false)
  useEffect(()=>{void request<{google:boolean}>('/auth/providers').then(p=>setGoogleEnabled(p.google)).catch(()=>{})},[])
  useEffect(()=>{void request<{email:string}>('/account').then(account=>setIdentity(account.email)).catch(()=>{})},[])
  async function run(job:()=>Promise<void>) {
    wait(true); notify('')
    try { await job() }
    catch (error) { notify(error instanceof Error ? error.message : String(error)) }
    finally { wait(false) }
  }
  return <section className="card setup"><h2>Cloud account</h2>
    <p className="lead">Cloud copies contain transcripts and notes. Media stays on this device unless you explicitly choose online AI.</p>
    {identity ? <><p>{identity}</p><div className="controls">
      {entry && <button disabled={busy} onClick={()=>run(async()=>{
        if(!confirm('Save this transcript and its notes to your cloud account? An existing copy of this session will be replaced.'))return
        await request('/recordings/'+entry.id,'PUT',entry);notify('Cloud copy saved.')
      })}>Save to cloud</button>}
      <button disabled={busy} onClick={()=>run(async()=>{list(await request<Entry[]>('/recordings'));notify('Cloud sessions loaded.')})}>Load cloud sessions</button>
      {onImportLegacy && <button disabled={busy} onClick={()=>run(onImportLegacy)}>Import legacy local recordings (copy only)</button>}
      {googleEnabled && <button disabled={busy} onClick={()=>run(async()=>{await request('/auth/google/link','POST');location.assign('/oauth2/authorization/google')})}>Connect Google to this account</button>}
      <button disabled={busy} onClick={()=>run(async()=>{await request('/logout','POST');setIdentity('');list([]);onIdentity?.('')})}>Sign out</button>
      <button disabled={busy} onClick={()=>run(async()=>{if(confirm('Permanently delete your cloud account and all cloud copies?')){await request('/account','DELETE');setIdentity('');list([]);onIdentity?.('')}})}>Delete cloud account</button></div>
      {saved.map(item=><div className="controls" key={item.id}><strong>{item.title}</strong><button disabled={busy} onClick={()=>onImport(item)}>Open local copy</button>
      <button disabled={busy} onClick={()=>run(async()=>{if(confirm('Delete this cloud copy?')){await request('/recordings/'+item.id,'DELETE');list(current=>current.filter(other=>other.id!==item.id))}})}>Delete cloud copy</button></div>)}</> :
      <form className="controls" onSubmit={event=>{event.preventDefault();void run(async()=>{
        await request(register?'/register':'/login','POST',{email,password})
        setPassword('');const account=await request<{email:string}>('/account');setIdentity(account.email);onIdentity?.(account.email)
      })}}><label>Email<input required type="email" value={email} autoComplete="email" onChange={e=>setEmail(e.target.value)}/></label>
      <label>Password<input required type="password" minLength={10} value={password} autoComplete={register?'new-password':'current-password'} onChange={e=>setPassword(e.target.value)}/></label>
      <button className="primary" disabled={busy}>{register?'Create account':'Sign in'}</button>
      <button disabled={busy} type="button" onClick={()=>setRegister(!register)}>{register?'Use existing account':'Register'}</button>
      {googleEnabled && <button type="button" disabled={busy} onClick={()=>location.assign('/oauth2/authorization/google')}>Sign in with Google</button>}</form>}
    {new URLSearchParams(location.search).has('authError') && <p role="alert">Google sign-in could not finish. If this email already has a password account, sign in with your password and select Connect Google.</p>}
    {message && <p role="status">{message}</p>}
  </section>
}