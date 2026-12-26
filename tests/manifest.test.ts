import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test, type TestContext } from 'node:test'
import type { InputVideoTrack } from 'mediabunny'
import { inspect } from '../src/analysis/inspect.ts'
import { bookmarkFile, previewBookmarks, restoreBookmarks } from '../src/analysis/manifest.ts'
import { captureTile, markedSheet, type Mark } from '../src/analysis/marks.ts'
import { report, timecode } from '../src/analysis/model.ts'
import { decodeTime, sheetLimit } from '../src/analysis/sheet.ts'
import { locales } from '../src/i18n.ts'

const index = { times: [0, 1 / 24, 0.167, 0.417], width: 640, height: 360 }
const video = {} as InputVideoTrack
const signal = new AbortController().signal
const pixels = { width: 320, height: 180, data: new Uint8ClampedArray([53]) } as ImageData
const saved: Mark = { frame: 3, seconds: 0.167, pixels }
const list = {
  version: 1,
  frameCount: 4,
  lastTimeUs: 417000,
  frames: [
    { frame: 4, timeUs: 417000 },
    { frame: 2, timeUs: 41667 },
    { frame: 3, timeUs: 167000 },
  ],
}
const file = (value: unknown) => new Blob([JSON.stringify(value)])
const check = (value: unknown) => previewBookmarks(file(value), index, [saved], signal)

// Exercise real canvas resampling in Node using the project's sample renderer.
// No fonts, media playback or browser are needed for these synthetic frames.
process.env.DISABLE_SYSTEM_FONTS_LOAD = '1'
const { createCanvas } = await import('@napi-rs/canvas')
function canvas(w: number, h: number) {
  return createCanvas(w, h) as unknown as HTMLCanvasElement
}

function installCanvas(t: TestContext) {
  const scratch: HTMLCanvasElement[] = []
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement(tag: string) {
        assert.equal(tag, 'canvas')
        const node = canvas(1, 1)
        scratch.push(node)
        return node
      },
    },
  })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original)
    else Reflect.deleteProperty(globalThis, 'document')
    for (const tile of scratch) assert.deepEqual([tile.width, tile.height], [0, 0])
  })
}

function decoded(timestamp: number, w = 640, h = 360) {
  const source = canvas(w, h)
  const ctx = source.getContext('2d')!
  ctx.fillStyle = '#f57542'
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = '#286792'
  for (let x = Math.round(timestamp * 1000) % 13; x < w; x += 13) ctx.fillRect(x, 0, 3, h)
  return { timestamp, canvas: source, duration: 0.05 }
}

function manualTile(seconds: number, size: { width: number; height: number }) {
  const { width, height } = size
  const source = decoded(seconds, width, height).canvas
  const paused = canvas(width, height)
  try {
    paused.getContext('2d')!.drawImage(source, 0, 0)
    return captureTile(paused, size)
  } finally {
    source.width = source.height = paused.width = paused.height = 0
  }
}

function assertSameTile(actual: ImageData, expected: ImageData) {
  assert.deepEqual([actual.width, actual.height], [expected.width, expected.height])
  assert.ok(Buffer.from(actual.data).equals(Buffer.from(expected.data)), 'all RGBA bytes must match')
}

test('Ember Lake index and synthetic frames round-trip through PNG and JSON without changing reports', async (t) => {
  const task = new AbortController()
  t.after(() => task.abort())
  const source = await readFile('public/samples/Ember-Lake.mp4')
  const media = await inspect(new File([source], 'synthetic.mp4'), true, task.signal)
  const position = { mode: 'precise', seconds: 6, frame: 145 } as const
  const reports = () => [report(media, position), report(media, position, undefined, false)]
  const before = reports()
  installCanvas(t)
  const marks = [1, 145, 288].map((frame) => {
    const seconds = media.times![frame - 1]
    return { frame, seconds, pixels: manualTile(seconds, media) }
  })
  const png = await markedSheet(media, marks, task.signal)
  const json = bookmarkFile(media, marks)
  assert.equal(json.type, 'application/json')
  assert.deepEqual(JSON.parse(await json.text()), {
    version: 1,
    frameCount: 288,
    lastTimeUs: 11958333,
    frames: [
      { frame: 1, timeUs: 0 },
      { frame: 145, timeUs: 6000000 },
      { frame: 288, timeUs: 11958333 },
    ],
  })
  const preview = await previewBookmarks(json, media, [marks[1]], task.signal)
  assert.ok(typeof preview !== 'string')
  assert.deepEqual(
    preview.entries.map(({ seconds }) => timecode(seconds)),
    ['00:00.000', '00:06.000', '00:11.958'],
  )
  const restored = await restoreBookmarks(
    media.video!,
    preview,
    task.signal,
    () => {},
    async function* (_, time) {
      const mark = marks.find(({ seconds }) => decodeTime(seconds) === time)!
      assert.notEqual(mark.frame, 145)
      const frame = decoded(mark.seconds, media.width, media.height)
      yield frame
      assert.deepEqual([frame.canvas.width, frame.canvas.height], [0, 0])
    },
  )
  assert.equal(restored[1], marks[1])
  for (const [i, mark] of restored.entries()) {
    assertSameTile(mark.pixels, marks[i].pixels)
  }
  const rebuilt = await markedSheet(media, restored, task.signal)
  assert.equal(rebuilt.type, 'image/png')
  assert.ok(rebuilt.size > 0)
  assert.ok(Buffer.from(await rebuilt.arrayBuffer()).equals(Buffer.from(await png.arrayBuffer())))
  assert.equal(await bookmarkFile(media, restored).text(), await json.text())
  assert.deepEqual(reports(), before)
  assert.doesNotMatch(before[0], /synthetic|bookmark|lastTimeUs|timeUs/i)
  assert.throws(() => bookmarkFile(media, []))
  assert.throws(() => bookmarkFile(media, [{ frame: 145, seconds: 6.000001 }]))
})

test('restored landscape and portrait tiles keep the same scaling and dark padding', async (t) => {
  installCanvas(t)
  for (const [width, height] of [
    [640, 480],
    [480, 640],
  ]) {
    const media = { width, height, times: [0] }
    const json = bookmarkFile(media, [{ frame: 1, seconds: 0 }])
    const preview = await previewBookmarks(json, media, [], signal)
    assert.ok(typeof preview !== 'string')
    const [mark] = await restoreBookmarks(
      video,
      preview,
      signal,
      () => {},
      async function* () {
        yield decoded(0, width, height)
      },
    )
    assertSameTile(mark.pixels, manualTile(0, media))
    const { data } = mark.pixels
    assert.deepEqual([...data.subarray(0, 4)], [22, 23, 27, 255])
    assert.deepEqual([...data.subarray(-4)], [22, 23, 27, 255])
  }
})

test('a full batch releases each source before progress and cancellation stops the next request', async (t) => {
  installCanvas(t)
  const times = Array.from({ length: sheetLimit }, (_, i) => i)
  const media = { width: 512, height: 512, times }
  const json = bookmarkFile(
    media,
    times.map((seconds, i) => ({ frame: i + 1, seconds })),
  )
  const preview = await previewBookmarks(json, media, [], signal)
  assert.ok(typeof preview !== 'string')
  let active = false
  let requests = 0
  async function* read(_: InputVideoTrack, time: number) {
    assert.equal(active, false)
    active = true
    const seconds = times[requests++]
    assert.equal(time, decodeTime(seconds))
    const source = decoded(seconds, media.width, media.height)
    try {
      yield source
    } finally {
      assert.deepEqual([source.canvas.width, source.canvas.height], [0, 0])
      active = false
    }
  }
  const restored = await restoreBookmarks(
    video,
    preview,
    signal,
    () => assert.equal(active, false),
    read,
  )
  assert.equal(requests, sheetLimit)
  assert.equal(
    restored.reduce((bytes, m) => bytes + m.pixels.data.byteLength, 0),
    12 * 256 * 256 * 4,
  )
  requests = 0
  const task = new AbortController()
  await assert.rejects(
    restoreBookmarks(video, preview, task.signal, () => task.abort(), read),
    {
      name: 'AbortError',
    },
  )
  assert.equal(requests, 1)
  assert.equal(active, false)
  assert.deepEqual(preview.current, [])
})

test('VFR imports deduplicate only after validating every timestamp and decode new frames only', async (t) => {
  installCanvas(t)
  const preview = await check({ ...list, frames: [...list.frames, list.frames[0]] })
  assert.ok(typeof preview !== 'string')
  assert.deepEqual(
    preview.entries.map(({ frame, existing }) => [frame, existing]),
    [
      [2, false],
      [3, true],
      [4, false],
    ],
  )
  const progress: number[] = []
  const requests: number[] = []
  let previous: HTMLCanvasElement | undefined
  const merged = await restoreBookmarks(
    video,
    preview,
    signal,
    (n) => progress.push(n),
    async function* (track, time) {
      assert.equal(track, video)
      if (previous) assert.deepEqual([previous.width, previous.height], [0, 0])
      requests.push(time)
      const result = decoded(requests.length === 1 ? 0.041667 : 0.417)
      previous = result.canvas
      yield result
    },
  )
  assert.deepEqual(requests, [decodeTime(1 / 24), decodeTime(0.417)])
  assert.deepEqual(progress, [1, 2])
  assert.deepEqual(
    merged.map((m) => m.seconds),
    index.times.slice(1),
  )
  assert.equal(merged[1], saved)
  assert.deepEqual(preview.current, [saved])
  assert.deepEqual([previous?.width, previous?.height], [0, 0])
  const again = await previewBookmarks(file(list), index, merged, signal)
  assert.ok(typeof again !== 'string' && !again.additions.length)
  await assert.rejects(
    restoreBookmarks(
      video,
      again,
      signal,
      () => {},
      () => assert.fail(),
    ),
    RangeError,
  )
})

test('rejects foreign JSON, unknown fields, oversized files, invalid or inconsistent frames', async () => {
  for (const bad of [
    null,
    [],
    {},
    { ...list, version: 2 },
    { ...list, name: 'synthetic' },
    { ...list, frames: [] },
    { ...list, frames: [null] },
    { ...list, frames: [{}] },
    { ...list, frames: [{ ...list.frames[0], pixels: [] }] },
    { ...list, frames: [{ frame: '3', timeUs: 167000 }] },
    { ...list, frames: [{ frame: 3.1, timeUs: 167000 }] },
    { ...list, frames: [{ frame: 3, timeUs: '167000' }] },
    { ...list, lastTimeUs: Number.MAX_SAFE_INTEGER + 1 },
  ])
    assert.equal(await check(bad), 'manifestInvalid')
  assert.equal(await previewBookmarks(new Blob(['{']), index, [], signal), 'manifestInvalid')
  const large = new Blob([' '.repeat(16 * 1024 + 1)])
  large.text = () => assert.fail('must check size before reading')
  assert.equal(await previewBookmarks(large, index, [], signal), 'manifestSize')
  for (const wrong of [
    { ...list, frameCount: 3 },
    { ...list, lastTimeUs: 417001 },
    { ...list, frames: [{ frame: 0, timeUs: 0 }] },
    { ...list, frames: [{ frame: 5, timeUs: 417000 }] },
    { ...list, frames: [...list.frames, { frame: 3, timeUs: 167001 }] },
    { ...list, frames: [{ frame: 3, timeUs: 41667 }] },
  ])
    assert.equal(await check(wrong), 'manifestMismatch')
  assert.equal(
    await previewBookmarks(file(list), { ...index, times: undefined }, [], signal),
    'manifestMismatch',
  )
})

test('12 is inclusive for both input and union, with no truncation or replacement', async () => {
  const times = Array.from({ length: sheetLimit + 1 }, (_, i) => i / 30)
  const media = { ...index, times }
  const marks = times.map((seconds, i) => ({ seconds, frame: i + 1, pixels }))
  const original = marks.slice(0, sheetLimit)
  const full = bookmarkFile(media, original)
  const justFits = await previewBookmarks(full, media, original.slice(0, 1), signal)
  assert.ok(typeof justFits !== 'string' && justFits.additions.length === 11)
  const oneOver = await previewBookmarks(full, media, marks.slice(-1), signal)
  assert.equal(oneOver, 'manifestLimit')
  assert.equal(await check({ ...list, frames: Array(13).fill(list.frames[0]) }), 'manifestLimit')
  assert.throws(() => bookmarkFile(media, marks))
})

test('missing, late, wrong or failed tiles discard the entire batch and permit retry', async (t) => {
  installCanvas(t)
  const preview = await check(list)
  assert.ok(typeof preview !== 'string')
  const empty = decoded(0.417)
  empty.canvas.width = 0
  for (const tail of [[], [null], [decoded(0.4)], [empty], [decoded(0.417), decoded(0.5)]]) {
    const first = decoded(1 / 24)
    await assert.rejects(
      restoreBookmarks(
        video,
        preview,
        signal,
        () => {},
        async function* (_, time) {
          if (time === decodeTime(1 / 24)) yield first
          else yield* tail
        },
      ),
    )
    assert.equal(first.canvas.width, 0)
    assert.deepEqual(preview.current, [saved])
    for (const result of tail) if (result) assert.equal(result.canvas.width, 0)
  }
  await assert.rejects(
    restoreBookmarks(
      video,
      preview,
      signal,
      () => {},
      async function* (_, time) {
        if (time === decodeTime(1 / 24)) yield decoded(1 / 24)
        else throw new Error('decoder failed')
      },
    ),
    /decoder failed/,
  )
  const retry = await restoreBookmarks(
    video,
    preview,
    signal,
    () => {},
    async function* (_, time) {
      yield decoded(time === decodeTime(1 / 24) ? 1 / 24 : 0.417)
    },
  )
  assert.deepEqual(
    retry.map((m) => m.frame),
    [2, 3, 4],
  )
})

test('reselecting a list or switching videos aborts pending reads and late decoder results', async (t) => {
  installCanvas(t)
  const controller = new AbortController()
  const reading = previewBookmarks(file(list), index, [], controller.signal)
  controller.abort()
  await assert.rejects(reading, { name: 'AbortError' })
  const preview = await check(list)
  assert.ok(typeof preview !== 'string')
  const task = new AbortController()
  const progress: number[] = []
  const late = decoded(0.417)
  let ready!: () => void
  let resume!: () => void
  const waiting = new Promise<void>((resolve) => {
    ready = resolve
  })
  const proceed = new Promise<void>((resolve) => {
    resume = resolve
  })
  let closed = false
  const decoding = restoreBookmarks(
    video,
    preview,
    task.signal,
    (n) => progress.push(n),
    async function* (_, time) {
      if (time === decodeTime(1 / 24)) {
        yield decoded(1 / 24)
        return
      }
      try {
        ready()
        await proceed
        yield late
      } finally {
        closed = true
      }
    },
  )
  await waiting
  task.abort()
  resume()
  await assert.rejects(decoding, { name: 'AbortError' })
  assert.ok(closed)
  assert.equal(late.canvas.width, 0)
  assert.deepEqual(progress, [1])
  assert.deepEqual(preview.current, [saved])
  await assert.rejects(
    restoreBookmarks(
      video,
      preview,
      task.signal,
      () => {},
      () => assert.fail(),
    ),
    { name: 'AbortError' },
  )
})

test('all six locales include every merge count and progress placeholder', () => {
  for (const t of Object.values(locales)) {
    assert.deepEqual(t.manifestSummary.match(/\{\w+\}/g)?.sort(), ['{count}', '{limit}', '{total}'])
    assert.deepEqual(t.manifestProgress.match(/\{\w+\}/g)?.sort(), ['{count}', '{done}'])
  }
})
