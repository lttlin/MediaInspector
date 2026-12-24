import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolveLanguage, translator, locales, type Lang } from '../src/i18n.ts'
import { field, indexAt, report, timecode, display } from '../src/analysis/model.ts'
import { spectrum, envelope } from '../src/analysis/signal.ts'
import { imageType, inspect, InspectError } from '../src/analysis/inspect.ts'
import { silentWave } from './fixtures.ts'

test('all six dictionaries have exactly the English keys and nonempty strings', () => {
  assert.equal(Object.keys(locales).length, 6)
  for (const bundle of Object.values(locales)) {
    assert.deepEqual(Object.keys(bundle).sort(), Object.keys(locales.en).sort())
    for (const value of Object.values(bundle)) assert.ok(value.trim())
  }
})
test('English is the fallback for a missing translation', () => {
  const prior = locales.ja.open
  try {
    locales.ja.open = ''
    assert.equal(translator('ja')('open'), locales.en.open)
  } finally {
    locales.ja.open = prior
  }
})
test('locale resolution honors preferences, variants, explicit scripts and storage', () => {
  const variants: Record<Lang, string[]> = {
    en: ['en-GB', 'en', 'en-US'],
    es: ['es-419', 'es_MX', 'ES-es'],
    ja: ['ja-JP'],
    ko: ['ko-KR'],
    'zh-Hans': ['zh', 'zh-CN', 'zh-SG', 'zh-Hans', 'zh-Hans-TW'],
    'zh-Hant': ['zh-Hant', 'zh-HK', 'zh-TW', 'zh-MO', 'zh-Hant-CN'],
  }
  for (const [id, list] of Object.entries(variants)) {
    for (const lang of list) assert.equal(resolveLanguage(['xx-XX', '?', lang, 'en'], 'ko'), id)
  }
  assert.equal(resolveLanguage(['fr', 'de'], 'es-ES'), 'es')
  assert.equal(resolveLanguage(['zh-HK'], 'ja', 'es'), 'es')
  assert.equal(resolveLanguage(['ko'], 'en', 'toString'), 'ko')
  assert.equal(resolveLanguage(['ar', 'it'], 'de'), 'en')
  assert.equal(resolveLanguage([]), 'en')
})
test('raster image signatures do not rely on extension or browser MIME', () => {
  const identify = (raw: string) => imageType(Buffer.from(raw, 'latin1'))?.[0]
  assert.equal(identify('\xff\xd8\xff'), 'JPEG')
  assert.equal(identify('GIF89a'), 'GIF')
  assert.equal(identify('RIFF....WEBPVP8L'), 'WebP')
  assert.equal(identify('\x89PNG\r\n\x1a\n'), 'PNG')
  assert.equal(identify('....ftypavif'), 'AVIF')
  assert.equal(identify('<svg>'), undefined)
})
test('time indexing follows presentation timestamps even at uneven intervals', () => {
  const times = [0, 0.031, 0.05, 0.15, 0.45]
  assert.deepEqual(
    [-0.1, 0, 0.026, 0.031, 0.054, 0.45, 99].map((t) => indexAt(times, t)),
    [0, 0, 0, 1, 2, 4, 4],
  )
  assert.equal(timecode(59.9996), '01:00.000')
  assert.equal(timecode(3600.123), '01:00:00.123')
  assert.equal(display(field('size', 12345, 'B'), 'en'), '12.35 KB')
  assert.equal(field('rate', NaN, 'fps', true).status, 'unavailable')
  assert.equal(field('frames', 0).status, 'measured')
})
test('envelope, RMS, quiet floor and FFT bins use decoded numbers', () => {
  const data = envelope(new Float32Array([0.5, -0.25, 0, 1]), 16000, 2)
  assert.deepEqual([...data.envelope], [0.5, 1])
  assert.equal(data.rms, Math.sqrt(1.3125 / 4))
  assert.equal(spectrum(envelope(new Float32Array(250), 8000), 0).frequency, null)
  const dc = spectrum(envelope(new Float32Array(4096).fill(1), 48000), 0)
  assert.ok(Math.abs(dc.db[0]) < 0.001)
  const impulse = new Float32Array(4096)
  impulse[2048] = 1
  const { db } = spectrum(envelope(impulse, 48000), 0)
  assert.ok(Math.abs(db[10] - 20 * Math.log10(4 / 4095)) < 0.001)
  assert.equal(db[10], db[1026])
})
test('MP4 sample contains a timestamp index, two tags and zero audio tracks', async () => {
  const content = await readFile('public/samples/Ember-Lake.mp4')
  const controller = new AbortController()
  try {
    const item = await inspect(new File([content], 'different-name.bin'), false, controller.signal)
    assert.equal(item.kind, 'video')
    assert.deepEqual(
      [item.duration, item.width, item.height, item.fps, item.times?.length],
      [12, 1600, 900, 24, 288],
    )
    assert.equal((await item.input!.getAudioTracks()).length, 0)
    const json = report(item, { mode: 'precise', seconds: 0, frame: 1 })
    const safe = report(item, undefined, undefined, true)
    assert.doesNotMatch(safe, /different-name|Ember Lake|modified|artist/)
    assert.equal(JSON.parse(safe).redacted, true)
    assert.equal(report(item, { mode: 'precise', seconds: 0, frame: 1 }), json)
    const saved = JSON.parse(json)
    assert.equal(saved.metadata.find((f: { id: string }) => f.id === 'title').value, 'Ember Lake')
    assert.ok(saved.groups[1].fields.some((f: { status: string }) => f.status === 'inferred'))
    assert.ok(!json.includes('blob:') && !json.includes('base64'))
    assert.ok(json.length < 10000)
  } finally {
    controller.abort()
  }
})
test('standalone WAVE data has the correct codec, sample rate and duration', async () => {
  const controller = new AbortController()
  try {
    const result = await inspect(new File([silentWave()], 'silence.wav'), false, controller.signal)
    assert.equal(result.kind, 'audio')
    assert.equal(result.duration, 1)
    assert.equal(result.groups[1].fields.find((f) => f.id === 'sampleRate')?.value, 16000)
    assert.match(String(result.groups[1].fields[0].value), /PCM/)
  } finally {
    controller.abort()
  }
})
test('rejects empty, truncated, unsupported, playlists and canceled inputs', async () => {
  for (const bytes of [
    Buffer.alloc(0),
    Buffer.from('RIFF1234WAVE'),
    silentWave().subarray(0, 43),
    silentWave().subarray(0, 2048),
    (await readFile('public/samples/Ember-Lake.mp4')).subarray(0, 3000000),
    Buffer.from('#EXTM3U\n#EXTINF:1,\nhttps://example.invalid/file.ts'),
    Buffer.from('not a video'),
    (await readFile('public/samples/Ember-Lake.mp4')).subarray(0, 90),
  ]) {
    await assert.rejects(
      inspect(
        new File([bytes], 'video.mp4', { type: 'video/mp4' }),
        false,
        new AbortController().signal,
      ),
      InspectError,
    )
  }
  await assert.rejects(inspect(new File([silentWave()], 'file'), false, AbortSignal.abort()), {
    name: 'AbortError',
  })
})
