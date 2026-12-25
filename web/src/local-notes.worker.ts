import {groundLocalDraft,sourceGroups} from './local-notes'
type Input={text:string;mode:string;focus?:string;length?:string;key:string}
self.onmessage=async({data}:MessageEvent<Input>)=>{
 try{
  const chunks=sourceGroups(data.text)
  if(!chunks.length)throw new Error('No usable transcript passages.')
  const notes:string[]=[]
  for(const [i,sources] of chunks.entries()){
   self.postMessage({status:'Local 7B AI analyzing section '+(i+1)+' of '+chunks.length+'…'})
   const response=await fetch('http://127.0.0.1:8765/notes',{
    method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.key},
    body:JSON.stringify({mode:data.mode,focus:data.focus,length:data.length,context:i?chunks[i-1].slice(-3).map(s=>s.text).join(' ').slice(-1000):'',evidence:sources.map((s,i)=>'['+(i+1)+'] '+s.text).join('\n')}),
    signal:AbortSignal.timeout(600000)
   })
   if(!response.ok)throw new Error('Local notes companion rejected the request (HTTP '+response.status+'). Check the companion and session token.')
   const result=await response.json()
   notes.push(groundLocalDraft(result.draft,sources,data.mode))
  }
  self.postMessage({text:'# '+data.mode+' · Local 7B AI draft (requires human verification)\n\n'+notes.join('\n\n'),model:'Qwen2.5-7B-Instruct Q4_K_M'})
 }catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)})}
}
