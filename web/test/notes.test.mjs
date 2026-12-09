import test from 'node:test'
import assert from 'node:assert/strict'
import { generate, retrieve, subtitles, clock } from '../src/notes.ts'

const entry = {
  title:'Launch',created:'2026-12-09T09:00:00.000Z',duration:700,
  segments:[
    {start:1.25,end:3,text:'The agenda is launch readiness.'},
    {start:310,end:318,text:'We agreed to postpone the launch.'},
    {start:605,end:610,text:'The next meeting is Wednesday.'},
    {start:650,end:660,text:'తెలుగు ఉదాహరణ'}
  ]
}
test('detailed notes retain passages throughout a recording',()=>{
  const notes=generate(entry,'Detailed notes')
  assert.match(notes,/From 00:05:00/)
  assert.match(notes,/తెలుగు ఉదాహరణ/)
  assert.match(notes,/00:10:50/)
})
test('meeting notes cite decisions and omit unknown participants',()=>{
  const notes=generate(entry,'Minutes of meeting')
  assert.match(notes,/Participants: Not specified/)
  assert.match(notes,/Decisions\n- \[00:05:10\] We agreed/)
  assert.match(notes,/Next meeting\n- \[00:10:05\]/)
})
test('retrieval grounds results and handles unknown topics',()=>{
  assert.equal(retrieve(entry.segments,'Where is launch readiness?')[0],entry.segments[0])
  assert.equal(retrieve(entry.segments,'తెలుగు')[0],entry.segments[3])
  assert.deepEqual(retrieve(entry.segments,'unrelated'),[])
})
test('subtitles use the correct precision and separators',()=>{
  assert.match(subtitles(entry.segments,false),/00:00:01,250 --> 00:00:03,000/)
  assert.match(subtitles(entry.segments,true),/^WEBVTT\n\n1\n00:00:01\.250/)
  assert.equal(clock(3661),'01:01:01')
})

test('detailed notes and minutes preserve decisions, owners, and deadlines through one hour', () => {
  const segments = [
    {start:12,end:17,text:'The agenda is a release readiness review.'},
    {start:1790,end:1805,text:'We approved keeping the current release date.',speaker:'Divya'},
    {start:3590,end:3599,text:'Ravi will send the security report by Friday.',speaker:'Ravi'},
  ]
  const hour = {...entry,duration:3600,segments}
  for (const mode of ['Detailed notes','Minutes of meeting']) {
    const notes = generate(hour,mode)
    for (const segment of segments) assert.ok(notes.includes(segment.text))
  }
  const minutes = generate(hour,'Minutes of meeting')
  assert.match(minutes,/Decisions\n- \[00:29:50\] Divya: We approved/)
  assert.match(minutes,/Possible action items\n- \[00:59:50\] Ravi: Ravi will send the security report by Friday/)
  assert.match(minutes,/Meeting date: Not specified/)
})
