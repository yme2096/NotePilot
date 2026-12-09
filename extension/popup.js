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
chrome.storage.local.get('app').then(({app})=>{if(app) element('app').value=app})
for (const action of ['start','pause','resume','stop','download','transfer','discard']) element(action).onclick = async () => {
  if (locked || (action === 'discard' && !confirm('Discard the pending recording?'))) return
  locked = true
  element('error').textContent = ''
  try {
    let app
    if (action === 'transfer') {
      const url = new URL(element('app').value)
      if (!((url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname)) ||
          (url.protocol === 'https:' && url.hostname.endsWith('.onrender.com')))) throw new Error('Enter a localhost or Render NotePilot origin.')
      app = url.origin
      if (!await chrome.permissions.request({origins:[url.protocol + '//' + url.hostname + '/*']})) throw new Error('Transfer permission was declined.')
      await chrome.storage.local.set({app})
    }
    const response = await chrome.runtime.sendMessage({target:action==='start'?'background':'recorder',action,app,mic:element('mic').checked})
    if (response?.error) throw new Error(response.error)
    if (action === 'transfer') element('error').textContent = 'Sent to NotePilot. Keep this copy until the import finishes.'
  } catch (error) { element('error').textContent = error.message }
  finally { locked = false; await refresh() }
}
refresh()
setInterval(refresh,1000)