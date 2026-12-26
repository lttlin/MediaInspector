import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Camera,
  ChevronDown,
  Crosshair,
  Maximize,
  Pause,
  Play,
  StepBack,
  StepForward,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { CanvasSink } from 'mediabunny'
import {
  download,
  indexAt,
  timecode,
  rulerLabel,
  type Inspection,
  type Position,
} from './analysis/model.ts'
import { spectrum } from './analysis/signal.ts'
import { decodeTime, matchesFrame } from './analysis/sheet.ts'
import { ContactSheet } from './ContactSheet.tsx'
import { useFrameComparison } from './FrameComparison.tsx'
import { useFrameMarks } from './FrameMarks.tsx'
import { Jump } from './Jump.tsx'
import { frameLimit, type JumpUnit } from './analysis/jump.ts'
import { SignalView } from './SignalView.tsx'
import { fullScreen, type ViewProps } from './Photo.tsx'

function Filmstrip({ media, onReady }: { media: Inspection; onReady: (ready: boolean) => void }) {
  const strip = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = strip.current!.getContext('2d')!
    let canceled = false
    async function render() {
      if (!media.video || !media.times) return
      const supported = await media.video.canDecode().catch(() => false)
      if (canceled) return
      onReady(supported)
      if (!supported) return
      const sink = new CanvasSink(media.video, { width: 160, height: 90, fit: 'cover' })
      const count = 12
      const times = Array.from({ length: count }, (_, i) => (media.duration * i) / count)
      let x = 0
      for await (const frame of sink.canvasesAtTimestamps(times)) {
        if (canceled) return
        if (frame) c.drawImage(frame.canvas, x, 0, 158, 90)
        x += 160
      }
    }
    void render().catch(() => {
      /* The time ruler also works without thumbnails. */
    })
    return () => {
      canceled = true
    }
  }, [media, onReady])
  return <canvas ref={strip} aria-hidden="true" width={1920} height={90} />
}

export function Player({
  media,
  url,
  t,
  notify,
  update,
}: ViewProps & { update: (position: Position) => void }) {
  const { duration, times, video } = media
  const box = useRef<HTMLDivElement>(null)
  const element = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [time, setTime] = useState(0)
  const [exact, setExact] = useState<number | null>(null)
  const [decodeMiss, setDecodeMiss] = useState(false)
  const [retry, setRetry] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [failed, setFailed] = useState(false)
  const [scrubbing, setScrubbing] = useState(false)
  const [ready, setReady] = useState(false)
  const [jump, setJump] = useState<JumpUnit>()
  const trigger = useRef<HTMLButtonElement>(null)
  const [canDecode, setCanDecode] = useState<boolean>()
  const canHear = media.groups.some(
    (g) => g.title === 'audio' && g.fields.some((f) => f.id === 'channels'),
  )
  const index = times ? indexAt(times, time) : null
  const precise = exact !== null && !playing && !scrubbing && exact === index
  const shownTime = precise ? times![exact] : time
  const mode = precise ? 'precise' : 'approximate'
  const frameNumber = precise ? exact + 1 : undefined
  const unavailable = !times || canDecode === false || decodeMiss
  const marks = useFrameMarks({
    media,
    canDecode,
    source: canvas,
    position: { mode, seconds: shownTime, frame: frameNumber },
    playing,
    unavailable,
    seek,
    t,
    notify,
  })
  const compare = useFrameComparison({
    source: canvas,
    times,
    frame: frameNumber,
    playing,
    unavailable,
    t,
    notify,
  })
  const analysis = useMemo(
    () => (media.audio ? spectrum(media.audio, time) : undefined),
    [media.audio, time],
  )
  // A report exported immediately after a step must match the visible verification state.
  useLayoutEffect(() => {
    update({
      mode,
      seconds: shownTime,
      frame: frameNumber,
      spectrum: analysis
        ? { channel: 1, window: 'Hann', samples: 4096, peakHz: analysis.frequency }
        : undefined,
    })
  }, [mode, shownTime, frameNumber, update, analysis])

  useLayoutEffect(() => {
    const node = canvas.current
    return () => {
      if (node) node.width = node.height = 0
    }
  }, [])

  // A requested time alone is never evidence of an exact frame.
  useLayoutEffect(() => {
    setDecodeMiss(false)
    if (playing || scrubbing || !video || !times || index === null) return
    let stale = false
    let frames: ReturnType<CanvasSink['canvasesAtTimestamps']> | undefined
    async function decode(track: NonNullable<typeof video>, target: number, number: number) {
      const supported = await track.canDecode()
      if (stale) return
      if (!supported) {
        setDecodeMiss(true)
        return
      }
      // Unlike a single getCanvas promise, the iterator can stop a pending decode.
      frames = new CanvasSink(track).canvasesAtTimestamps([decodeTime(target)])
      for await (const result of frames) {
        try {
          if (stale) return
          if (!result || !matchesFrame(result.timestamp, target)) {
            setDecodeMiss(true)
            return
          }
          const node = canvas.current!
          node.width = result.canvas.width
          node.height = result.canvas.height
          node.getContext('2d')!.drawImage(result.canvas, 0, 0)
          setExact(number)
          return
        } finally {
          if (result) result.canvas.width = result.canvas.height = 0
        }
      }
      if (!stale) setDecodeMiss(true)
    }
    const timer = setTimeout(() => {
      void decode(video, times[index], index)
        .catch(() => {
          if (!stale) setDecodeMiss(true)
        })
        .finally(() => {
          frames = undefined
        })
    }, 32)
    return () => {
      stale = true
      clearTimeout(timer)
      void frames?.return().catch(() => {})
    }
  }, [playing, scrubbing, video, times, index, retry])

  useEffect(() => {
    if (!playing) return
    let id = 0,
      last = -Infinity
    function tick(now = 0) {
      if (element.current && !element.current.paused && now - last >= 32) {
        last = now
        setTime(Math.min(duration, element.current.currentTime))
      }
      id = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(id)
  }, [playing, duration])

  function syncBrowserTime(el: HTMLVideoElement) {
    // The browser can constrain an unindexed seek to the first playable time.
    if (video && !times && el.paused && !el.seeking) setTime(Math.min(duration, el.currentTime))
  }
  function seek(value: number) {
    const next = Math.min(duration, Math.max(0, value))
    const el = element.current!
    el.pause()
    if (!failed) el.currentTime = next
    setPlaying(false)
    const target = times ? indexAt(times, next) : null
    if (target !== exact) setExact(null)
    // A second click on a failed bookmark has the same index but needs a fresh decode.
    if (decodeMiss && target === index) setRetry((n) => n + 1)
    setTime(next)
  }
  function openJump(unit: JumpUnit) {
    const target = frameLimit(media) ? unit : 'time'
    if (jump) box.current?.querySelector<HTMLInputElement>('#jump-' + target)?.focus()
    else setJump(target)
  }
  function closeJump() {
    setJump(undefined)
    trigger.current?.focus({ preventScroll: true })
  }
  function step(delta: number) {
    if (times && index !== null) seek(times[Math.min(times.length - 1, Math.max(0, index + delta))])
    else seek(time + delta / (media.fps ?? 30))
  }
  function toggle() {
    const el = element.current!
    if (failed) return
    if (!el.paused) {
      el.pause()
      setTime(Math.min(duration, el.currentTime))
      return
    }
    if (time >= duration - 0.001) el.currentTime = 0
    else if (precise) el.currentTime = shownTime
    setExact(null)
    void el.play().catch((e) => {
      if (element.current === el && e.name !== 'AbortError') notify('playError')
    })
  }
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if (
        e.isComposing ||
        e.defaultPrevented ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        (e.target instanceof HTMLInputElement &&
          e.target.type !== 'range' &&
          e.target.type !== 'checkbox') ||
        e.target instanceof HTMLSelectElement ||
        document.querySelector('dialog[open]')
      )
        return
      if (video && e.key.toLowerCase() === 'g') {
        e.preventDefault()
        openJump(e.shiftKey ? 'time' : 'frame')
        return
      }
      if (e.target instanceof HTMLInputElement) return
      if (video && !e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault()
        if (!e.repeat) marks.toggle()
        return
      }
      if (
        e.code === 'Space' &&
        !(
          e.target instanceof HTMLButtonElement ||
          (e.target instanceof HTMLElement && e.target.tagName === 'SUMMARY')
        )
      ) {
        e.preventDefault()
        toggle()
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        const d = e.key === 'ArrowLeft' ? -1 : 1
        if (video) step(d)
        else seek(time + d * 5)
      }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  })
  function save() {
    try {
      const source = precise ? canvas.current! : element.current!
      const frame = document.createElement('canvas')
      frame.width = source instanceof HTMLCanvasElement ? source.width : source.videoWidth
      frame.height = source instanceof HTMLCanvasElement ? source.height : source.videoHeight
      frame.getContext('2d')!.drawImage(source, 0, 0)
      frame.toBlob((blob) => {
        if (source !== canvas.current && source !== element.current) return
        if (blob)
          download(blob, 'MediaInspector-' + mode + '-' + Math.round(shownTime * 1000) + 'ms.png')
        else notify('actionError')
      })
    } catch {
      notify('actionError')
    }
  }
  const range = (
    <input
      type="range"
      aria-label={t('timeline')}
      min={0}
      max={duration}
      value={time}
      step="any"
      aria-valuetext={timecode(shownTime)}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        setScrubbing(true)
      }}
      onLostPointerCapture={() => setScrubbing(false)}
      onChange={(e) => seek(+e.target.value)}
    />
  )
  const timescale = Array.from({ length: 7 }, (_, i) => rulerLabel(duration, i / 6))
  return (
    <div className={'player ' + (video ? 'movie' : 'sound')} ref={box}>
      <div
        className="screen"
        hidden={!video}
        onClick={toggle}
        onDoubleClick={() => fullScreen(box.current, notify)}
      >
        <video
          ref={element}
          src={url}
          playsInline
          muted={muted}
          onLoadedData={(e) => {
            setReady(true)
            syncBrowserTime(e.currentTarget)
          }}
          onSeeked={(e) => syncBrowserTime(e.currentTarget)}
          onError={() => setFailed(true)}
          onPlay={(e) => {
            if (e.currentTarget.paused) return
            setPlaying(true)
            setExact(null)
          }}
          onPause={() => setPlaying(false)}
          onEnded={(e) => {
            if (e.currentTarget.ended) setTime(duration)
          }}
        />
        {video && (
          <canvas
            className="current-frame"
            hidden={!precise}
            ref={canvas}
            aria-label={t(mode)}
            role="img"
          />
        )}
        {failed && !precise && <p>{t('playError')}</p>}
        {video && compare.overlay}
      </div>
      {video && compare.readout}
      {media.audio && analysis && (
        <SignalView
          analysis={analysis}
          data={media.audio}
          t={t}
          time={time}
          duration={duration}
          seek={seek}
        />
      )}
      {media.warning && <p className="player-warning">{t(media.warning)}</p>}
      {failed && (!video || precise) && <p className="player-warning">{t('playError')}</p>}
      <div className="transport">
        <button
          className="icon play"
          title={t(playing ? 'pause' : 'play')}
          aria-label={t(playing ? 'pause' : 'play')}
          onClick={toggle}
          disabled={failed}
        >
          {playing ? <Pause /> : <Play />}
        </button>
        {video && (
          <>
            <button
              className="icon"
              aria-label={t('prev')}
              title={t('prev')}
              onClick={() => step(-1)}
              disabled={time === 0}
            >
              <StepBack />
            </button>
            <button
              className="icon"
              aria-label={t('next')}
              title={t('next')}
              onClick={() => step(1)}
              disabled={index !== null ? index === times!.length - 1 : time >= duration}
            >
              <StepForward />
            </button>
          </>
        )}
        <div className="clock">
          {timecode(shownTime)}
          <span> / {timecode(duration)}</span>
        </div>
        {video && (
          <button
            className="jump-toggle"
            ref={trigger}
            title={t('jumpKeys')}
            aria-keyshortcuts="G Shift+G"
            aria-expanded={!!jump}
            aria-controls={jump ? 'jump' : undefined}
            onClick={() => (jump ? closeJump() : openJump('frame'))}
          >
            {t('jump')} <kbd>G</kbd>
          </button>
        )}
        <label className="select end speed">
          {speed}×<ChevronDown />
          <select
            aria-label={t('speed')}
            value={speed}
            onChange={(e) => {
              const rate = +e.target.value
              setSpeed(rate)
              element.current!.playbackRate = rate
            }}
          >
            {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => (
              <option key={s} value={s}>
                {s}×
              </option>
            ))}
          </select>
        </label>
        <button
          className="icon"
          disabled={!canHear}
          aria-label={t(!canHear ? 'silent' : muted ? 'unmute' : 'mute')}
          title={t(!canHear ? 'silent' : muted ? 'unmute' : 'mute')}
          onClick={() => setMuted(!muted)}
        >
          {muted || !canHear ? <VolumeX /> : <Volume2 />}
        </button>
        <button
          className="icon"
          aria-label={t('fullscreen')}
          title={t('fullscreen')}
          onClick={() => fullScreen(box.current, notify)}
        >
          <Maximize />
        </button>
      </div>
      {video && jump && (
        <Jump media={media} initial={jump} t={t} canDecode={canDecode} close={closeJump} seek={seek} />
      )}
      <div className="timeline">
        <div className="ruler">
          {timescale.map((x, i) => (
            <span key={i}>{x}</span>
          ))}
        </div>
        <div className="track">
          {video ? <Filmstrip media={media} onReady={setCanDecode} /> : <div className="rail" />}
          {video && marks.ticks}
          <div className="playhead" style={{ left: (100 * shownTime) / duration + '%' }} />
          {range}
        </div>
      </div>
      {video ? (
        <div className="playerfoot">
          <div className="readout">
            {times && index !== null && (
              <span className="counter">
                {t('frame')} {precise ? '' : '≈'}
                {index + 1} <i>/ {times.length}</i>
              </span>
            )}
            <span className={'mode ' + mode} title={t('seekInfo')} aria-live="polite">
              <Crosshair />
              {t(mode)}
            </span>
          </div>
          <div className="captures">
            {compare.controls}
            {marks.control}
            <button className="save capture-frame" onClick={save} disabled={!precise && !ready}>
              <Camera />
              {t('capture')}
            </button>
            <ContactSheet media={media} t={t} canDecode={canDecode} />
          </div>
          {compare.note}
        </div>
      ) : (
        <div className="playerfoot">{t('signalInfo')}</div>
      )}
      {video && marks.tray}
    </div>
  )
}
