import { timecode } from './model.ts'

// Both frame numbers are one-based. Subtract indexed times before rounding,
// since even adjacent frames can have very different durations.
export function frameDelta(times: number[], a: number, b: number) {
  const distance = b - a
  const micros = Math.round((times[b - 1] - times[a - 1]) * 1_000_000)
  const sign = distance < 0 ? '−' : distance > 0 ? '+' : ''
  const duration = Math.abs(micros)
  return {
    frames: sign + Math.abs(distance),
    elapsed:
      sign + (duration > 0 && duration < 1000 ? duration + ' µs' : timecode(duration / 1_000_000)),
  }
}
