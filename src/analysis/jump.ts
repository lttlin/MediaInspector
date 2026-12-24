import { indexAt, type Inspection } from './model.ts'

type Timeline = Pick<Inspection, 'duration' | 'times' | 'fps' | 'videoStart'>
export type JumpUnit = 'frame' | 'time'

export function frameLimit({ times, duration, fps, videoStart = 0 }: Timeline) {
  if (times?.length) return times.length
  if (!fps || !Number.isFinite(fps) || fps <= 0) return
  // Exclude an estimated frame starting at the exact end.
  const count = Math.ceil((duration - videoStart) * fps - 1e-9)
  return Number.isSafeInteger(count) && count > 0 ? count : undefined
}

function parseTime(text: string) {
  // Seconds, M:SS or H:MM:SS with optional decimal milliseconds.
  if (!/^(?:\d+:(?:[0-5]\d:)?[0-5]\d|\d+)(?:[.,]\d{1,3})?$/.test(text)) return
  const [whole, fraction = ''] = text.replace(',', '.').split('.')
  const seconds = whole.split(':').reduce((total, part) => total * 60 + Number(part), 0)
  const ms = seconds * 1000 + Number(fraction.padEnd(3, '0'))
  if (Number.isSafeInteger(ms)) return ms
}

// Resolve only the requested playback position. The player separately verifies
// a decoded timestamp before displaying or exporting a precise frame number.
export function jumpTarget(unit: JumpUnit, raw: string, media: Timeline) {
  const text = raw.normalize('NFKC').trim()
  const { times, duration, fps } = media
  if (unit === 'frame') {
    const max = frameLimit(media)
    if (max === undefined) return 'jumpNoRate'
    const frame = Number(text)
    if (!/^\d+$/.test(text) || frame < 1 || frame > max) return 'jumpFrameRange'
    if (times?.length) return times[frame - 1]
    if (!fps) return 'jumpNoRate'
    return (media.videoStart ?? 0) + (frame - 1) / fps
  }

  const ms = parseTime(text)
  if (ms === undefined) return 'jumpTimeFormat'
  const end = Math.round(duration * 1000)
  if (ms > end) return 'jumpTimeRange'
  if (ms === 0) return 0
  if (ms === end) return times?.at(-1) ?? duration
  const seconds = ms / 1000
  if (!times?.length) return seconds

  const i = indexAt(times, seconds)
  // A displayed timestamp can round down, e.g. 2/24 s is shown as 00:00.083.
  // Honor that label when it identifies exactly one frame. Otherwise select
  // the frame in effect at the requested time, including long VFR intervals.
  const label = (index: number) => Math.round(times[index] * 1000)
  if (label(i) !== ms && label(i + 1) === ms && label(i + 2) !== ms) return times[i + 1]
  return times[i]
}
