import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Download, Grid2X2, X } from 'lucide-react'
import { download, parseFrameNumber, timecode, type Inspection } from './analysis/model.ts'
import { contactSheet, sheetPlan } from './analysis/sheet.ts'
import type { Translate } from './i18n.ts'

type Props = {
  media: Inspection
  t: Translate
  canDecode: boolean | undefined
}

export function ContactSheet({ media, t, canDecode }: Props) {
  const { times, video } = media
  const max = times?.length ?? 0
  const dialog = useRef<HTMLDialogElement>(null)
  const startInput = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [start, setStart] = useState('1')
  const [end, setEnd] = useState(String(max))
  const [failed, setFailed] = useState(false)
  const [completed, setCompleted] = useState<number | null>(null)
  const job = useRef<AbortController | null>(null)
  useLayoutEffect(() => () => job.current?.abort(), [media])
  useLayoutEffect(() => {
    if (open) {
      dialog.current?.showModal()
      startInput.current?.select()
    }
  }, [open])

  const first = parseFrameNumber(start, max)
  const last = parseFrameNumber(end, max)
  const reversed = first !== undefined && last !== undefined && first > last
  const plan = useMemo(() => {
    if (!times || !first || !last || first > last) return
    try {
      return sheetPlan(times, media.width, media.height, { first, last })
    } catch {
      // An unusable index or invalid picture dimensions must also block the preview.
      return
    }
  }, [times, media.width, media.height, first, last])

  const unavailable = !max || canDecode === false || (!!first && !!last && !reversed && !plan)
  const busy = completed !== null
  const label = t(busy ? 'cancelSheet' : 'sheet')
  function openOrCancel(button: HTMLButtonElement) {
    if (job.current) {
      job.current.abort()
      job.current = null
      setCompleted(null)
      return
    }
    // WebKit mouse clicks need not focus buttons. Let showModal remember the opener.
    button.focus({ preventScroll: true })
    setOpen(true)
  }

  async function save() {
    if (job.current || !plan || !canDecode || !video) return
    // Export the very same list shown in the dialog, without seeking the player.
    const task = (job.current = new AbortController())
    dialog.current?.close()
    setFailed(false)
    setCompleted(0)
    try {
      const png = await contactSheet(video, plan, task.signal, setCompleted)
      if (!task.signal.aborted) download(png, 'MediaInspector.contact-sheet.png')
    } catch {
      if (!task.signal.aborted) setFailed(true)
    } finally {
      if (job.current === task) {
        job.current = null
        setCompleted(null)
      }
    }
  }

  return (
    <>
      <button
        className="save sheet-toggle"
        aria-label={label}
        aria-haspopup={busy ? undefined : 'dialog'}
        aria-describedby={unavailable || failed ? 'sheet-note' : undefined}
        title={unavailable ? t('sheetUnavailable') : label}
        onClick={(e) => openOrCancel(e.currentTarget)}
        disabled={!canDecode || unavailable}
      >
        {busy ? <X /> : <Grid2X2 />}
        {busy && plan ? completed + ' / ' + plan.frames.length : label}
      </button>
      {(unavailable || failed) && (
        <p id="sheet-note" role="status">
          {t(unavailable ? 'sheetUnavailable' : 'sheetError')}
        </p>
      )}
      {open && (
        <dialog
          className="sheet-dialog"
          ref={dialog}
          aria-labelledby="sheet-title"
          aria-describedby="sheet-hint"
          onClose={() => setOpen(false)}
          onClick={(e) => {
            if (e.target === e.currentTarget) e.currentTarget.close()
          }}
        >
          <form
            className="dialog-content"
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <div className="row">
              <h2 id="sheet-title">{t('sheet')}</h2>
              <button
                className="icon"
                type="button"
                aria-label={t('close')}
                onClick={() => dialog.current?.close()}
              >
                <X />
              </button>
            </div>
            <p id="sheet-hint">{t('sheetHint').replace('{max}', String(max))}</p>
            <div className="sheet-fields">
              <label>
                {t('sheetStart')}
                <input
                  ref={startInput}
                  id="sheet-start"
                  inputMode="numeric"
                  autoComplete="off"
                  value={start}
                  aria-invalid={!first || reversed}
                  aria-describedby={!first || reversed ? 'sheet-error' : 'sheet-hint'}
                  onChange={(e) => setStart(e.target.value)}
                />
              </label>
              <label>
                {t('sheetEnd')}
                <input
                  id="sheet-end"
                  inputMode="numeric"
                  autoComplete="off"
                  value={end}
                  aria-invalid={!last || reversed}
                  aria-describedby={!last || reversed ? 'sheet-error' : 'sheet-hint'}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </label>
            </div>
            {plan ? (
              <div className="sheet-preview">
                <h3 id="sheet-count" aria-live="polite">
                  {t('sheetFrames')} · {plan.frames.length}
                </h3>
                <ol aria-labelledby="sheet-count">
                  {plan.frames.map(({ index, seconds }) => (
                    <li key={index}>
                      <b>#{index + 1}</b> {timecode(seconds)}
                    </li>
                  ))}
                </ol>
              </div>
            ) : (
              <p id="sheet-error" role="alert">
                {t(reversed ? 'sheetOrder' : 'jumpFrameRange').replace('{max}', String(max))}
              </p>
            )}
            <div className="row sheet-actions">
              <button
                type="button"
                onClick={() => {
                  setStart('1')
                  setEnd(String(max))
                }}
              >
                {t('sheetFull')}
              </button>
              <button className="primary" type="submit" disabled={!plan || busy}>
                <Download />
                {t('sheetDownload')}
              </button>
            </div>
          </form>
        </dialog>
      )}
    </>
  )
}
