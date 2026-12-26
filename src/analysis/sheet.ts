import { CanvasSink, type InputVideoTrack } from 'mediabunny'
import { timecode } from './model.ts'

const labelHeight = 32
const tolerance = 0.000002
export const sheetLimit = 12

export function tileSize(width: number, height: number) {
  if (![width, height].every((n) => Number.isFinite(n) && n > 0))
    throw new RangeError('Invalid dimensions')
  if (width > height) return { w: 320, h: 180 }
  if (height > width) return { w: 180, h: 320 }
  return { w: 256, h: 256 }
}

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
  const count = Math.min(sheetLimit, last - first + 1)
  const numbers = Array.from(
    { length: count },
    (_, i) => first + Math.round((i * (last - first)) / Math.max(1, count - 1)),
  )
  return selectedPlan(times, width, height, numbers)
}

// Sparse selections already specify every frame. Never substitute range sampling.
export function selectedPlan(times: number[], width: number, height: number, numbers: number[]) {
  const count = numbers.length
  if (
    !count ||
    count > sheetLimit ||
    numbers.some(
      (n, i) => !Number.isInteger(n) || n < 1 || n > times.length || (i > 0 && n <= numbers[i - 1]),
    ) ||
    times.some(
      (t, i) => !Number.isFinite(t) || t < -0.000001 || (i > 0 && t - times[i - 1] <= 2 * tolerance),
    )
  )
    throw new RangeError('Invalid frame selection or index')
  const columns = Math.ceil(Math.sqrt(count))
  const { w, h } = tileSize(width, height)
  const frames = numbers.map((number, i) => {
    const index = number - 1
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

type Plan = ReturnType<typeof selectedPlan>

export function createSheet(plan: Plan) {
  const { w, h, width, height } = plan
  const sheet = document.createElement('canvas')
  sheet.width = width
  sheet.height = height
  const ctx = sheet.getContext('2d')!
  ctx.fillStyle = '#16171b'
  ctx.fillRect(0, 0, width, height)
  ctx.font = '13px monospace'
  ctx.textBaseline = 'middle'
  function draw(
    target: Plan['frames'][number],
    image: ImageData | HTMLCanvasElement | OffscreenCanvas,
  ) {
    const { x, y, index, seconds } = target
    if ('data' in image) ctx.putImageData(image, x, y)
    else ctx.drawImage(image, x, y, w, h)
    const baseline = y + h + labelHeight / 2
    ctx.fillStyle = '#72dec5'
    ctx.textAlign = 'left'
    ctx.fillText('#' + (index + 1), x + 10, baseline, 50)
    ctx.fillStyle = '#f3f4f7'
    ctx.textAlign = 'right'
    ctx.fillText(timecode(seconds), x + w - 10, baseline, w - 74)
  }
  async function encode(signal: AbortSignal) {
    let onAbort: (() => void) | undefined
    try {
      signal.throwIfAborted()
      const png = await new Promise<Blob | null>((resolve, reject) => {
        // The browser can finish encoding after a file change. Release our canvas
        // immediately and ignore any late callback from that previous file.
        onAbort = () => reject(signal.reason)
        signal.addEventListener('abort', onAbort, { once: true })
        sheet.toBlob(resolve, 'image/png')
      })
      signal.throwIfAborted()
      if (!png) throw new Error('PNG encoding failed')
      return png
    } finally {
      if (onAbort) signal.removeEventListener('abort', onAbort)
      sheet.width = sheet.height = 0
    }
  }
  return { draw, encode }
}

export async function contactSheet(
  video: InputVideoTrack,
  plan: Plan,
  signal: AbortSignal,
  progress: (completed: number) => void,
) {
  signal.throwIfAborted()
  const { w, h, frames } = plan
  const sheet = createSheet(plan)
  const sink = new CanvasSink(video, { width: w, height: h, fit: 'contain' })
  const requests = frames.map(({ seconds }) => decodeTime(seconds))
  let completed = 0
  for await (const decoded of sink.canvasesAtTimestamps(requests)) {
    signal.throwIfAborted()
    const target = frames[completed]
    if (!decoded || !target || !matchesFrame(decoded.timestamp, target.seconds))
      throw new Error('Frame timestamp mismatch')
    sheet.draw(target, decoded.canvas)
    progress(++completed)
  }
  if (completed !== frames.length) throw new Error('Incomplete sheet')
  return sheet.encode(signal)
}
