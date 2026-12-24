import { useEffect, useRef, useState } from 'react'
import { Maximize, Minus, Plus, Scan } from 'lucide-react'
import type { Key, Translate } from './i18n.ts'
import type { Inspection } from './analysis/model.ts'

export type ViewProps = { t: Translate; media: Inspection; url: string; notify: (key: Key) => void }
export function fullScreen(node: HTMLElement | null, notify: ViewProps['notify']) {
  if (!document.fullscreenEnabled || !node) {
    notify('actionError')
    return
  }
  const toggle = document.fullscreenElement ? document.exitFullscreen() : node.requestFullscreen()
  toggle.catch(() => notify('actionError'))
}
export function Photo({ t, media, url, notify }: ViewProps) {
  const box = useRef<HTMLDivElement>(null),
    viewport = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 1, h: 1 })
  const [zoom, setZoom] = useState<number | null>(null)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const drag = useRef<{ dx: number; dy: number } | null>(null)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setSize({ w: entry.contentRect.width, h: entry.contentRect.height }),
    )
    observer.observe(viewport.current!)
    return () => observer.disconnect()
  }, [])
  const fit = Math.min(size.w / media.width, size.h / media.height)
  const scale = zoom ?? fit
  function clamp(x: number, y: number, s = scale) {
    const limX = Math.max(0, (media.width * s - size.w) / 2),
      limY = Math.max(0, (media.height * s - size.h) / 2)
    return { x: Math.min(limX, Math.max(-limX, x)), y: Math.min(limY, Math.max(-limY, y)) }
  }
  function change(next: number | null, x = 0, y = 0) {
    const factor = next === null ? fit : Math.max(Math.min(fit, 0.1), Math.min(Math.max(16, fit), next))
    setOffset(
      clamp(x - ((x - offset.x) * factor) / scale, y - ((y - offset.y) * factor) / scale, factor),
    )
    setZoom(next === null ? null : factor)
  }
  useEffect(() => {
    const el = viewport.current!
    function wheel(e: WheelEvent) {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      change(
        scale * (e.deltaY > 0 ? 0.82 : 1.22),
        e.clientX - rect.x - size.w / 2,
        e.clientY - rect.y - size.h / 2,
      )
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  })
  const { x, y } = clamp(offset.x, offset.y)
  return (
    <div className="player photo" ref={box}>
      <div
        className="viewport"
        ref={viewport}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { dx: e.clientX - x, dy: e.clientY - y }
        }}
        onPointerMove={(e) => {
          if (drag.current) setOffset(clamp(e.clientX - drag.current.dx, e.clientY - drag.current.dy))
        }}
        onLostPointerCapture={() => (drag.current = null)}
        onDoubleClick={() => change(zoom === null ? Math.max(1, fit * 2) : null)}
      >
        <img
          src={url}
          alt={media.file.name}
          draggable={false}
          style={{
            width: media.width * scale,
            height: media.height * scale,
            transform: 'translate(' + x + 'px,' + y + 'px)',
            imageRendering: scale > 2 ? 'pixelated' : 'auto',
          }}
        />
      </div>
      <div className="transport">
        <button
          className="icon"
          aria-label={t('zoomOut')}
          title={t('zoomOut')}
          onClick={() => change(scale / 1.5)}
        >
          <Minus />
        </button>
        <output className="scale">{Math.round(scale * 100)}%</output>
        <button
          className="icon"
          aria-label={t('zoomIn')}
          title={t('zoomIn')}
          onClick={() => change(scale * 1.5)}
        >
          <Plus />
        </button>
        <button title={t('actual')} aria-label={t('actual')} onClick={() => change(1)}>
          1:1
        </button>
        <button onClick={() => change(null)}>
          <Scan />
          {t('fit')}
        </button>
        <button
          className="icon end"
          aria-label={t('fullscreen')}
          title={t('fullscreen')}
          onClick={() => fullScreen(box.current, notify)}
        >
          <Maximize />
        </button>
      </div>
      <div className="playerfoot">{t('pan')}</div>
    </div>
  )
}
