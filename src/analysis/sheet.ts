import { CanvasSink, type InputVideoTrack } from 'mediabunny'
import { timecode } from './model.ts'

const labelHeight = 32
const tolerance = 0.000002

export function sheetPlan(
  times: number[],
  width: number,
  height: number,
  { first, last } = { first: 1, last: times.length },
) {
  // Keep absolute indices for both the preview and the PNG, including on VFR video.
  if (
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    first < 1 ||
    last > times.length ||
    first > last
  )
    throw new RangeError('Invalid frame range')
  if (
    ![width, height].every((n) => Number.isFinite(n) && n > 0) ||
    times.some(
      (t, i) => !Number.isFinite(t) || t < -0.000001 || (i > 0 && t - times[i - 1] <= 2 * tolerance),
    )
  )
    throw new RangeError('Invalid frame index or dimensions')
  const count = Math.min(12, last - first + 1)
  const columns = Math.ceil(Math.sqrt(count))
  const [w, h] = width > height ? [320, 180] : height > width ? [180, 320] : [256, 256]
  const frames = Array.from({ length: count }, (_, i) => {
    const index = first - 1 + Math.round((i * (last - first)) / Math.max(1, count - 1))
    return {
      index,
      seconds: times[index],
      x: (i % columns) * w,
      y: Math.floor(i / columns) * (h + labelHeight),
    }
  })
  return { w, h, width: w * columns, height: (h + labelHeight) * Math.ceil(count / columns), frames }
}

// Share the same tolerance with paused stepping. A missing or mismatched frame
// must never end up under the requested frame number and timecode.
export function matchesFrame(actual: number, expected: number) {
  return Math.abs(actual - expected) <= tolerance
}

export function decodeTime(seconds: number) {
  return seconds + tolerance
}

export async function contactSheet(
  video: InputVideoTrack,
  plan: ReturnType<typeof sheetPlan>,
  signal: AbortSignal,
  progress: (completed: number) => void,
) {
  signal.throwIfAborted()
  const { w, h, width, height, frames } = plan
  const sheet = document.createElement('canvas')
  sheet.width = width
  sheet.height = height
  const ctx = sheet.getContext('2d')!
  ctx.fillStyle = '#16171b'
  ctx.fillRect(0, 0, width, height)
  ctx.font = '13px monospace'
  ctx.textBaseline = 'middle'
  const sink = new CanvasSink(video, { width: w, height: h, fit: 'contain' })
  const requests = frames.map(({ seconds }) => decodeTime(seconds))
  let completed = 0
  for await (const decoded of sink.canvasesAtTimestamps(requests)) {
    signal.throwIfAborted()
    const target = frames[completed]
    if (!decoded || !target || !matchesFrame(decoded.timestamp, target.seconds))
      throw new Error('Frame timestamp mismatch')
    const { x, y, index, seconds } = target
    ctx.drawImage(decoded.canvas, x, y, w, h)
    const baseline = y + h + labelHeight / 2
    ctx.fillStyle = '#72dec5'
    ctx.textAlign = 'left'
    ctx.fillText('#' + (index + 1), x + 10, baseline, 50)
    ctx.fillStyle = '#f3f4f7'
    ctx.textAlign = 'right'
    ctx.fillText(timecode(seconds), x + w - 10, baseline, w - 74)
    progress(++completed)
  }
  signal.throwIfAborted()
  if (completed !== frames.length) throw new Error('Incomplete sheet')
  const png = await new Promise<Blob | null>((resolve) => sheet.toBlob(resolve, 'image/png'))
  signal.throwIfAborted()
  if (!png) throw new Error('PNG encoding failed')
  return png
}
