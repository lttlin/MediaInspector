import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Bookmark, ChevronDown, Download, FileDown, FileUp, X } from 'lucide-react'
import { BookmarkImport } from './BookmarkImport.tsx'
import { bookmarkFile } from './analysis/manifest.ts'
import { download, timecode, type Position } from './analysis/model.ts'
import { captureTile, markAction, markedSheet, toggleMark, type Mark } from './analysis/marks.ts'
import { sheetLimit } from './analysis/sheet.ts'
import type { ViewProps } from './Photo.tsx'

type Props = Pick<ViewProps, 'media' | 't' | 'notify'> & {
  canDecode: boolean | undefined
  source: RefObject<HTMLCanvasElement | null>
  position: Position
  playing: boolean
  unavailable: boolean
  seek: (seconds: number) => void
}

function Thumbnail({ pixels }: { pixels: ImageData }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const node = canvas.current!
    node.width = pixels.width
    node.height = pixels.height
    node.getContext('2d')?.putImageData(pixels, 0, 0)
    return () => {
      node.width = node.height = 0
    }
  }, [pixels])
  return <canvas ref={canvas} aria-hidden="true" />
}

export function useFrameMarks({
  media,
  canDecode,
  source,
  position,
  playing,
  unavailable,
  seek,
  t,
  notify,
}: Props) {
  const [marks, setMarks] = useState<Mark[]>([])
  const [expanded, setExpanded] = useState(true)
  const [importing, setImporting] = useState(false)
  const importButton = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const job = useRef<AbortController | null>(null)
  const action = markAction(marks, media.times, position, playing, unavailable)
  const blocked = typeof action === 'string'
  const marked = !blocked && action.type === 'remove'

  useLayoutEffect(() => () => job.current?.abort(), [media])

  // Don't scroll a focused thumbnail out of view when another mark is removed.
  useLayoutEffect(() => {
    const strip = list.current
    if (!strip || !expanded) return
    const active = strip.contains(document.activeElement)
      ? document.activeElement?.closest('li')
      : strip.querySelector('[aria-current="true"]')
    if (!active) return
    const bounds = strip.getBoundingClientRect()
    const item = active.getBoundingClientRect()
    if (item.left < bounds.left) strip.scrollLeft += item.left - bounds.left - 6
    else if (item.right > bounds.right) strip.scrollLeft += item.right - bounds.right + 6
  }, [marks, expanded, position.frame])

  function cancel() {
    job.current?.abort()
    job.current = null
    setBusy(false)
  }

  function change(next: Mark[]) {
    // A PNG that still contains a removed frame must not be offered for download.
    cancel()
    setImporting(false)
    if (!marks.length) setExpanded(true)
    if (list.current?.contains(document.activeElement)) {
      const current = document.activeElement?.closest('li')
      const neighbor = current?.nextElementSibling ?? current?.previousElementSibling
      if (current && !next.some((m) => String(m.frame) === current.dataset.frame))
        neighbor?.querySelector<HTMLButtonElement>('.mark-jump')?.focus()
    }
    if (!next.length) trigger.current?.focus()
    setMarks(next)
  }

  function saveList() {
    try {
      download(bookmarkFile(media, marks), 'MediaInspector.bookmarks.json')
    } catch {
      notify('actionError')
    }
  }

  function finishImport(result?: Mark[]) {
    importButton.current?.focus({ preventScroll: true })
    if (!result) return setImporting(false)
    change(result)
    setExpanded(true)
    notify('manifestSuccess')
  }

  function toggle() {
    if (blocked) {
      if (action !== 'compareWaiting') notify(action)
      return
    }
    const canvas = source.current
    if (!canvas || canvas.hidden) return
    try {
      change(toggleMark(marks, action, () => captureTile(canvas, media)))
    } catch {
      notify('markFailed')
    }
  }

  async function save() {
    if (job.current) return cancel()
    const task = (job.current = new AbortController())
    setBusy(true)
    try {
      const png = await markedSheet(media, marks, task.signal)
      if (!task.signal.aborted) download(png, 'MediaInspector.bookmarks.png')
    } catch {
      if (!task.signal.aborted) notify('marksError')
    } finally {
      if (job.current === task) {
        job.current = null
        setBusy(false)
      }
    }
  }

  const description = blocked
    ? t(action)
    : marked
      ? t('markRemove').replace('{frame}', String(action.frame))
      : t('marksHelp')
  const control = (
    <button
      className="save mark-toggle"
      ref={trigger}
      onClick={toggle}
      aria-pressed={marked}
      aria-disabled={blocked}
      aria-keyshortcuts="M"
      title={blocked || marked ? description : t('markFrame') + ' (M)'}
      aria-description={description}
    >
      <Bookmark />
      {t('markFrame')}
      <kbd>M</kbd>
    </button>
  )
  const ticks = marks.map(({ frame, seconds }) => (
    <span
      className="mark-tick"
      key={frame}
      aria-hidden="true"
      style={{ left: (seconds / media.duration) * 100 + '%' }}
    />
  ))

  const empty = !marks.length
  const tray = (!empty || (media.times && canDecode !== false)) && (
    <section className={empty ? 'marks marks-empty' : 'marks'} aria-label={t('marks')}>
      <div className="marks-header">
        {empty ? (
          <span className="marks-label">
            <Bookmark />
            {t('marks')}
          </span>
        ) : (
          <button
            className="marks-fold"
            aria-expanded={expanded}
            aria-controls="mark-list"
            onClick={() => setExpanded(!expanded)}
          >
            <ChevronDown />
            {t('marks')}
            <span aria-live="polite">
              {marks.length} / {sheetLimit}
            </span>
          </button>
        )}
        <div className="marks-actions">
          {!empty && (
            <button
              className="marks-clear"
              onClick={(e) => {
                e.currentTarget.focus({ preventScroll: true })
                dialog.current?.showModal()
              }}
            >
              {t('marksClear')}
            </button>
          )}
          <button
            ref={importButton}
            className="marks-import"
            aria-haspopup="dialog"
            disabled={!canDecode}
            onClick={() => setImporting(true)}
          >
            <FileUp />
            {t('manifestImport')}
          </button>
          {!empty && (
            <>
              <button
                className="marks-json"
                onClick={saveList}
                title={t('manifestPrivacy')}
                aria-description={t('manifestPrivacy')}
              >
                <FileDown />
                {t('manifestExport')}
              </button>
              <button className="marks-export" onClick={save}>
                {busy ? <X /> : <Download />}
                {t(busy ? 'marksCancelExport' : 'marksExport')}
              </button>
            </>
          )}
        </div>
      </div>
      <ol id="mark-list" hidden={empty || !expanded} ref={list}>
        {expanded &&
          marks.map(({ frame, seconds, pixels }) => {
            const clock = timecode(seconds)
            const jump = t('markJump').replace('{frame}', String(frame)).replace('{time}', clock)
            const remove = t('markRemove').replace('{frame}', String(frame))
            return (
              <li key={frame} data-frame={frame}>
                <button
                  className="mark-jump"
                  aria-label={jump}
                  title={jump}
                  aria-current={frame === position.frame ? 'true' : undefined}
                  onClick={() => seek(seconds)}
                >
                  <Thumbnail pixels={pixels} />
                  <span>#{frame}</span> {clock}
                </button>
                <button
                  className="mark-remove"
                  title={remove}
                  aria-label={remove}
                  onClick={() => change(marks.filter((m) => m.frame !== frame))}
                >
                  <X />
                </button>
              </li>
            )
          })}
      </ol>
      {!empty && unavailable && <p role="status">{t('marksRetry')}</p>}
      {marks.length === sheetLimit && <p role="status">{t('marksFull')}</p>}
      <dialog
        ref={dialog}
        className="marks-dialog"
        aria-labelledby="marks-question"
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close()
        }}
      >
        <div className="dialog-content">
          <h2 id="marks-question">{t('marksQuestion')}</h2>
          <div className="marks-actions">
            <button className="marks-cancel" onClick={() => dialog.current?.close()}>
              {t('marksCancel')}
            </button>
            <button
              className="primary marks-confirm"
              onClick={() => {
                dialog.current?.close()
                change([])
              }}
            >
              {t('marksClear')}
            </button>
          </div>
        </div>
      </dialog>
      {importing && <BookmarkImport media={media} marks={marks} close={finishImport} t={t} />}
    </section>
  )
  return { control, ticks, tray, toggle }
}
