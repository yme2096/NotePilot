import { groqNotes } from './groq'
self.onmessage=async ({data}:MessageEvent<{text:string;mode:string;focus?:string;length?:string;key:string}>)=>{
  try{await groqNotes(data,event=>self.postMessage(event))}
  catch(error){self.postMessage({error:error instanceof Error?error.message:'Groq notes failed.'})}
}
