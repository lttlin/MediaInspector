import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { ChevronsLeftRight, Columns2, Replace, X } from 'lucide-react'
import { timecode } from './analysis/model.ts'
import { frameDelta } from './analysis/comparison.ts'
import type { ViewProps } from './Photo.tsx'

type Props = Pick<ViewProps, 't' | 'notify'> & {
  source: RefObject<HTMLCanvasElement | null>
  times?: number[]
  frame?: number
  playing: boolean
  unavailable: boolean
}

function release(canvas: HTMLCanvasElement) {
  canvas.width = canvas.height = 0
}

export function useFrameComparison({ source, times, frame, playing, unavailable, t, notify }: Props) {
  const layer = useRef<HTMLCanvasElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const divider = useRef<HTMLInputElement>(null)
  const [reference, setReference] = useState<number>()
  const [split, setSplit] = useState(50)
  const focusDivider = useRef(false)
  const visible = reference !== undefined && frame !== undefined

  useLayoutEffect(() => {
    const canvas = layer.current
    return () => {
      if (canvas) release(canvas)
    }
  }, [])
  useLayoutEffect(() => {
    if (focusDivider.current && visible) divider.current?.focus({ preventScroll: true })
    focusDivider.current = false
  }, [visible, reference])

  function pin(keyboard: boolean) {
    const a = layer.current
    const b = source.current
    if (!a || !b || !frame) return
    try {
      // A owns a separate pixel buffer. No extra seek, encoder or object URL.
      a.width = b.width
      a.height = b.height
      a.getContext('2d')!.drawImage(b, 0, 0)
      focusDivider.current = keyboard && !visible
      setReference(frame)
      if (keyboard && visible) divider.current?.focus({ preventScroll: true })
    } catch {
      release(a)
      setReference(undefined)
      notify('actionError')
    }
  }
  function clear() {
    if (layer.current) release(layer.current)
    setReference(undefined)
    setSplit(50)
    trigger.current?.focus({ preventScroll: true })
  }

  const hint = playing
    ? 'comparePlaying'
    : unavailable
      ? reference
        ? 'compareMiss'
        : 'compareUnavailable'
      : !frame
        ? 'compareWaiting'
        : 'compareHelp'
  const delta = visible ? frameDelta(times!, reference, frame) : undefined
  function reading(side: 'A' | 'B', number: number) {
    return (
      <div className={'compare-' + side.toLowerCase()}>
        <div>
          <b>{side}</b>
          <span className="compare-label">{t(side === 'A' ? 'reference' : 'current')}</span>
          <strong>#{number}</strong>
        </div>
        <span>{timecode(times![number - 1])}</span>
      </div>
    )
  }

  const overlay = (
    <div
      className="compare-overlay"
      hidden={!visible}
      style={{ '--split': split + '%' } as CSSProperties}
    >
      <canvas className="reference-frame" ref={layer} width={0} height={0} aria-hidden="true" />
      <input
        id="compare-split"
        ref={divider}
        type="range"
        min={0}
        max={100}
        step={1}
        value={split}
        aria-label={t('compareSplit')}
        aria-valuetext={'A ' + split + '% · B ' + (100 - split) + '%'}
        aria-description={t('compareHelp')}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onChange={(e) => setSplit(+e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') trigger.current?.focus({ preventScroll: true })
        }}
      />
      <span className="compare-line" aria-hidden="true" />
      <span className="compare-grip" aria-hidden="true">
        <ChevronsLeftRight />
      </span>
      {visible && frame === reference && <span className="compare-guide">{t('compareNext')}</span>}
    </div>
  )
  const readout = reference !== undefined && (
    <div className="compare-readout" role="group" aria-label={t('compare')} aria-live="polite">
      {reading('A', reference)}
      {visible && delta ? (
        <>
          <div className="compare-delta" title={t('compareDelta')}>
            <div>
              <span className="sr">{t('compareDelta')}</span>B − A <strong>{delta.frames}</strong>
            </div>
            <span>{delta.elapsed}</span>
          </div>
          {reading('B', frame)}
        </>
      ) : (
        <span className="compare-message">{t(hint)}</span>
      )}
    </div>
  )
  const controls = (
    <>
      <button
        className="save compare-set"
        ref={trigger}
        title={t(hint)}
        aria-description={t(hint)}
        aria-disabled={!frame}
        onClick={(e) => pin(e.detail === 0)}
      >
        {reference ? <Replace /> : <Columns2 />}
        {t(reference ? 'compareReplace' : 'compare')}
      </button>
      {reference && (
        <button
          className="compare-clear icon"
          aria-label={t('compareClear')}
          title={t('compareClear')}
          onClick={clear}
        >
          <X />
        </button>
      )}
    </>
  )
  const note = !reference && unavailable && <p className="compare-note">{t('compareUnavailable')}</p>
  return { overlay, readout, controls, note }
}
