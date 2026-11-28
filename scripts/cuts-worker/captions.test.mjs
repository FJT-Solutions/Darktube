import test from 'node:test'
import assert from 'node:assert/strict'
import { alignWordsToSilences, groupCaptionWords, buildAss } from './produce.mjs'
import { buildHtml } from './hf-build.mjs'

test('alignWordsToSilences trims leading, trailing and bridged silences without crushing quiet words', () => {
  const sils = [
    { a: 0.0, b: 0.29 },
    { a: 1.0, b: 4.0 },
    { a: 5.2, b: 5.8 }
  ]
  const raw = [
    { word: 'olá', start: 0.0, end: 0.6 },
    { word: 'mundo', start: 0.6, end: 4.0 },
    { word: 'novo', start: 4.0, end: 4.4 },
    { word: 'sussurro', start: 5.3, end: 5.7 } // completely inside silence: keep intact
  ]
  const out = alignWordsToSilences(raw, sils)
  assert.equal(out[0].start, 0.29)
  assert.equal(out[1].end, 1.0)
  assert.equal(out[2].start, 4.0)
  assert.deepEqual({ s: out[3].start, e: out[3].end }, { s: 5.3, e: 5.7 })
})

test('groupCaptionWords splits across pauses >= 0.24s and sentence punctuation', () => {
  const words = [
    { word: 'primeira', start: 0.4, end: 0.7 },
    { word: 'segunda', start: 0.7, end: 1.0 },
    { word: 'terceira', start: 4.0, end: 4.4 },
    { word: 'fim.', start: 4.42, end: 4.7 },
    { word: 'outra', start: 4.75, end: 5.0 }
  ]
  const groups = groupCaptionWords(words)
  assert.deepEqual(
    groups.map((g) => g.map((w) => w.word)),
    [['primeira', 'segunda'], ['terceira', 'fim.'], ['outra']]
  )
})

test('buildHtml hides caption during pauses so upcoming words never appear early and never overlap', () => {
  const sils = [{ a: 1.0, b: 4.0 }]
  const words = [
    { word: 'para', start: 0.96, end: 1.0 },
    { word: '28', start: 1.0, end: 4.0 }, // stretched over pause by Whisper
    { word: 'que', start: 4.0, end: 4.0 }, // zero-duration Whisper word
    { word: 'aí', start: 4.0, end: 4.1 }
  ]
  const { html } = buildHtml({ words, dur: 5.0, acc: { wordsPerCaption: 3, captionColor: '00E5FF' }, cta: null, speakers: [], silences: sils })
  const G = JSON.parse(html.match(/const G = (\[.*?\]);/s)[1])
  assert.equal(G.length, 2)
  assert.ok(G[0].end < 1.5, `expected first group to hide before pause ends, got ${G[0].end}`)
  assert.ok(G[1].start >= 3.9, `expected second group to start after pause, got ${G[1].start}`)
  assert.ok(G[0].end < G[1].start)
  assert.ok(G[1].words[1] > G[1].words[0], 'simultaneous word timestamps should step monotonically')
})

test('buildAss also splits caption groups at pauses', () => {
  const words = [
    { word: 'um', start: 0.4, end: 0.6 },
    { word: 'dois', start: 0.6, end: 0.9 },
    { word: 'tres', start: 2.5, end: 2.9 }
  ]
  const ass = buildAss(words, 4, { captionColor: 'FFE600', wordsPerCaption: 3 }, null)
  const lines = ass.split('\n').filter((l) => l.startsWith('Dialogue:'))
  assert.equal(lines.length, 3)
  assert.ok(!lines[0].includes('TRES'), 'word after pause must not appear inside first group')
})
