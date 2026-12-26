import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { inspect } from '../src/analysis/inspect.ts'
import { captureTile, markAction, markedSheet, toggleMark, type Mark } from '../src/analysis/marks.ts'
import { selectedPlan, sheetPlan, tileSize } from '../src/analysis/sheet.ts'
import { report, timecode, type Position } from '../src/analysis/model.ts'
import { jumpTarget } from '../src/analysis/jump.ts'
import { locales } from '../src/i18n.ts'

const times = Array.from({ length: 288 }, (_, i) => i / 24)
const video = { width: 1600, height: 900, times }
const exact = (frame: number, index = times): Position => ({
  mode: 'precise',
  frame,
  seconds: index[frame - 1],
})
const pixels = (width = 320, height = 180) =>
  ({ width, height, data: new Uint8ClampedArray(width * height * 4) }) as ImageData

function toggle(marks: Mark[], frame: number, index = times) {
  return toggleMark(marks, markAction(marks, index, exact(frame, index), false, false), () => pixels())
}

test('only a paused, verified, one-based position on this index can capture a bookmark', () => {
  const saved = toggle([], 145)
  const a = exact(145)
  for (const blocked of [
    markAction(saved, undefined, a, false, false),
    markAction(saved, times, a, true, false),
    markAction(saved, times, a, false, true),
    markAction(saved, times, { ...a, mode: 'approximate' }, false, false),
    markAction(saved, times, { mode: 'precise', seconds: 6 }, false, false),
    markAction(saved, times, { ...a, seconds: 6.1 }, false, false),
    ...[0, 1.2, -1, 289, NaN].map((frame) => markAction(saved, times, exact(frame), false, false)),
  ] as const) {
    assert.equal(typeof blocked, 'string')
    assert.equal(
      toggleMark(saved, blocked, () => assert.fail('must not read the canvas')),
      saved,
    )
  }
  const retry = markAction(saved, times, exact(1), false, false)
  assert.throws(
    () =>
      toggleMark(saved, retry, () => {
        throw new Error('no pixels')
      }),
    /no pixels/,
  )
  assert.deepEqual(
    saved.map((m) => m.frame),
    [145],
  )
})

test('bookmarks are chronological, toggle without duplicates and keep existing choices at capacity', () => {
  let marks = [288, 1, 145, 151].reduce<Mark[]>((list, n) => toggle(list, n), [])
  assert.deepEqual(
    marks.map((m) => [m.frame, timecode(m.seconds)]),
    [
      [1, '00:00.000'],
      [145, '00:06.000'],
      [151, '00:06.250'],
      [288, '00:11.958'],
    ],
  )
  marks = toggle(marks, 145)
  assert.deepEqual(
    marks.map((m) => m.frame),
    [1, 151, 288],
  )
  for (let n = 2; n <= 10; n++) marks = toggle(marks, n)
  assert.equal(marks.length, 12)
  assert.equal(markAction(marks, times, exact(145), false, false), 'marksFull')
  assert.equal(toggle(marks, 145), marks)
  marks = toggle(toggle(marks, 1), 145)
  assert.deepEqual(
    marks.map((m) => m.frame),
    [2, 3, 4, 5, 6, 7, 8, 9, 10, 145, 151, 288],
  )
  assert.ok(marks.reduce((n, m) => n + m.pixels.data.byteLength, 0) <= 3 * 1024 * 1024)
})

test('variable-rate recall uses the original presentation time even when timecodes collide', () => {
  const index = [0, 0.042, 0.0421, 0.167, 0.417]
  const marks = toggle(toggle(toggle([], 5, index), 3, index), 2, index)
  assert.deepEqual(
    marks.map((m) => m.seconds),
    [0.042, 0.0421, 0.417],
  )
  for (const m of marks) {
    assert.equal(
      m.seconds,
      jumpTarget('frame', String(m.frame), { times: index, duration: 0.5, fps: 60 }),
    )
  }
  assert.notEqual(marks[0].seconds, marks[1].seconds)
  assert.equal(timecode(marks[0].seconds), timecode(marks[1].seconds))
})

test('sparse selection rejects invalid, repeated and excess frames without falling back to a range', async () => {
  for (const selection of [
    [],
    [0],
    [289],
    [2, 1],
    [1, 1],
    [1, 2.5],
    [NaN],
    Array.from({ length: 13 }, (_, i) => i + 1),
  ]) {
    assert.throws(() => selectedPlan(times, 1600, 900, selection), RangeError)
  }
  const plan = selectedPlan(times, 1600, 900, [1, 145, 288])
  assert.deepEqual(
    plan.frames.map((m) => m.index),
    [0, 144, 287],
  )
  assert.deepEqual([plan.width, plan.height], [640, 424])
  assert.deepEqual(
    selectedPlan(times, 900, 1600, [145]),
    sheetPlan(times, 900, 1600, { first: 145, last: 145 }),
  )
  assert.deepEqual(tileSize(100, 100), { w: 256, h: 256 })
  const marks = toggle([], 145)
  for (const media of [
    { ...video, times: undefined },
    { ...video, times: times.map((t) => t * 2) },
    { ...video, height: 1800 },
  ]) {
    await assert.rejects(markedSheet(media, marks, new AbortController().signal), RangeError)
  }
})

// A small Node-only canvas double records the composition instructions and holds
// the encoding callback so cancellation and late completion are deterministic.
function canvasDouble(t: TestContext) {
  const draws: unknown[][] = []
  const labels: string[] = []
  let encodedSize: number[] = []
  let finish: (data: Blob | null) => void = () => assert.fail('encoding did not start')
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({
      fillRect() {},
      drawImage(...args: unknown[]) {
        draws.push(args)
      },
      getImageData: () => pixels(canvas.width, canvas.height),
      putImageData(...args: unknown[]) {
        draws.push(args)
      },
      fillText(label: string) {
        labels.push(label)
      },
    }),
    toBlob(callback: typeof finish, mime: string) {
      assert.equal(mime, 'image/png')
      encodedSize = [canvas.width, canvas.height]
      finish = callback
    },
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement(type: string) {
        assert.equal(type, 'canvas')
        return canvas
      },
    },
  })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original)
    else Reflect.deleteProperty(globalThis, 'document')
  })
  return { canvas, draws, labels, size: () => encodedSize, finish: (data: Blob | null) => finish(data) }
}

test('a thumbnail contains the full picture, with bounded dimensions and no retained scratch canvas', (t) => {
  const { canvas, draws } = canvasDouble(t)
  for (const [width, height, expected] of [
    [640, 480, [40, 0, 240, 180]],
    [144, 192, [0, 40, 180, 240]],
    [800, 800, [0, 0, 256, 256]],
  ] as const) {
    const source = { width, height } as HTMLCanvasElement
    const image = captureTile(source, source)
    assert.deepEqual(draws.at(-1), [source, ...expected])
    assert.deepEqual({ w: image.width, h: image.height }, tileSize(width, height))
    assert.deepEqual([canvas.width, canvas.height], [0, 0])
  }
  assert.throws(() => captureTile({ width: 0, height: 0 } as HTMLCanvasElement, video))
})

test('Ember Lake uses cached tiles and indexed captions in order without changing the report', async (t) => {
  const controller = new AbortController()
  t.after(() => controller.abort())
  const bytes = await readFile('public/samples/Ember-Lake.mp4')
  const media = await inspect(new File([bytes], 'synthetic.mp4'), true, controller.signal)
  assert.ok(media.times)
  const before = report(media, exact(145))
  const marks = [288, 1, 145].reduce<Mark[]>((list, n) => toggle(list, n, media.times), [])
  const ctx = canvasDouble(t)
  const pending = markedSheet(media, marks, new AbortController().signal)
  assert.deepEqual(ctx.size(), [640, 424])
  assert.deepEqual(ctx.labels, ['#1', '00:00.000', '#145', '00:06.000', '#288', '00:11.958'])
  for (const [i, [x, y]] of [
    [0, 0],
    [320, 0],
    [0, 212],
  ].entries()) {
    assert.equal(ctx.draws[i][0], marks[i].pixels)
    assert.deepEqual(ctx.draws[i].slice(1), [x, y])
  }
  const png = new Blob(['synthetic'], { type: 'image/png' })
  ctx.finish(png)
  assert.equal(await pending, png)
  assert.equal(report(media, exact(145)), before)
  assert.equal(JSON.parse(before).redacted, true)
  assert.doesNotMatch(before, /synthetic|bookmark|Ember Lake/i)
})

test('a canceled or failed PNG cannot escape a stale session, and retry still works', async (t) => {
  const ctx = canvasDouble(t)
  const marks = toggle([], 1)
  await assert.rejects(markedSheet(video, marks, AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(ctx.draws.length, 0)
  const job = new AbortController()
  const late = markedSheet(video, marks, job.signal)
  job.abort()
  await assert.rejects(late, { name: 'AbortError' })
  assert.equal(ctx.canvas.width, 0)
  ctx.finish(new Blob(['late']))
  const failed = markedSheet(video, marks, new AbortController().signal)
  ctx.finish(null)
  await assert.rejects(failed, /PNG/)
  const retry = markedSheet(video, marks, new AbortController().signal)
  const result = new Blob(['ready'])
  ctx.finish(result)
  assert.equal(await retry, result)
  assert.equal(marks.length, 1)
})

test('all six translations retain the frame and time placeholders', () => {
  for (const t of Object.values(locales)) {
    assert.match(t.markJump, /\{frame\}/)
    assert.match(t.markJump, /\{time\}/)
    assert.match(t.markRemove, /\{frame\}/)
  }
})
