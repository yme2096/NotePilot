import {extractDraft,validateDraftEvidence} from './notes-quality.ts'
type Source = {stamp:string;text:string}
export function sourceGroups(text:string) {
 const groups:Source[][]=[]
 let group:Source[]=[]
 for(const line of text.split('\n')){
  const match=line.match(/^(\[\d{2}:\d{2}:\d{2}\])\s*(.*)$/)
  if(!match || !match[2].trim())continue
  if(group.length>=10 || group.reduce((n,s)=>n+s.text.length,0)+match[2].length>2200){
   if(group.length)groups.push(group);group=[]
  }
  if(match[2].length>2200)throw new Error('Transcript segment is too long for local notes; divide it before retrying.')
  group.push({stamp:match[1],text:match[2]})
 }
 if(group.length)groups.push(group)
 return groups
}
export function groundLocalDraft(raw:unknown, sources:Source[],mode:string){
 let draft=extractDraft([{generated_text:raw}])
 // The model sometimes appends an extractive evidence appendix. Remove that
 // explicitly labeled appendix, not the model's paraphrased claims.
 draft=draft.split(/^\s*#{1,6}\s*(?:Source Citations|Source Evidence|Source Transcript)\s*$/im)[0].trim()
 let citations=0
 draft=draft.replace(/\[(\d+(?:\s*,\s*\d+)*)\]/g,(_,list:string)=>{
  const ids=list.split(',').map(Number)
  if(ids.some(id=>!Number.isInteger(id)||id<1||id>sources.length))throw new Error('Model supplied an invalid source reference.')
  citations+=ids.length
  return [...new Set(ids.map(id=>sources[id-1].stamp))].join(' ')
 })
 if(!citations)throw new Error('Model did not cite any source passage.')
 return validateDraftEvidence(draft,sources.map(s=>s.stamp+' '+s.text).join('\n'),mode)
}
