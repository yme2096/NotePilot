const offscreen = 'offscreen.html'

async function transfer(url, target) {
  const origin = new URL(target).origin
  const pattern = origin.replace(/:\d+$/, '') + '/*'
  if (!await chrome.permissions.contains({origins:[pattern]})) throw new Error('Allow access to your NotePilot site first.')
  const tabs = await chrome.tabs.query({url:pattern})
  const matchingTabs = tabs.filter(tab => Number.isInteger(tab.id) && tab.url && new URL(tab.url).origin === origin)
  if (!matchingTabs.length) throw new Error('Open your NotePilot workspace first.')
  let endpoint
  for (const tab of matchingTabs.sort((a,b) => Number(b.active) - Number(a.active))) {
    const target = {tabId:tab.id}
    const results = await chrome.scripting.executeScript({target,args:[origin],func:expected =>
      location.origin === expected && Boolean(document.querySelector('meta[name="notepilot-bridge"]'))
    }).catch(() => [])
    if (results[0]?.result) {
      endpoint = target
      break
    }
  }
  if (!endpoint) throw new Error('The selected tab does not have the NotePilot import bridge.')
  const blob = await (await fetch(url)).blob()
  const id = crypto.randomUUID()
  try {
    for (let offset = 0; offset < blob.size; offset += 256 * 1024) {
      const bytes = Array.from(new Uint8Array(await blob.slice(offset, offset + 256 * 1024).arrayBuffer()))
      await chrome.scripting.executeScript({target:endpoint,args:[id,bytes,origin],func:(key,part,expected) => {
        if (location.origin !== expected) throw new Error('The destination changed.')
        globalThis.notePilotTransfers ??= new Map()
        if (!globalThis.notePilotTransfers.has(key)) globalThis.notePilotTransfers.set(key,[])
        globalThis.notePilotTransfers.get(key).push(Uint8Array.from(part))
      }})
    }
    const [{result:accepted}] = await chrome.scripting.executeScript({target:endpoint,args:[id,blob.type,origin],func:async(key,type,expected)=>{
      if (location.origin !== expected) return false
      const parts = globalThis.notePilotTransfers?.get(key)
      if (!parts?.length) return false
      return new Promise(resolve => {
        const timer = setTimeout(()=>finish(false),5000)
        function receive(event) {
          if (event.source === window && event.origin === location.origin &&
              event.data?.source === 'notepilot-web' && event.data.id === key) finish(event.data.accepted === true)
        }
        function finish(value) { clearTimeout(timer); window.removeEventListener('message',receive); resolve(value) }
        window.addEventListener('message', receive)
        window.postMessage({source:'notepilot-extension',id:key,blob:new Blob(parts,{type})},location.origin)
      })
    }})
    if (!accepted) throw new Error('NotePilot is busy or the workspace did not respond.')
  } finally {
    await chrome.scripting.executeScript({target:endpoint,args:[id],func:key=>globalThis.notePilotTransfers?.delete(key)}).catch(()=>{})
  }
}

chrome.runtime.onMessage.addListener((message, sender, send) => {
  if (message.target !== 'background') return
  async function handle() {
    if (message.action === 'recorder-state' && sender.url === chrome.runtime.getURL(offscreen)) {
      await chrome.storage.session.set(message.state)
      return {ok:true}
    }
    if (message.action === 'start') {
      const contexts = await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT'],documentUrls:[chrome.runtime.getURL(offscreen)]})
      if (!contexts.length) await chrome.offscreen.createDocument({url:offscreen,reasons:['USER_MEDIA','BLOBS'],justification:'Record tab audio after the user presses Start'})
      const streamId = await chrome.tabCapture.getMediaStreamId()
      return chrome.runtime.sendMessage({target:'recorder',action:'start',streamId,mic:message.mic})
    }
    if (message.action === 'download') {
      await chrome.downloads.download({url:message.url,filename:'NotePilot-tab-' + Date.now() + '.webm',saveAs:true})
      return {ok:true}
    }
    if (message.action === 'transfer') {
      await transfer(message.url,message.app)
      return {ok:true}
    }
  }
  handle().then(send,error=>send({error:error.message}))
  return true
})