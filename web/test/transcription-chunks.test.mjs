import test from 'node:test'
import assert from 'node:assert/strict'
import { sampleRate, selectWindowSegments, transcriptionWindows } from '../src/transcription-chunks.ts'

for (const minutes of [30, 60]) {
  test(`windows cover a ${minutes}-minute recording and the final segment survives`, () => {
    const length = minutes * 60 * sampleRate
    const windows = [...transcriptionWindows(length)]
    assert.equal(windows[0].readStart, 0)
    assert.equal(windows.at(-1).readEnd, length)
    assert.equal(windows.reduce((sum, window) => sum + window.end - window.start, 0), length)
    const expected = minutes * 60 - 2
    const start = expected - windows.at(-1).readStart / sampleRate
    assert.deepEqual(selectWindowSegments([{timestamp:[start, start + 1], text:'Final decision'}], windows.at(-1)),
      [{start:expected, end:expected + 1, text:'Final decision'}])
  })
}

test('adjacent windows preserve a split phrase without keeping the same overlap twice', () => {
  const [first, second] = [...transcriptionWindows(240 * sampleRate)]
  assert.ok(first.readEnd > second.start)
  assert.ok(second.readStart < first.end)
  const text = 'Decision across the boundary'
  assert.deepEqual(selectWindowSegments([{timestamp:[118, 123], text}], first), [])
  assert.deepEqual(selectWindowSegments([{timestamp:[3, 8], text}], second), [{start:118, end:123, text}])
})
