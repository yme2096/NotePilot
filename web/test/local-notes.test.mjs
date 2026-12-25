import test from 'node:test'
import assert from 'node:assert/strict'
import {sourceGroups,groundLocalDraft} from '../src/local-notes.ts'
test('local model cites real source lines, not invented timestamps or source appendix',()=>{
 const groups=sourceGroups('[00:00:00] NotePilot records meetings and transcribes speech.\n[00:00:05] It exports notes as documents.')
 assert.equal(groups.length,1)
 const good=groundLocalDraft('### NotePilot workflow\nNotePilot records meetings and transcribes speech. [1]\nIt exports notes as documents. [2]\n### Source Citations\n[1] original',groups[0],'Detailed notes')
 assert.match(good,/\[00:00:05\]/);assert.doesNotMatch(good,/Source Citations/)
 assert.throws(()=>groundLocalDraft('NotePilot records meetings and transcribes speech. [3]',groups[0],'Detailed notes'),/invalid source/)
 assert.throws(()=>groundLocalDraft('NotePilot records meetings and transcribes speech.',groups[0],'Detailed notes'),/cite/)
})

test('edited multiline transcript information is preserved',()=>{assert.equal(sourceGroups('[00:00:00] first line\ncontinuation')[0][0].text,'first line continuation')})
