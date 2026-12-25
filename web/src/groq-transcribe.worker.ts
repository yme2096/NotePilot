import { groqTranscribe } from './groq'
self.onmessage=async ({data}:MessageEvent<{audio:Float32Array;language:string;key:string}>)=>{
  try{await groqTranscribe(data.audio,data.language,data.key,event=>self.postMessage(event))}
  catch(error){self.postMessage({type:'error',message:error instanceof Error?error.message:'Groq transcription failed.'})}
}
