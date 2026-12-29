import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const nativeCapture = process.env.NOTEPILOT_NATIVE_TAB_CAPTURE === '1'
const liveTransfer = process.env.NOTEPILOT_LIVE_TRANSFER === '1'
const productionOrigin = 'https://notepilot-yme2096.onrender.com'
const receiver = `<!doctype html><meta name="notepilot-bridge" content="1">
<script>
window.receivedAudio = null
window.acceptAudio = true
window.addEventListener('message', event => {
  if (event.source !== window || event.origin !== location.origin ||
      event.data?.source !== 'notepilot-extension' || !(event.data.blob instanceof Blob)) return
  if (window.acceptAudio) window.receivedAudio = event.data.blob
  window.postMessage({source:'notepilot-web', id:event.data.id, accepted:window.acceptAudio}, location.origin)
})
</script>`
const temp = await mkdtemp(join(tmpdir(), 'notepilot-audio-'))
const extension = join(temp, 'extension')
const servers = []
let browser, popup

async function listen() {
  const server = createServer((_request, response) => {
    response.setHeader('Content-Type', 'text/html')
    response.end(receiver)
  })
  servers.push(server)
  await new Promise((resolve, reject) => server.listen(0, 'localhost', resolve).once('error', reject))
  return 'http://localhost:' + server.address().port
}

try {
  // Modify only the temporary test copy. The real recorder, mixer, controls and transfer stay in use.
  await cp(new URL('../../extension/', import.meta.url), extension, { recursive:true })
  const manifestPath = join(extension, 'manifest.json')
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  if (nativeCapture) {
    manifest.commands = {_execute_action:{suggested_key:{default:'Alt+Shift+7'}}}
    const popupPath = join(extension,'popup.js')
    const popupSource = await readFile(popupPath,'utf8')
    await writeFile(popupPath,popupSource + `
      chrome.storage.session.get('fixtureNativeStart').then(async ({fixtureNativeStart}) => {
        if (!fixtureNativeStart) return
        await chrome.storage.session.remove('fixtureNativeStart')
        element('consent').checked = true
        await refresh()
        element('start').click()
      })
    `)
  }
  manifest.host_permissions.push('http://localhost/*')
  await writeFile(manifestPath, JSON.stringify(manifest))
  const backgroundPath = join(extension, 'background.js')
  const background = await readFile(backgroundPath, 'utf8')
  const authorization = 'await chrome.tabCapture.getMediaStreamId()'
  assert.ok(background.includes(authorization))
  await writeFile(backgroundPath, (nativeCapture ? background : background.replace(authorization, "'ci-fixture-stream'")).replace('saveAs:true','saveAs:false'))

  const recorderPath = join(extension, 'offscreen.js')
  const recorder = await readFile(recorderPath, 'utf8')
  const sources = `
navigator.mediaDevices.getUserMedia = async ({audio}) => {
  const context = new AudioContext()
  const oscillator = context.createOscillator()
  oscillator.frequency.value = audio?.mandatory?.chromeMediaSource === 'tab' ? 440 : 880
  const gain = context.createGain()
  gain.gain.value = 0.2
  const destination = context.createMediaStreamDestination()
  oscillator.connect(gain).connect(destination)
  await context.resume()
  oscillator.start()
  return destination.stream
}
`
  if (!nativeCapture) await writeFile(recorderPath, sources + recorder)

  const decoyOrigin = await listen()
  const receiverOrigin = await listen()
  browser = await chromium.launchPersistentContext(join(temp, 'profile'), {
    channel:'chromium', headless:!nativeCapture, args:[
      '--disable-extensions-except=' + extension, '--load-extension=' + extension,
      '--autoplay-policy=no-user-gesture-required'
    ]
  })
  const worker = browser.serviceWorkers()[0] ?? await browser.waitForEvent('serviceworker', {timeout:15000})
  const sourceTab = await browser.newPage()
  const decoy = await browser.newPage()
  await decoy.goto(decoyOrigin)
  const destination = await browser.newPage()
  await destination.goto(receiverOrigin)
  popup = await browser.newPage()
  popup.setDefaultTimeout(15000)
  await popup.goto(new URL('popup.html', worker.url()).href)

  assert.equal(await popup.locator('#app').inputValue(), productionOrigin)
  await popup.evaluate(() => chrome.storage.local.set({app:'http://localhost:8080'}))
  await popup.reload()
  assert.equal(await popup.locator('#app').inputValue(), productionOrigin)

  const start = popup.getByRole('button', {name:'Start tab capture'})
  assert.equal(await start.isDisabled(), true)
  await popup.locator('#consent').check()
  if (nativeCapture) {
    await sourceTab.goto(decoyOrigin + '/authorized-audio-source')
    await sourceTab.evaluate(async () => {
      const context = new AudioContext()
      const tone = context.createOscillator()
      tone.frequency.value = 440
      tone.connect(context.destination)
      tone.start()
      await context.resume()
    })
  }
  async function record(includeMicrophone) {
    await popup.locator('#mic').setChecked(includeMicrophone)
    if (nativeCapture) {
      await worker.evaluate(() => chrome.storage.session.set({fixtureNativeStart:true}))
      await sourceTab.bringToFront()
      execFileSync('xdotool',['search','--onlyvisible','--class','chromium','windowfocus','--sync','key','alt+shift+7'])
    } else await start.click()
    await popup.getByRole('status').filter({hasText:/^recording/}).waitFor()
    await popup.getByRole('button', {name:'Pause', exact:true}).click()
    await popup.getByRole('status').filter({hasText:/^paused/}).waitFor()
    await popup.getByRole('button', {name:'Resume', exact:true}).click()
    await popup.getByRole('status').filter({hasText:/^recording.*[2-9]s since start/}).waitFor()
    await popup.getByRole('button', {name:'Stop', exact:true}).click()
    await popup.getByText('Recording ready', {exact:true}).waitFor()
  }

  const transfer = popup.getByRole('button', {name:'Send to NotePilot'})
  await record(!nativeCapture)
  if (liveTransfer) {
    const production = await browser.newPage()
    let response
    for (let attempt = 0; attempt < 4; attempt++) {
      response = await production.goto(productionOrigin, {timeout:45000})
      if (response?.ok() && await production.locator('meta[name="notepilot-bridge"]').count()) break
      await new Promise(resolve => setTimeout(resolve, 5000))
    }
    console.log('Production response:', response?.status(), production.url(), await production.title(),
      (await production.locator('body').innerText()).slice(0, 350))
    assert.ok(response?.ok(), 'Production homepage must return a successful status')
    assert.equal(new URL(production.url()).origin, productionOrigin)
    await production.locator('meta[name="notepilot-bridge"]').waitFor({state:'attached'})
    production.on('dialog',dialog=>dialog.message().includes('Permanently delete your cloud account') ? dialog.accept() : dialog.dismiss())
    // The production release requires an account before extension transfer.
    // Create only a disposable test account and clean it up after verification.
    let disposableAccount=false
    await production.getByLabel('Email').or(production.locator('button.new:enabled')).first().waitFor({state:'visible',timeout:60000})
    if(await production.getByLabel('Email').count()){
      const email='notepilot-extension-accept-'+Date.now()+'@example.test'
      await production.getByRole('button',{name:'Register',exact:true}).click()
      await production.getByLabel('Email').fill(email)
      await production.getByLabel('Password').fill('Extension-test-'+Date.now()+'-strong')
      await production.getByRole('button',{name:'Create account'}).click()
      disposableAccount=true
    }
    await production.locator('button.new:enabled').waitFor({state:'attached'})
    await production.evaluate(() => {
      window.addEventListener('message', event => {
        if (event.source === window && event.origin === location.origin &&
            event.data?.source === 'notepilot-web' && event.data.accepted === true) {
          window.notePilotAcceptedImport = event.data.id
        }
      })
    })
    await transfer.click()
    await popup.getByText('Sent to NotePilot.', {exact:false}).waitFor()
    await production.waitForFunction(() => Boolean(window.notePilotAcceptedImport))
    await production.locator('audio[src^="blob:"]').waitFor({state:'attached'})
    assert.ok(await popup.getByRole('button', {name:'Download WebM'}).isVisible())
    console.log('PASS: the deployed authenticated NotePilot workspace acknowledged the captured recording at the default HTTPS destination.')
    if(disposableAccount){
      await production.getByRole('button',{name:'Account',exact:true}).click()
      await production.getByRole('button',{name:'Delete cloud account'}).click()
      await production.getByLabel('Email').waitFor()
    }
  } else {
  const unopenedOrigin = await listen()
  await popup.locator('#app').fill(unopenedOrigin)
  await transfer.click()
  await popup.getByText('Open your NotePilot workspace first.').waitFor()
  assert.ok(await transfer.isVisible(), 'missing destination must preserve the recording')
  await popup.locator('#app').fill(receiverOrigin)
  await destination.evaluate(() => { window.acceptAudio = false })
  await transfer.click()
  await popup.getByText('NotePilot is busy or the workspace did not respond.').waitFor()
  assert.ok(await transfer.isVisible(), 'busy destination must preserve the recording')
  await destination.evaluate(() => { window.acceptAudio = true })
  await transfer.click()
  await popup.getByText('Sent to NotePilot.', {exact:false}).waitFor()
  await destination.waitForFunction(() => window.receivedAudio?.size > 0)
  assert.equal(await decoy.evaluate(() => window.receivedAudio), null)
  async function measure() {
  const audio = await destination.evaluate(async () => {
    const context = new AudioContext()
    try {
      const decoded = await context.decodeAudioData(await window.receivedAudio.arrayBuffer())
      const samples = decoded.getChannelData(0)
      const start = Math.floor(decoded.sampleRate * 0.2)
      const length = Math.min(decoded.sampleRate, samples.length - start)
      const tone = frequency => {
        let real = 0, imaginary = 0
        for (let i = 0; i < length; i++) {
          const radians = i * 2 * Math.PI * frequency / decoded.sampleRate
          real += samples[start+i] * Math.cos(radians)
          imaginary += samples[start+i] * Math.sin(radians)
        }
        return 2 * Math.hypot(real, imaginary) / length
      }
      return {duration:decoded.duration, tab:tone(440), microphone:tone(880)}
    } finally {
      await context.close()
    }
  })
  return audio
  }
  const audio = await measure()
  assert.ok(audio.duration >= 1, JSON.stringify(audio))
  assert.ok(audio.tab > 0.025 && (nativeCapture ? audio.microphone < 0.01 : audio.microphone > 0.025), JSON.stringify(audio))
  if (nativeCapture) {
    console.log('PASS: Chrome authorized a tab through its extension shortcut and transferred captured tab audio.', audio)
  } else {
  console.log('PASS: consent, MediaRecorder, two-source mixing, and direct transfer to the exact localhost origin.', audio)
  popup.once('dialog', dialog => dialog.accept())
  await popup.getByRole('button', {name:'Discard', exact:true}).click()
  await start.waitFor()
  await record(false)
  await destination.evaluate(() => { window.receivedAudio = null })
  await transfer.click()
  await popup.getByText('Sent to NotePilot.', {exact:false}).waitFor()
  const tabOnly = await measure()
  assert.ok(tabOnly.tab > 0.025 && tabOnly.microphone < 0.01, JSON.stringify(tabOnly))
  await popup.getByRole('button', {name:'Download WebM'}).click()
  await start.waitFor()
  const download = await worker.evaluate(async () => {
    for (let attempt = 0; attempt < 30; attempt++) {
      const [item] = await chrome.downloads.search({limit:1,orderBy:['-startTime']})
      if (item?.state === 'complete') return {filename:item.filename,bytes:item.fileSize}
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    return null
  })
  assert.ok(download?.filename, 'The browser must complete the WebM download')
  const downloadedWebm = await readFile(download.filename)
  assert.ok(downloadedWebm.length > 4)
  assert.equal(downloadedWebm.subarray(0,4).toString('hex'),'1a45dfa3','Expected a WebM container header')
  console.log('PASS: pause/resume, missing and busy destination recovery, tab-only audio, and WebM download.')
  }
  }
} catch (error) {
  console.error('Popup state:', await popup?.locator('body').innerText().catch(() => 'unavailable'))
  throw error
} finally {
  await browser?.close()
  await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))))
  await rm(temp, {recursive:true,force:true})
}
