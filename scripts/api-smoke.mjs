import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const origin = new URL(process.env.NOTEPILOT_ORIGIN ?? 'http://localhost:8080').origin
async function request(route, {method='GET', body, cookie, requestOrigin=origin}={}) {
  const headers = {Origin:requestOrigin}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (cookie) headers.Cookie = cookie
  return fetch(origin + '/api/v1' + route, {
    method, headers, body:JSON.stringify(body), signal:AbortSignal.timeout(5000)
  })
}

async function waitForHealth() {
  for (let attempt=0; attempt<30; attempt++) {
    const response = await request('/health').catch(()=>null)
    if (response?.ok) {
      assert.equal((await response.json()).status,'UP')
      return
    }
    await delay(2000)
  }
  throw new Error('API health did not become ready.')
}

function sessionCookie(response) {
  const header = response.headers.get('set-cookie')
  assert.ok(header, 'Expected a session cookie')
  assert.match(header,/HttpOnly/i)
  return header.split(';',1)[0]
}

await waitForHealth()
const home = await fetch(origin,{signal:AbortSignal.timeout(5000)})
assert.equal(home.status,200)
assert.match(await home.text(),/NotePilot/)

const accounts = []
try {
  async function register() {
    const body = {email:randomUUID()+'@example.test',password:'Test-'+randomUUID()}
    const response = await request('/register',{method:'POST',body})
    assert.equal(response.status,201)
    const account = {body,cookie:sessionCookie(response)}
    accounts.push(account)
    const profile = await request('/account',{cookie:account.cookie})
    assert.equal(profile.status,200)
    assert.equal((await profile.json()).email,body.email)
    return account
  }

  const owner = await register()
  const stranger = await register()
  const id = randomUUID()
  const recording = {id,title:'CI smoke test',segments:[{text:'Test recording metadata'}],outputs:{}}
  const route = '/recordings/'+id

  assert.equal((await request(route,{method:'PUT',body:recording,cookie:owner.cookie})).status,204)
  assert.deepEqual(await (await request('/recordings',{cookie:owner.cookie})).json(),[recording])
  assert.deepEqual(await (await request('/recordings',{cookie:stranger.cookie})).json(),[])
  assert.equal((await request(route,{method:'DELETE',cookie:stranger.cookie})).status,204)
  assert.deepEqual(await (await request('/recordings',{cookie:owner.cookie})).json(),[recording])
  assert.equal((await request(route,{method:'PUT',body:recording,cookie:owner.cookie,requestOrigin:'https://example.test'})).status,403)

  // Real backend security checks. These requests are rejected before contacting Groq.
  const aiHeaders={Origin:origin,'X-AI-Consent':'true','Content-Type':'application/json'}
  const invalidNotes=JSON.stringify({text:'',mode:'Detailed notes'})
  const unauthorizedAi=await fetch(origin+'/api/v1/ai/notes',{
    method:'POST',headers:aiHeaders,body:invalidNotes
  })
  assert.equal(unauthorizedAi.status,401,'Cloud AI must require a logged-in account')
  const noConsent=await fetch(origin+'/api/v1/ai/notes',{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:owner.cookie},
    body:invalidNotes
  })
  assert.equal(noConsent.status,403,'Cloud AI must require explicit transfer consent')
  const invalidAi=await fetch(origin+'/api/v1/ai/notes',{
    method:'POST',headers:{...aiHeaders,Cookie:owner.cookie},body:invalidNotes
  })
  assert.equal(invalidAi.status,400,'Cloud AI must reject empty transcript without inference')
  const invalidUpload=new FormData()
  invalidUpload.append('file',new Blob(['not pcm audio']), 'bad.wav')
  const rejectedUpload=await fetch(origin+'/api/v1/ai/transcribe',{
    method:'POST',headers:{Origin:origin,'X-AI-Consent':'true',Cookie:owner.cookie},body:invalidUpload
  })
  assert.equal(rejectedUpload.status,400,'Cloud AI must reject malformed WAV before inference')
  const invalidM4a=new FormData()
  invalidM4a.append('file',new Blob([new Uint8Array(128)]),'bad.m4a')
  const rejectedM4a=await fetch(origin+'/api/v1/ai/transcribe-m4a',{
    method:'POST',headers:{Origin:origin,'X-AI-Consent':'true',Cookie:owner.cookie},body:invalidM4a
  })
  assert.equal(rejectedM4a.status,400,'Cloud AI must reject malformed M4A before inference')
  console.log('PASS: live Spring Boot AI route authentication, explicit consent and invalid audio rejection.')

  assert.equal((await request(route,{method:'DELETE',cookie:owner.cookie})).status,204)
  assert.deepEqual(await (await request('/recordings',{cookie:owner.cookie})).json(),[])
  const login = await request('/login',{method:'POST',body:owner.body})
  assert.equal(login.status,204)
  const freshCookie = sessionCookie(login)
  assert.equal((await request('/logout',{method:'POST',cookie:owner.cookie})).status,204)
  const expiredCookie = owner.cookie
  owner.cookie = freshCookie
  assert.equal((await request('/account',{cookie:expiredCookie})).status,401)
  if (process.env.NOTEPILOT_COMPOSE_EXPIRY === '1') {
    assert.equal(origin,'http://localhost:8080','Expiry manipulation is limited to disposable Compose')
    const expiring = await request('/login',{method:'POST',body:stranger.body})
    assert.equal(expiring.status,204)
    const cookie = sessionCookie(expiring)
    const token = cookie.slice(cookie.indexOf('=')+1)
    const digest = createHash('sha256').update(token).digest('hex')
    const sql = "update account_session set expires_at = now() - interval '1 second' where token_hash = '" + digest + "'"
    const affected = execFileSync('docker',['compose','exec','-T','db','psql','-U','notepilot','-d','notepilot','-v','ON_ERROR_STOP=1','-c',sql],{encoding:'utf8'})
    const quotaTable=execFileSync('docker',['compose','exec','-T','db','psql','-U','notepilot','-d','notepilot','-tAc',"select count(*) from information_schema.tables where table_name='ai_usage'"],{encoding:'utf8'})
    assert.equal(quotaTable.trim(),'1','Persistent Groq quota table must exist')
    console.log('PASS: PostgreSQL migration created durable Groq quota table.')
    assert.match(affected,/UPDATE 1/)
    assert.equal((await request('/account',{cookie})).status,401)
    console.log('PASS: expired session rejected by the backend.')
  }
  console.log('PASS: home, health, registration, login, recording persistence, independent accounts, origin check and logout.')
} finally {
  for (const account of accounts) {
    const response = await request('/account',{method:'DELETE',cookie:account.cookie})
    assert.equal(response.status,204,'Delete the disposable smoke test account')
  }
}
