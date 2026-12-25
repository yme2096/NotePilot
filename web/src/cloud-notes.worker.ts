// The frontend never receives, stores, or transmits a Groq API key.
import { extractDraft, noteInstructions, validateDraftEvidence } from './notes-quality'
import { textSections } from './groq'

type Input={text:string;mode:string;focus?:string;length?:string}
function status(message:string) { self.postMessage({status:message}) }
async function infer(text:string,mode:string):Promise<string> {
  const response=await fetch('/api/v1/ai/notes',{
    method:'POST',credentials:'same-origin',
    headers:{'Content-Type':'application/json','X-AI-Consent':'true'},
    body:JSON.stringify({text,mode}),signal:AbortSignal.timeout(100_000)
  })
  if(!response.ok){
    if(response.status===401) throw new Error('Sign in to NotePilot to generate AI notes.')
    if(response.status===403) throw new Error('Cloud notes consent or session rejected.')
    if(response.status===429) throw new Error('Groq Free quota or demo safety limit reached. Retry after the quota resets.')
    if(response.status===400) throw new Error('Notes request is invalid or exceeds the section limit.')
    throw new Error('Notes service error HTTP '+response.status+'. Your previous notes are safe.')
  }
  const payload=await response.json()
  if(payload?.choices?.[0]?.finish_reason!=='stop')
    throw new Error('AI notes were truncated or incomplete. Previous notes are unchanged.')
  const draft=extractDraft([{generated_text:payload?.choices?.[0]?.message?.content}])
  return validateDraftEvidence(draft,text,mode)
}

async function run(input:Input) {
  if(!input.text.trim()) throw new Error('No source transcript to summarize.')
  const sections=textSections(input.text,3500)
  if(sections.length>12) throw new Error('Cloud demo notes require 10 minutes or fewer.')
  const drafts:string[]=[]
  for(let index=0; index<sections.length; index++) {
    status('Groq AI · '+input.mode+' · section '+(index+1)+' of '+sections.length)
    const source='Notes format: '+noteInstructions(input.mode,input.focus,input.length)+'\n\n'+sections[index]
    // Server accepts 4,000 characters; 3,500-character transcript sections leave space for the format request.
    const draft=await infer(source,input.mode)
    drafts.push(draft)
  }
  const text='# '+input.mode+' · AI draft (verify with the recording)\n\n'+
    drafts.map((part,i)=>sections.length===1?part:'## Section '+(i+1)+'\n\n'+part).join('\n\n')
  self.postMessage({text,model:'openai/gpt-oss-120b'})
}

self.onmessage=({data}:MessageEvent<Input>)=>{
  void run(data).catch(error=>{
    self.postMessage({error:error instanceof Error?error.message:'Cloud notes generation failed.'})
  })
}
