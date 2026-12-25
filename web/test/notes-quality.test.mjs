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
