import test from 'node:test'
import assert from 'node:assert/strict'
import {extractDraft} from '../src/notes-quality.ts'
test('rejects blank and placeholder drafts',()=>{
 for (const value of ['', '   ', 'Not specified', 'None', '<|im_end|>', 'TRANSCRIPT EVIDENCE: testing'])
   assert.throws(()=>extractDraft([{generated_text:value}]))
})
test('chat history without an assistant response cannot become a success',()=>{
 assert.throws(()=>extractDraft([{generated_text:[{role:'user',content:'Write detailed notes about NotePilot.'}]}]))
})
test('preserves actual assistant content, not its prompt',()=>{
 assert.equal(extractDraft([{generated_text:[{role:'user',content:'Transcript'}, {role:'assistant',content:'NotePilot records meetings and creates notes.'}]}]), 'NotePilot records meetings and creates notes.')
})

import { noteInstructions } from '../src/notes-quality.ts'
test('all modes have distinct instructions and custom notes honor focus',()=>{
 const modes=['Detailed notes','Quick summary','Detailed summary','Minutes of meeting','Lecture notes','Video notes','Revision notes','Action items','Questions and answers','Custom notes']
 assert.equal(new Set(modes.map(x=>noteInstructions(x))).size,10)
 assert.match(noteInstructions('Minutes of meeting'),/owner and due date/)
 assert.match(noteInstructions('Custom notes','Whisper benchmarks','Short'),/Whisper benchmarks.*Short/)
})

import { validateDraftFacts } from '../src/notes-quality.ts'
test('rejects the measured fabricated deadline and budget contradiction',()=>{
 const source='[00:00:16] Jay will compare audio by Friday. We have no paid API budget.'
 assert.throws(()=>validateDraftFacts('The API will be developed by Saturday.',source),/weekday/)
 assert.throws(()=>validateDraftFacts('We are awaiting a paid API budget.',source),/budget/)
 assert.throws(()=>validateDraftFacts('The test will take 10 days.',source),/quantity/)
 assert.equal(validateDraftFacts('Jay will compare audio by Friday.',source),'Jay will compare audio by Friday.')
})

test('real-model placeholders and truncated list markers cannot be a completed draft',()=>{
 for(const value of ['**Date:** [Insert Date]','**Attendees:** [List attendees]','Notes about a meeting.\n1','Notes about a meeting.\n- **'])
  assert.throws(()=>extractDraft([{generated_text:value}]))
 assert.throws(()=>validateDraftFacts('Meeting discussed [00:02:30]','[00:00:16] Actual discussion.'),/timestamp/)
})


import {validateDraftEvidence} from '../src/notes-quality.ts'
test('a heading-only draft cannot masquerade as generated notes',()=>{
 const source='[00:00:00] NotePilot records meetings, transcribes speech and exports useful notes.'
 assert.throws(()=>validateDraftEvidence('# NotePilot speech meetings\n[00:00:00]',source),/substantive/)
 assert.throws(()=>validateDraftEvidence('NotePilot records meetings and transcribes speech.',source),/timestamp/)
 assert.equal(validateDraftEvidence('NotePilot records meetings and transcribes speech. [00:00:00]',source),'NotePilot records meetings and transcribes speech. [00:00:00]')
})

import { validateAdaptiveDraft, combineAdaptiveDrafts, contentTypes } from '../src/notes-quality.ts'
test('adaptive notes classify all seven types without mandatory timestamps',()=>{
 const source='[00:00:01] Java bytecode runs on the Java Virtual Machine.'
 for(const type of contentTypes){
   const body=type==='unclear audio'?'Transcription unclear — verify against audio.':type==='lyrical content'?'Brief lyrical recording.':'Java bytecode runs on the Java Virtual Machine.'
   assert.equal(validateAdaptiveDraft('Content type: '+type+'\n\n'+body,source,'Detailed notes').type,type)
 }
})
test('cloud notes accept omitted timestamps and reject fabricated or malformed timestamps',()=>{
 const source='[00:00:01] Java bytecode runs on the Java Virtual Machine.'
 const report='Content type: lecture\n\nJava bytecode runs on the Java Virtual Machine.'
 assert.match(validateAdaptiveDraft(report,source,'Detailed notes').body,/Virtual Machine/)
 assert.throws(()=>validateAdaptiveDraft(report+' [00:01:01]',source,'Detailed notes'),/timestamp/)
 assert.throws(()=>validateAdaptiveDraft(report+' [00:01]',source,'Detailed notes'),/timestamp/)
 assert.throws(()=>validateAdaptiveDraft(report+' [00:00:01-00:00:03]',source,'Detailed notes'),/timestamp/)
 assert.throws(()=>validateAdaptiveDraft('Content type: invented\n\n'+report,source,'Detailed notes'),/content type/)
 assert.throws(()=>validateAdaptiveDraft('Content type: unclear audio\n\nJava bytecode runs on the Java Virtual Machine.',source,'Detailed notes'),/Unclear/)
 assert.throws(()=>validateAdaptiveDraft('Content type: lyrical content\n\n'+('lyric interpretation '.repeat(40)),source,'Detailed notes'),/disproportionate/)
})
test('short notes reject forced tables and cross-section combination does not repeat exact facts',()=>{
 const source='Java bytecode runs on the Java Virtual Machine.'
 const body='## Java\nJava bytecode runs on the Java Virtual Machine.'
 assert.throws(()=>validateAdaptiveDraft('Content type: lecture\n\n| Java | bytecode |\n|---|---|\n|runs|Virtual Machine|',source,'Detailed notes'),/disproportionate/)
 const out=combineAdaptiveDrafts([{type:'lecture',body},{type:'lecture',body:'Java bytecode runs on the Java Virtual Machine.\nThe heap holds Java objects.'}])
 assert.equal(out.match(/Java bytecode runs/g).length,1)
 assert.match(out,/heap holds Java objects/)
})


test('lyrical regression retains literal observations and excludes invented interpretations',()=>{
 const source='Morning paints the window gold. I walk the quiet road alone. The wind hums through the sleeping trees. Morning paints the window gold.'
 const response='Content type: lyrical content\n\nMorning is described as painting the window gold, with a solitary walk on a quiet road and wind humming through sleeping trees. The phrase repeats, emphasizing the golden morning scene.'
 const draft=validateAdaptiveDraft(response,source,'Detailed notes')
 assert.match(draft.body,/quiet road/)
 assert.doesNotMatch(draft.body,/emphasiz|symbolis|symboliz/i)
 const unsupported=validateAdaptiveDraft('Content type: lyrical content\n\nThe repetition emphasizes nostalgia and loneliness.',source,'Detailed notes')
 assert.match(unsupported.body,/Lyrical content detected/)
 assert.doesNotMatch(unsupported.body,/nostalgia|loneliness/i)
})

test('spoken tutorial instructions do not acquire executable flags or invented placeholders',()=>{
 const source='[00:00:00] Open the terminal. Type git status and press enter. If changes are ready, type git add followed by the file name. Then type git commit with a message.'
 const raw='Content type: Technical tutorial\n\n- Open the terminal.\n- Run `git status` and press Enter.\n- Execute `git add <file‑name>`.\n- Commit the changes with `git commit -m "your message"`.'
 const result=validateAdaptiveDraft(raw,source,'Detailed notes').body
 assert.doesNotMatch(result,/-m|<file|your message/)
 assert.match(result,/git commit with a message/)
 assert.match(result,/git add followed by the file name/)
 assert.match(result,/git status/)
 const explicit=validateAdaptiveDraft('Content type: Technical tutorial\n\n- Open the terminal and run `git commit -m "Release"`.','Open the terminal and run git commit -m "Release".','Detailed notes')
 assert.match(explicit.body,/-m "Release"/)
})
test('unsupported performance explanations are replaced by the recorded teaching point',()=>{
 const source='The just-in-time compiler compiles frequently used code into machine code.'
 const result=validateAdaptiveDraft('Content type: Lecture\n\n- A just-in-time compiler translates frequently used code into native machine code at runtime.',source,'Detailed notes')
 assert.equal(result.body,'- '+source)
})

test('informal design feedback cannot become a new material restriction',()=>{
 const raw='Content type: Meeting\n\n- The remote control should be trendy and user friendly.\n- Non‑metallic, trendy design.'
 const source='The remote control should be trendy and user friendly, not a hunk of metal.'
 const draft=validateAdaptiveDraft(raw,source,'Detailed notes')
 assert.doesNotMatch(draft.body,/metallic/)
 assert.match(draft.body,/Restriction unclear/)
 assert.match(validateAdaptiveDraft(raw,source+' The design must be non-metallic.','Detailed notes').body,/metallic/)
})
