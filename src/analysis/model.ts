import type { Key } from '../i18n.ts'
import type { Input, InputVideoTrack } from 'mediabunny'
import type { AudioDataSet } from './signal.ts'

export type Kind = 'image' | 'video' | 'audio'
export type Status = 'measured' | 'inferred' | 'unavailable'
export type Field = { id: Key; value: string | number | null; unit?: string; status: Status }
export type Block = { title: Key; fields: Field[] }
export type Inspection = {
  file: File
  kind: Kind
  sample: boolean
  groups: Block[]
  metadata: Field[]
  duration: number
  width: number
  height: number
  video?: InputVideoTrack
  input?: Input
  times?: number[]
  videoStart?: number
  fps?: number
  audio?: AudioDataSet
  warning?: Key
}
export function field(id: Key, value?: string | number | null, unit?: string, inferred = false): Field {
  const valid = typeof value === 'number' ? Number.isFinite(value) : !!value?.trim()
  return {
    id,
    value: valid ? value! : null,
    unit,
    status: !valid ? 'unavailable' : inferred ? 'inferred' : 'measured',
  }
}
export function timecode(seconds: number, ms = true) {
  const n = Math.max(0, Math.round(seconds * 1000))
  const pad = (x: number) => String(Math.floor(x)).padStart(2, '0')
  return (
    (n >= 3600000 ? pad(n / 3600000) + ':' : '') +
    pad((n / 60000) % 60) +
    ':' +
    pad((n / 1000) % 60) +
    (ms ? '.' + String(n % 1000).padStart(3, '0') : '')
  )
}
export function rulerLabel(duration: number, fraction: number) {
  const time = duration * fraction
  if (duration < 6) return time.toFixed(duration < 0.1 ? 3 : 2) + 's'
  return timecode(Math.round(time), false)
}
export function display(field: Field, lang: string) {
  const { value, unit } = field
  if (typeof value !== 'number') return value ?? '—'
  const number = (v: number, d = 2) => v.toLocaleString(lang, { maximumFractionDigits: d })
  if (field.id === 'exposure' && value > 0 && value < 1) return '1/' + number(1 / value)
  if (unit === 's') return timecode(value)
  if (unit === 'B') {
    const i = Math.min(4, Math.max(0, Math.floor(Math.log10(value || 1) / 3)))
    return number(value / 1000 ** i) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][i]
  }
  if (unit === 'bit/s')
    return value >= 1e6 ? number(value / 1e6) + ' Mbps' : number(value / 1000) + ' kbps'
  return number(value) + (unit ? (unit === '°' ? '' : ' ') + unit : '')
}
export function parseFrameNumber(raw: string, max: number) {
  const text = raw.normalize('NFKC').trim()
  const n = Number(text)
  if (/^\d+$/.test(text) && n >= 1 && n <= max) return n
}
export function indexAt(times: number[], t: number) {
  let lo = 0,
    hi = times.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (times[mid] <= t + 1e-6) lo = mid + 1
    else hi = mid
  }
  return Math.max(0, lo - 1)
}
export type Position = {
  seconds: number
  mode: 'precise' | 'approximate'
  frame?: number
  spectrum?: { channel: 1; window: 'Hann'; samples: 4096; peakHz: number | null }
}
export function report(media: Inspection, position?: Position, interpretation?: string, redact = true) {
  const { kind, sample, groups, metadata, warning } = media
  return JSON.stringify(
    {
      schema: 'MediaInspector/1',
      kind,
      sample,
      groups: redact
        ? groups.map((group) => ({
            ...group,
            fields: group.fields.filter((f) => f.id !== 'name'),
          }))
        : groups,
      metadata: redact ? [] : metadata,
      redacted: redact || undefined,
      warning,
      position,
      interpretation:
        interpretation ??
        'Measured values come from file bytes, declared tags or decoded samples. Inferred values are estimates. Unavailable values are null. Metadata cannot establish authenticity.',
    },
    null,
    2,
  )
}
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
