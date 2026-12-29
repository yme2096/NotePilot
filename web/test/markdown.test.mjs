import test from 'node:test'
import assert from 'node:assert/strict'
import { parseMarkdown, plainText, pdfFilename } from '../src/markdown.ts'
test('Markdown parser preserves headings emphasis lists tables and timestamps',()=>{
 const doc=parseMarkdown('# Java lecture\n\n**JVM** runs bytecode [00:00:03].\n\n- heap\n- stack\n\n| Term | Meaning |\n|---|---|\n| **JIT** | compiler <br> machine code |\n\n> Verify [00:00:03].')
 assert.deepEqual(doc.map(x=>x.kind),['heading','paragraph','list','table','quote'])
 assert.equal(doc[1].content[0].bold,true)
 assert.match(plainText(doc[1].content),/\[00:00:03\]/)
 assert.equal(doc[3].rows[0][0][0].bold,true)
 assert.match(plainText(doc[3].rows[0][1]),/compiler\s+machine code/)
 assert.equal(pdfFilename('Java Lecture.wav','Detailed notes'),'Java_Lecture_Detailed_Notes.pdf')
 assert.equal(pdfFilename('Meeting 12','Minutes of meeting'),'Meeting_12_Minutes_Of_Meeting.pdf')
})
test('unsafe HTML is literal text; malformed tables and escaped pipes preserve content',()=>{
 const doc=parseMarkdown('<script>alert(1)</script>\n\n| a | b |\n|---|---|\n| x\\|y | z |')
 assert.equal(plainText(doc[0].content),'<script>alert(1)</script>')
 assert.equal(plainText(doc[1].rows[0][0]),'x|y')
})
test('long Markdown retains every row and final paragraph',()=>{
 const rows=Array.from({length:150},(_,i)=>'| Row '+i+' | Fact '+i+' |')
 const blocks=parseMarkdown('| ID | Fact |\n|---|---|\n'+rows.join('\n')+'\n\nFinal record.')
 assert.equal(blocks[0].rows.length,150)
 assert.equal(plainText(blocks.at(-1).content),'Final record.')
})
