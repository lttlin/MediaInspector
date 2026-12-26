import { CanvasSink, type InputVideoTrack } from 'mediabunny'
import { captureTile, type Mark } from './marks.ts'
import type { Inspection } from './model.ts'
import { decodeTime, matchesFrame, selectedPlan, sheetLimit } from './sheet.ts'

type Index = Pick<Inspection, 'times' | 'width' | 'height'>
type Entry = Pick<Mark, 'frame' | 'seconds'>
export type Preview = {
  current: readonly Mark[]
  entries: (Entry & { existing: boolean })[]
  additions: Entry[]
  width: number
  height: number
}

const version = 1
const byteLimit = 16 * 1024

function micros(seconds: number) {
  const value = Math.round(seconds * 1e6)
  if (!Number.isSafeInteger(value)) throw new RangeError('Invalid timestamp')
  return value
}

// Construct each field explicitly. Neither the inspection nor the bookmark objects
// (which include pixels) should ever pass through a JSON serializer.
export function bookmarkFile({ times = [], width, height }: Index, marks: readonly Entry[]) {
  const plan = selectedPlan(
    times,
    width,
    height,
    marks.map((m) => m.frame),
  )
  const frames = plan.frames.map(({ index, seconds }, i) => {
    if (seconds !== marks[i].seconds) throw new RangeError('Inconsistent bookmark')
    return { frame: index + 1, timeUs: micros(seconds) }
  })
  const data = { version, frameCount: times.length, lastTimeUs: micros(times.at(-1)!), frames }
  return new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
}

function hasOnly(value: unknown, fields: string[]): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((field) => Object.hasOwn(value, field))
  )
}

// Parse untrusted input into a preview made entirely from the open video's index.
// Never seek by the JSON times, which are rounded and may have been edited.
export async function previewBookmarks(
  file: Blob,
  { times = [], width, height }: Index,
  current: readonly Mark[],
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  if (file.size > byteLimit) return 'manifestSize'
  let data: unknown
  try {
    data = JSON.parse(await file.text())
  } catch {
    return 'manifestInvalid'
  }
  signal.throwIfAborted()
  if (
    !hasOnly(data, ['version', 'frameCount', 'lastTimeUs', 'frames']) ||
    data.version !== version ||
    !Number.isSafeInteger(data.frameCount) ||
    !Number.isSafeInteger(data.lastTimeUs) ||
    !Array.isArray(data.frames) ||
    !data.frames.length
  )
    return 'manifestInvalid'
  if (data.frames.length > sheetLimit) return 'manifestLimit'
  if (!times.length || data.frameCount !== times.length || data.lastTimeUs !== micros(times.at(-1)!))
    return 'manifestMismatch'

  const unique = new Set<number>()
  for (const item of data.frames) {
    if (
      !hasOnly(item, ['frame', 'timeUs']) ||
      typeof item.frame !== 'number' ||
      !Number.isSafeInteger(item.frame) ||
      !Number.isSafeInteger(item.timeUs)
    )
      return 'manifestInvalid'
    if (item.frame < 1 || item.frame > times.length || item.timeUs !== micros(times[item.frame - 1]))
      return 'manifestMismatch'
    unique.add(item.frame)
  }
  const { frames } = selectedPlan(
    times,
    width,
    height,
    [...unique].sort((a, b) => a - b),
  )
  const entries = frames.map(({ index, seconds }) => ({
    frame: index + 1,
    seconds,
    existing: current.some((mark) => mark.frame === index + 1),
  }))
  const additions = entries.filter((entry) => !entry.existing)
  if (current.length + additions.length > sheetLimit) return 'manifestLimit'
  return { current, entries, additions, width, height } satisfies Preview
}

// Match paused stepping. Asking for a single native frame also prevents the
// decoder from queuing later bookmarks while we're still sampling this one.
function readFrame(video: InputVideoTrack, timestamp: number) {
  return new CanvasSink(video).canvasesAtTimestamps([timestamp])
}

async function sampleFrame(
  frames: ReturnType<typeof readFrame>,
  seconds: number,
  size: Preview,
  signal: AbortSignal,
) {
  const stop = () => void frames.return().catch(() => {})
  signal.addEventListener('abort', stop, { once: true })
  let pixels: ImageData | undefined
  try {
    for await (const result of frames) {
      try {
        signal.throwIfAborted()
        if (!result || pixels || !matchesFrame(result.timestamp, seconds))
          throw new Error('Frame timestamp mismatch')
        pixels = captureTile(result.canvas, size)
      } finally {
        if (result) result.canvas.width = result.canvas.height = 0
      }
    }
    signal.throwIfAborted()
    if (!pixels) throw new Error('Missing frame')
    return pixels
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

// Keep only sheet-sized pixels between requests. Never publish a partial batch.
export async function restoreBookmarks(
  video: InputVideoTrack,
  preview: Preview,
  signal: AbortSignal,
  progress: (done: number) => void,
  read = readFrame,
) {
  signal.throwIfAborted()
  const { current, additions } = preview
  if (!additions.length || current.length + additions.length > sheetLimit)
    throw new RangeError('Invalid bookmark count')
  const staged: Mark[] = []
  for (const { frame, seconds } of additions) {
    signal.throwIfAborted()
    const pixels = await sampleFrame(read(video, decodeTime(seconds)), seconds, preview, signal)
    signal.throwIfAborted()
    staged.push({ frame, seconds, pixels })
    progress(staged.length)
  }
  signal.throwIfAborted()
  return [...current, ...staged].sort((a, b) => a.frame - b.frame)
}
