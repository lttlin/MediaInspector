import { useEffect, useRef, useState } from 'react'
import { spectrum, type AudioDataSet } from './analysis/signal.ts'
import type { Translate } from './i18n.ts'
import { rulerLabel, timecode } from './analysis/model.ts'

function Plot({ values, label, progress }: { values: Float32Array; label: string; progress?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!,
      ctx = canvas.getContext('2d')!
    const w = canvas.width,
      h = canvas.height
    const wave = progress !== undefined
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = '#34363b'
    for (let i = 0; i <= 4; i++) ctx.fillRect(0, (i * h) / 4, w, 1)
    for (let i = 0; i < 10; i++) ctx.fillRect((i * w) / 10, 0, 1, h)
    const count = wave ? 409 : 260
    for (let i = 0; i < count; i++) {
      const a = Math.floor((i * values.length) / count),
        b = Math.floor(((i + 1) * values.length) / count)
      const value = Math.max(...values.subarray(a, b))
      const height = Math.max(2, Math.min(1, wave ? value : 1 + value / 100) * h)
      ctx.fillStyle = wave && i / count > progress ? '#9ca4b3' : '#ff794c'
      ctx.fillRect((i * w) / count, wave ? (h - height) / 2 : h - height, w / count - 1.5, height)
    }
    if (wave) {
      ctx.fillStyle = '#ffe4cf'
      ctx.fillRect(progress * w, 0, 3, h)
    }
  }, [values, progress])
  return <canvas ref={ref} role="img" aria-label={label} width={1400} height={320} />
}
export function SignalView({
  data,
  t,
  time,
  duration,
  seek,
  analysis,
}: {
  analysis: ReturnType<typeof spectrum>
  data: AudioDataSet
  t: Translate
  time: number
  duration: number
  seek: (x: number) => void
}) {
  const { db, frequency } = analysis
  const [bin, setBin] = useState<number | null>(null)
  function probe(event: React.PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const i = Math.floor(((event.clientX - rect.left) / rect.width) * db.length)
    setBin(Math.min(db.length - 1, Math.max(0, i)))
  }
  return (
    <div className="signal">
      <div className="row">
        <h3>{t('waveform')}</h3>
        <small>{t('channelOne')}</small>
      </div>
      <div className="wave">
        <Plot label={t('waveform')} values={data.envelope} progress={time / duration} />
        <input
          type="range"
          min={0}
          max={duration}
          step="any"
          value={time}
          aria-label={t('waveform')}
          aria-valuetext={timecode(time)}
          onChange={(e) => seek(+e.target.value)}
        />
      </div>
      <div className="row axis">
        <span>{rulerLabel(duration, 0)}</span>
        <span>{rulerLabel(duration, 1)}</span>
      </div>
      <div className="row">
        <h3>{t('spectrum')}</h3>
        <small>
          {t('peakFrequency')} · {frequency === null ? '—' : Math.round(frequency) + ' Hz'}
        </small>
      </div>
      <div
        className="probe"
        onPointerMove={probe}
        onPointerDown={probe}
        onPointerLeave={() => setBin(null)}
      >
        <Plot label={t('spectrum')} values={db} />
        {bin !== null && (
          <>
            <div className="probe-line" style={{ left: (bin * 100) / db.length + '%' }} />
            <output
              style={{ left: 'clamp(0px,calc(' + (bin * 100) / db.length + '% - 86px),100% - 178px)' }}
            >
              {((bin * data.rate) / 4096).toFixed(1)} Hz ·{' '}
              {db[bin] <= -100 ? '≤ −100' : db[bin].toFixed(1)} dBFS
            </output>
          </>
        )}
      </div>
      <div className="row axis">
        <span>0 Hz</span>
        <span>−100 … 0 dBFS</span>
        <span>{data.rate / 2000} kHz</span>
      </div>
    </div>
  )
}
