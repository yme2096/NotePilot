const element = id => document.getElementById(id)
let locked = false
async function refresh() {
  const {state,error,started,pending} = await chrome.storage.session.get(['state','error','started','pending'])
  const active = state === 'recording' || state === 'paused'
  element('status').textContent = active ? state + ' · ' + Math.floor((Date.now()-started)/1000) + 's since start' : pending ? 'Recording ready' : 'Ready'
  element('start').hidden = active || pending
  element('start').disabled = locked || !element('consent').checked
  element('pause').hidden = state !== 'recording'
  element('resume').hidden = state !== 'paused'
  element('stop').hidden = !active
  element('delivery').hidden = active || !pending
  if (error) element('error').textContent = error
}
element('consent').onchange = refresh
element('grant').onclick = () => chrome.tabs.create({url:chrome.runtime.getURL('microphone.html')})
const productionOrigin = 'https://notepilot-yme2096.onrender.com'
for (const action of ['start','pause','resume','stop','download','transfer','discard']) element(action).onclick = async () => {
  if (locked || (action === 'discard' && !confirm('Discard the pending recording?'))) return
  locked = true
  element('error').textContent = ''
  try {
    let app
    if (action === 'transfer') {
      const url = new URL(element('app').value)
      app = url.origin
      if (app !== productionOrigin) {
        if (url.protocol !== 'http:' || !['localhost','127.0.0.1'].includes(url.hostname)) {
          throw new Error('Use production NotePilot or a local development origin.')
        }
        if (!await chrome.permissions.request({origins:[`http://${url.hostname}/*`]})) {
          throw new Error('Transfer permission was declined.')
        }
      }
    }
    const response = await chrome.runtime.sendMessage({target:action==='start'?'background':'recorder',action,app,mic:element('mic').checked})
    if (response?.error) throw new Error(response.error)
    if (action === 'transfer' && !response?.ok) throw new Error('Transfer could not be confirmed. Retry or download the WebM.')
    if (action === 'transfer') element('error').textContent = 'Sent to NotePilot. Keep this copy until the import finishes.'
  } catch (error) { element('error').textContent = error.message }
  finally { locked = false; await refresh() }
}
refresh()
setInterval(refresh,1000)