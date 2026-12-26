import { useLayoutEffect, useRef, useState } from 'react'
import { FileUp, X } from 'lucide-react'
import { previewBookmarks, restoreBookmarks, type Preview } from './analysis/manifest.ts'
import type { Mark } from './analysis/marks.ts'
import { timecode } from './analysis/model.ts'
import { sheetLimit } from './analysis/sheet.ts'
import type { Key } from './i18n.ts'
import type { ViewProps } from './Photo.tsx'

type Props = Pick<ViewProps, 'media' | 't'> & {
  marks: readonly Mark[]
  close: (result?: Mark[]) => void
}

export function BookmarkImport({ media, marks, t, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const choose = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const job = useRef<AbortController | null>(null)
  const [preview, setPreview] = useState<Preview>()
  const [error, setError] = useState<Key>()
  const [reading, setReading] = useState(false)
  const [done, setDone] = useState<number>()
  const restoring = done !== undefined
  const count = preview?.additions.length ?? 0

  useLayoutEffect(() => {
    dialog.current?.showModal()
    choose.current?.focus()
    return () => job.current?.abort()
  }, [])

  function dismiss(result?: Mark[]) {
    job.current?.abort()
    dialog.current?.close()
    close(result)
  }

  async function load(file: File) {
    if (restoring) return
    job.current?.abort()
    const task = (job.current = new AbortController())
    setReading(true)
    setPreview(undefined)
    setError(undefined)
    try {
      const next = await previewBookmarks(file, media, marks, task.signal)
      if (task.signal.aborted) return
      if (typeof next === 'string') setError(next)
      else setPreview(next)
    } catch {
      if (!task.signal.aborted) setError('manifestInvalid')
    } finally {
      if (!task.signal.aborted && job.current === task) {
        job.current = null
        setReading(false)
      }
    }
  }

  async function confirm() {
    if (!preview || !count || preview.current !== marks || !media.video || job.current) return
    const task = (job.current = new AbortController())
    setError(undefined)
    setDone(0)
    cancel.current?.focus()
    try {
      const next = await restoreBookmarks(media.video, preview, task.signal, setDone)
      if (!task.signal.aborted && dialog.current?.open) dismiss(next)
    } catch {
      if (!task.signal.aborted) {
        setError('manifestDecode')
        setDone(undefined)
      }
    } finally {
      if (job.current === task) job.current = null
    }
  }

  function status() {
    if (reading) return t('manifestReading')
    if (restoring)
      return t('manifestProgress').replace('{done}', String(done)).replace('{count}', String(count))
    if (!preview) return
    if (!count) return t('manifestDuplicate')
    return t('manifestSummary')
      .replace('{count}', String(count))
      .replace('{total}', String(marks.length + count))
      .replace('{limit}', String(sheetLimit))
  }

  return (
    <dialog
      ref={dialog}
      className="manifest-dialog"
      aria-labelledby="manifest-title"
      aria-describedby="manifest-hint"
      onCancel={(e) => {
        // The nested file picker can also emit a bubbling cancel event.
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        dismiss()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss()
      }}
    >
      <div className="dialog-content">
        <div className="row">
          <h2 id="manifest-title">{t('manifestTitle')}</h2>
          <button className="icon" aria-label={t('close')} onClick={() => dismiss()}>
            <X />
          </button>
        </div>
        <p id="manifest-hint">{t('manifestHint')}</p>
        <button
          ref={choose}
          className="manifest-choose"
          disabled={restoring}
          onClick={() => input.current?.click()}
        >
          <FileUp />
          {t('manifestChoose')}
        </button>
        <input
          ref={input}
          hidden
          id="manifest-file"
          type="file"
          accept=".json,application/json"
          aria-label={t('manifestChoose')}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (file) void load(file)
          }}
        />
        <p className="manifest-status" role="status">
          {status()}
        </p>
        {preview && (
          <ol className="manifest-preview" aria-label={t('marks')} tabIndex={0}>
            {preview.entries.map(({ frame, seconds, existing }) => (
              <li key={frame} data-frame={frame} data-existing={existing}>
                <b>#{frame}</b>
                <span>{timecode(seconds)}</span>
                <span>{t(existing ? 'manifestExisting' : 'manifestNew')}</span>
              </li>
            ))}
          </ol>
        )}
        {error && <p role="alert">{t(error)}</p>}
        <div className="marks-actions">
          <button ref={cancel} className="manifest-cancel" onClick={() => dismiss()}>
            {t('marksCancel')}
          </button>
          <button className="primary manifest-confirm" onClick={confirm} disabled={!count || restoring}>
            {t('manifestConfirm')}
          </button>
        </div>
      </div>
    </dialog>
  )
}
