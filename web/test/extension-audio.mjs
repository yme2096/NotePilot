import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const receiver = `<!doctype html><meta name="notepilot-bridge" content="1">
<script>
window.receivedAudio = null
window.addEventListener('message', event => {
  if (event.source !== window || event.origin !== location.origin ||
      event.data?.source !== 'notepilot-extension' || !(event.data.blob instanceof Blob)) return
  window.receivedAudio = event.data.blob
  window.postMessage({source:'notepilot-web', id:event.data.id, accepted:true}, location.origin)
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
  manifest.host_permissions = ['http://localhost/*']
  await writeFile(manifestPath, JSON.stringify(manifest))
  const backgroundPath = join(extension, 'background.js')
  const background = await readFile(backgroundPath, 'utf8')
  const authorization = 'await chrome.tabCapture.getMediaStreamId()'
  assert.ok(background.includes(authorization))
  await writeFile(backgroundPath, background.replace(authorization, "'ci-fixture-stream'"))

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
  await writeFile(recorderPath, sources + recorder)

  const decoyOrigin = await listen()
  const receiverOrigin = await listen()
  browser = await chromium.launchPersistentContext(join(temp, 'profile'), {
    channel:'chromium', args:[
      '--disable-extensions-except=' + extension, '--load-extension=' + extension,
      '--autoplay-policy=no-user-gesture-required'
    ]
  })
  const worker = browser.serviceWorkers()[0] ?? await browser.waitForEvent('serviceworker', {timeout:15000})
  const decoy = await browser.newPage()
  await decoy.goto(decoyOrigin)
  const destination = await browser.newPage()
  await destination.goto(receiverOrigin)
  popup = await browser.newPage()
  popup.setDefaultTimeout(15000)
  await popup.goto(new URL('popup.html', worker.url()).href)

  const start = popup.getByRole('button', {name:'Start tab capture'})
  assert.equal(await start.isDisabled(), true)
  await popup.locator('#consent').check()
  await popup.locator('#mic').check()
  await start.click()
  await popup.getByRole('status').filter({hasText:/^recording/}).waitFor()
  // Allow the real MediaRecorder to accumulate samples before requesting its final data.
  await popup.getByRole('status').filter({hasText:/^recording.*[2-9]s since start/}).waitFor()
  await popup.getByRole('button', {name:'Stop', exact:true}).click()
  await popup.getByText('Recording ready', {exact:true}).waitFor()
  await popup.locator('#app').fill(receiverOrigin)
  await popup.getByRole('button', {name:'Send to NotePilot'}).click()
  await popup.getByText('Sent to NotePilot.', {exact:false}).waitFor()
  await destination.waitForFunction(() => window.receivedAudio?.size > 0)
  assert.equal(await decoy.evaluate(() => window.receivedAudio), null)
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
  assert.ok(audio.duration >= 1, JSON.stringify(audio))
  assert.ok(audio.tab > 0.025 && audio.microphone > 0.025, JSON.stringify(audio))
  console.log('PASS: consent, MediaRecorder, two-source mixing, and direct transfer to the exact localhost origin.', audio)
} catch (error) {
  console.error('Popup state:', await popup?.locator('body').innerText().catch(() => 'unavailable'))
  throw error
} finally {
  await browser?.close()
  await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))))
  await rm(temp, {recursive:true,force:true})
}
