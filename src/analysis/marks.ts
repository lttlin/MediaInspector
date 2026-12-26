import type { Inspection, Position } from './model.ts'
import { createSheet, selectedPlan, sheetLimit, tileSize } from './sheet.ts'

type VideoSize = Pick<Inspection, 'width' | 'height'>
export type Mark = { frame: number; seconds: number; pixels: ImageData }

// A requested time or a frame estimate must never be enough to create a bookmark.
export function markAction(
  marks: readonly Mark[],
  times: number[] | undefined,
  position: Position,
  playing: boolean,
  unavailable: boolean,
) {
  if (!times?.length || unavailable) return 'markUnavailable'
  if (playing) return 'markPause'
  const { frame, seconds, mode } = position
  if (mode !== 'precise' || frame === undefined) return 'compareWaiting'
  if (!Number.isInteger(frame) || !Number.isFinite(seconds) || times[frame - 1] !== seconds)
    return 'markUnavailable'
  if (marks.some((mark) => mark.frame === frame)) return { type: 'remove', frame } as const
  if (marks.length >= sheetLimit) return 'marksFull'
  return { type: 'add', frame, seconds } as const
}

export function toggleMark(
  marks: Mark[],
  action: ReturnType<typeof markAction>,
  capture: () => ImageData,
) {
  if (typeof action === 'string') return marks
  if (action.type === 'remove') return marks.filter((mark) => mark.frame !== action.frame)
  const { frame, seconds } = action
  return [...marks, { frame, seconds, pixels: capture() }].sort((a, b) => a.frame - b.frame)
}

// Snapshot the verified canvas, never the video element or the comparison overlay.
// Keep just one sheet-sized bitmap per mark, even for a high-resolution source.
export function captureTile(source: HTMLCanvasElement | OffscreenCanvas, size: VideoSize) {
  if (!source.width || !source.height) throw new Error('Empty frame')
  const { w, h } = tileSize(size.width, size.height)
  const tile = document.createElement('canvas')
  tile.width = w
  tile.height = h
  try {
    const ctx = tile.getContext('2d')!
    ctx.fillStyle = '#16171b'
    ctx.fillRect(0, 0, w, h)
    const fit = Math.min(w / source.width, h / source.height)
    const width = source.width * fit
    const height = source.height * fit
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source, (w - width) / 2, (h - height) / 2, width, height)
    return ctx.getImageData(0, 0, w, h)
  } finally {
    tile.width = tile.height = 0
  }
}

export async function markedSheet(
  media: VideoSize & Pick<Inspection, 'times'>,
  marks: readonly Mark[],
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  const plan = selectedPlan(
    media.times ?? [],
    media.width,
    media.height,
    marks.map((m) => m.frame),
  )
  if (
    marks.some(
      ({ seconds, pixels }, i) =>
        seconds !== plan.frames[i].seconds || pixels.width !== plan.w || pixels.height !== plan.h,
    )
  )
    throw new RangeError('Inconsistent bookmark')
  const sheet = createSheet(plan)
  plan.frames.forEach((target, i) => sheet.draw(target, marks[i].pixels))
  return sheet.encode(signal)
}
