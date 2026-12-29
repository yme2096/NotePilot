import test from 'node:test'
import assert from 'node:assert/strict'
import {wordErrorRate,characterErrorRate} from '../src/quality-metrics.ts'
test('word error rate counts a missing word, not just nonempty output',()=>{
 assert.equal(wordErrorRate('Hello world','hello'),.5)
 assert.equal(wordErrorRate('Hello world','hello world'),0)
})
test('character error rate measures substitutions and missing characters',()=>{
 assert.equal(characterErrorRate('abc','adc'),1/3)
 assert.equal(characterErrorRate('abc','a'),2/3)
})
test('Unicode Indian-language reference transcripts are supported',()=>{
 assert.equal(wordErrorRate('నమస్తే ప్రపంచం','నమస్తే ప్రపంచం'),0)
 assert.equal(characterErrorRate('नमस्ते दुनिया','नमस्ते दुनिया'),0)
 assert.ok(wordErrorRate('నమస్తే ప్రపంచం','hello')>=1)
})
