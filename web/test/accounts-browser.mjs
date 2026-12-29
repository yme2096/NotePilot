// Real Spring Boot + PostgreSQL + Chromium acceptance; no mocked authentication.
// Exercises two isolated browser accounts and account-scoped cloud records.
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'

const origin=process.env.NOTEPILOT_ORIGIN??'http://localhost:8080'
const browser=await chromium.launch({args:['--no-sandbox']})
const context=await browser.newContext()
const page=await context.newPage()
page.setDefaultTimeout(30000)
const a={email:'np-isolation-a-'+randomUUID()+'@example.test',password:'Strong-A-'+randomUUID()}
const b={email:'np-isolation-b-'+randomUUID()+'@example.test',password:'Strong-B-'+randomUUID()}
let promptValue='Renamed A recording', importAllowed=false, deleteAllowed=true
page.on('dialog',async dialog=>{
  if(dialog.type()==='prompt')await dialog.accept(promptValue)
  else if(dialog.message().includes('legacy recordings') && !importAllowed)await dialog.dismiss()
  else if(dialog.message().includes('Permanently delete') && !deleteAllowed)await dialog.dismiss()
  else await dialog.accept()
})
const btn=name=>page.getByRole('button',{name,exact:true})
async function register(account){
  await btn('Register').click()
  await page.getByLabel('Email').fill(account.email)
  await page.getByLabel('Password').fill(account.password)
  await btn('Create account').click()
  await btn('New session').first().waitFor()
}
async function signin(account){
  await page.getByLabel('Email').fill(account.email)
  await page.getByLabel('Password').fill(account.password)
  await btn('Sign in').click()
  await btn('New session').first().waitFor()
}
async function signout(){
  await btn('Account').click()
  await btn('Sign out').click()
  await page.getByLabel('Email').waitFor()
  assert.equal(await btn('New session').count(),0,'signed-out workspace must not render')
}
async function pasteSession(title,text,notes){
  await btn('New session').first().click()
  await btn('Paste transcript').click()
  await page.getByRole('textbox',{name:'Transcript',exact:true}).fill(text)
  await btn('Create session').click()
  await page.getByLabel('Session name').fill(title)
  await btn('Notes').click()
  await page.getByRole('textbox',{name:'Detailed notes'}).fill(notes)
  await page.getByRole('textbox',{name:'Detailed notes'}).blur()
  await btn('Save to cloud').click()
  await page.getByText('Cloud copy saved.').waitFor()
}
async function api(path,method='GET'){
  return page.evaluate(async ({path,method})=>{
    const response=await fetch('/api/v1'+path,{method})
    return {status:response.status,data:await response.json().catch(()=>null)}
  },{path,method})
}
async function library(){
  await btn('All sessions').click()
}

try{
  await page.goto(origin)
  await page.getByLabel('Email').waitFor()
  assert.equal(await btn('New session').count(),0,'guest must not record or access sessions')
  assert.equal((await api('/recordings')).status,401)
  console.log('PASS: unauthenticated recording and cloud access denied.')

  // Seed one OLD global namespace entry. A user must opt in to copy; never auto-assign.
  const legacyId=randomUUID()
  await page.evaluate(async id=>{
    const record={id,title:'Legacy-unassigned',created:new Date().toISOString(),duration:0,
      segments:[{start:0,end:0,text:'Legacy unassigned source'}],
      outputs:{'Detailed notes':'Legacy notes'},favorite:false,deleted:false}
    await new Promise((resolve,reject)=>{
      const request=indexedDB.open('keyval-store',1)
      request.onupgradeneeded=()=>request.result.createObjectStore('keyval')
      request.onerror=()=>reject(request.error)
      request.onsuccess=()=>{
        const db=request.result,tx=db.transaction('keyval','readwrite')
        tx.objectStore('keyval').put([record],'sessions')
        tx.oncomplete=()=>{db.close();resolve()}
        tx.onerror=()=>reject(tx.error)
      }
    })
  },legacyId)
  await register(a)
  assert.equal(await page.getByRole('button',{name:/Legacy-unassigned/}).count(),0)
  await btn('Account').click()
  await btn('Import legacy local recordings (copy only)').click()
  assert.equal(await page.getByRole('button',{name:/Legacy-unassigned/}).count(),0,'declined legacy import must not auto-assign')
  importAllowed=true
  await btn('Import legacy local recordings (copy only)').click()
  await page.getByText(/Imported 1 legacy recordings/).waitFor()
  await library()
  await page.getByRole('button',{name:/Legacy-unassigned/}).waitFor()
  const globalStillExists=await page.evaluate(async()=>{
    return await new Promise((resolve,reject)=>{
      const request=indexedDB.open('keyval-store',1)
      request.onsuccess=()=>{
        const db=request.result,tx=db.transaction('keyval','readonly'),
          get=tx.objectStore('keyval').get('sessions')
        get.onsuccess=()=>{db.close();resolve(get.result?.[0]?.title)}
        get.onerror=()=>reject(get.error)
      }
      request.onerror=()=>reject(request.error)
    })
  })
  assert.equal(globalStillExists,'Legacy-unassigned','legacy source must stay untouched')
  console.log('PASS: opt-in copy-only migration; declined import did not assign; original preserved.')

  const title='Private recording A',secret='Only account A can read this transcript.',notes='Private notes A.'
  await pasteSession(title,secret,notes)
  await library()
  promptValue='Renamed A recording'
  await page.locator('.library .controls').filter({has:page.getByRole('button',{name:/Private recording A/})}).getByRole('button',{name:'Rename'}).click()
  await page.getByRole('button',{name:/Renamed A recording/}).waitFor()
  await page.getByRole('button',{name:/Renamed A recording/}).click()
  await btn('Notes').click()
  await btn('Edit notes').click()
  await page.getByRole('textbox',{name:'Detailed notes'}).fill('Edited private notes A.')
  await page.getByRole('textbox',{name:'Detailed notes'}).blur()
  await btn('Transcript').click()
  await page.getByLabel('Transcript segment 1').fill('Edited private transcript A.')
  await page.getByLabel('Transcript segment 1').blur()
  await btn('Save to cloud').click()
  await page.getByText('Cloud copy saved.').waitFor()
  const aCloud=await api('/recordings')
  assert.equal(aCloud.status,200)
  const saved=aCloud.data.find(item=>item.title==='Renamed A recording')
  assert.ok(saved,'renamed recording missing from account A cloud')
  assert.equal(saved.segments[0].text,'Edited private transcript A.')
  assert.equal(saved.outputs['Detailed notes'],'Edited private notes A.')
  const recordingId=saved.id
  await page.reload()
  await page.getByRole('button',{name:/Renamed A recording/}).click()
  assert.equal(await page.getByLabel('Transcript segment 1').inputValue(),'Edited private transcript A.')
  await btn('Notes').click()
  await btn('Edit notes').click()
  assert.equal(await page.getByRole('textbox',{name:'Detailed notes'}).inputValue(),'Edited private notes A.')
  console.log('PASS: edit/rename/transcript/notes persist after browser refresh and cloud save.')
  await signout()

  await register(b)
  await library()
  assert.equal(await page.getByRole('button',{name:/Renamed A recording/}).count(),0)
  assert.equal(await page.getByRole('button',{name:/Legacy-unassigned/}).count(),0)
  assert.deepEqual((await api('/recordings')).data,[])
  assert.equal((await api('/recordings/'+recordingId,'DELETE')).status,204)
  assert.deepEqual((await api('/recordings')).data,[])
  await pasteSession('Private recording B','B private transcript','Private B notes')
  await signout()
  await signin(a)
  assert.equal((await api('/recordings')).data.some(item=>item.id===recordingId),true,
    'Account B must not delete account A records')
  await library()
  assert.equal(await page.getByRole('button',{name:/Private recording B/}).count(),0)
  await page.getByRole('button',{name:/Renamed A recording/}).waitFor()
  deleteAllowed=false
  await page.locator('.library .controls').filter({has:page.getByRole('button',{name:/Renamed A recording/})}).getByRole('button',{name:'Delete'}).click()
  assert.equal((await api('/recordings')).data.some(item=>item.id===recordingId),true,
    'cancelled deletion must retain cloud record')
  deleteAllowed=true
  await page.locator('.library .controls').filter({has:page.getByRole('button',{name:/Renamed A recording/})}).getByRole('button',{name:'Delete'}).click()
  await page.getByText('Recording deleted.').waitFor()
  assert.equal((await api('/recordings')).data.some(item=>item.id===recordingId),false)
  await page.reload()
  assert.equal(await page.getByRole('button',{name:/Renamed A recording/}).count(),0)
  console.log('PASS: 2 real accounts; private local/cloud isolation, cross-account delete denial, confirmed deletion and persistence.')
  await signout()
  await signin(b)
  await library()
  await page.getByRole('button',{name:/Private recording B/}).waitFor()
  console.log('PASS: second account retains its recording after first account deletes its own.')
} finally {
  // The disposable test database is destroyed by CI; no production records touched.
  await browser.close()
}
