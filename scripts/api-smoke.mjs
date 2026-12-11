import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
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

  assert.equal((await request(route,{method:'DELETE',cookie:owner.cookie})).status,204)
  assert.deepEqual(await (await request('/recordings',{cookie:owner.cookie})).json(),[])
  const login = await request('/login',{method:'POST',body:owner.body})
  assert.equal(login.status,204)
  const freshCookie = sessionCookie(login)
  assert.equal((await request('/logout',{method:'POST',cookie:owner.cookie})).status,204)
  const expiredCookie = owner.cookie
  owner.cookie = freshCookie
  assert.equal((await request('/account',{cookie:expiredCookie})).status,401)
  console.log('PASS: home, health, registration, login, recording persistence, independent accounts, origin check and logout.')
} finally {
  for (const account of accounts) {
    const response = await request('/account',{method:'DELETE',cookie:account.cookie})
    assert.equal(response.status,204,'Delete the disposable smoke test account')
  }
}
