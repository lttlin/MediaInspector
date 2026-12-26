import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  CircleHelp,
  Download,
  FileAudio,
  FileImage,
  FileVideo,
  FolderOpen,
  Globe,
  Image,
  LoaderCircle,
  ShieldCheck,
  UploadCloud,
  Video,
  X,
  FileWarning,
} from 'lucide-react'
import {
  browserLanguage,
  initialPreference,
  languageNames,
  preference,
  translator,
  type Key,
  type Lang,
  type Translate,
} from './i18n.ts'
import { inspect, InspectError } from './analysis/inspect.ts'
import { download, report, type Inspection, type Position } from './analysis/model.ts'
import { Inspector } from './Inspector.tsx'
import { Player } from './Player.tsx'
import { Photo } from './Photo.tsx'

type Load = File | 'jpg' | 'mp4'
type Session = { data: Inspection; url: string; id: number }
type OpenSample = (ext: 'jpg' | 'mp4') => void

function Samples({ t, open }: { t: Translate; open: OpenSample }) {
  return (
    <div className="samples">
      <button onClick={() => open('mp4')}>
        <Video />
        {t('sampleMovie')}
      </button>
      <button onClick={() => open('jpg')}>
        <Image />
        {t('sampleStill')}
      </button>
    </div>
  )
}
function Help({ t, open, close }: { t: Translate; open: OpenSample; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      aria-labelledby="help-title"
      ref={ref}
      onClose={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close()
      }}
    >
      <div className="dialog-content">
        <div className="row">
          <h2 id="help-title">{t('help')}</h2>
          <button className="icon" aria-label={t('close')} onClick={() => ref.current?.close()}>
            <X />
          </button>
        </div>
        {(
          [
            ['local', 'privacyInfo'],
            ['sources', 'sourcesInfo'],
            ['timeline', 'seekInfo'],
            ['jump', 'jumpKeys'],
            ['compare', 'compareHelp'],
            ['marks', 'marksHelp'],
            ['audio', 'signalInfo'],
          ] as const
        ).map(([k, v]) => (
          <section key={k}>
            <h3>{t(k)}</h3>
            <p>{t(v)}</p>
          </section>
        ))}
        <h3>{t('samples')}</h3>
        <Samples t={t} open={open} />
      </div>
    </dialog>
  )
}
export function App() {
  const [choice, setChoice] = useState(initialPreference)
  const [automatic, setAutomatic] = useState(browserLanguage)
  const lang = choice === 'auto' ? automatic : choice
  const t = translator(lang)
  const [session, setSession] = useState<Session>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<Key>()
  const [notice, setNotice] = useState<Key>()
  const [help, setHelp] = useState(false)
  const [redact, setRedact] = useState(true)
  const [drag, setDrag] = useState(false)
  const [position, setPosition] = useState<Position>()
  const picker = useRef<HTMLInputElement>(null)
  const task = useRef<AbortController | null>(null)
  const serial = useRef(0)
  const media = session?.data
  const FileIcon = media?.kind === 'video' ? FileVideo : media?.kind === 'image' ? FileImage : FileAudio

  useEffect(() => {
    const refresh = () => setAutomatic(browserLanguage())
    window.addEventListener('languagechange', refresh)
    return () => window.removeEventListener('languagechange', refresh)
  }, [])
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(undefined), 3200)
    return () => clearTimeout(timer)
  }, [notice])
  const reset = useCallback(() => {
    task.current?.abort()
    setSession(undefined)
    setRedact(true)
    setError(undefined)
    setLoading(false)
    setPosition(undefined)
    setHelp(false)
    setNotice(undefined)
  }, [])
  const open = useCallback(
    async (source: Load) => {
      // Dropping a bookmark list on the media target must not unload the video.
      if (
        typeof source !== 'string' &&
        (/\.json$/i.test(source.name) || source.type === 'application/json')
      ) {
        setNotice('manifestRoute')
        return
      }
      reset()
      const controller = (task.current = new AbortController())
      const { signal } = controller
      setLoading(true)
      try {
        let file: File
        if (typeof source === 'string') {
          const name = 'Ember-Lake.' + source
          const response = await fetch('./samples/' + name, {
            signal,
            credentials: 'omit',
            redirect: 'error',
          })
          if (!response.ok) throw new InspectError('sampleError')
          const blob = await response.blob()
          file = new File([blob], name, { type: source === 'jpg' ? 'image/jpeg' : 'video/mp4' })
        } else file = source
        const data = await inspect(file, typeof source === 'string', signal)
        if (signal.aborted) return
        const url = URL.createObjectURL(file)
        signal.addEventListener('abort', () => URL.revokeObjectURL(url), { once: true })
        setSession({ data, url, id: ++serial.current })
      } catch (e) {
        if (!signal.aborted)
          setError(
            typeof source === 'string' ? 'sampleError' : e instanceof InspectError ? e.key : 'corrupt',
          )
      } finally {
        if (!signal.aborted) setLoading(false)
      }
    },
    [reset],
  )

  useEffect(() => {
    void open('mp4')
    function key(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        picker.current?.click()
      }
    }
    const onDrag = (e: DragEvent) => {
      e.preventDefault()
      if (!e.dataTransfer?.types.includes('Files')) return
      e.dataTransfer.dropEffect = 'copy'
      setDrag(true)
    }
    function onLeave(e: DragEvent) {
      if (!e.relatedTarget) setDrag(false)
    }
    function drop(e: DragEvent) {
      e.preventDefault()
      setDrag(false)
      const files = e.dataTransfer?.files
      if (files?.length === 1) void open(files[0])
      else if (files?.length) setNotice('single')
    }
    window.addEventListener('keydown', key)
    window.addEventListener('dragover', onDrag)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', drop)
    return () => {
      task.current?.abort()
      window.removeEventListener('keydown', key)
      window.removeEventListener('dragover', onDrag)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('drop', drop)
    }
  }, [open])
  function choose(next: Lang | 'auto') {
    setChoice(next)
    try {
      if (next === 'auto') localStorage.removeItem(preference)
      else localStorage.setItem(preference, next)
    } catch {
      setNotice('actionError')
    }
  }
  const pick = () => picker.current?.click()
  const openButton = (
    <button className="primary" title={t('open')} onClick={pick} aria-keyshortcuts="Control+O Meta+O">
      <FolderOpen />
      {t('open')}
    </button>
  )
  const json = media ? report(media, position, t('sourcesInfo'), redact) : ''
  return (
    <>
      <header>
        <div className="wrap">
          <div className="brand">
            <img src="./mark.svg" alt="" />
            MediaInspector
          </div>
          <div className="header-actions">
            <button className="local" onClick={() => setHelp(true)}>
              <ShieldCheck />
              {t('local')}
            </button>
            <label className="select lang" title={t('language')}>
              <Globe />
              <span>{languageNames[lang]}</span>
              <ChevronDown />
              <select
                value={choice}
                aria-label={t('language')}
                onChange={(e) => choose(e.target.value as Lang | 'auto')}
              >
                <option value="auto">
                  {t('autoLanguage')} · {languageNames[automatic]}
                </option>
                {Object.entries(languageNames).map(([id, name]) => (
                  <option key={id} value={id} lang={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="icon help"
              title={t('help')}
              aria-label={t('help')}
              onClick={() => setHelp(true)}
            >
              <CircleHelp />
            </button>
            {openButton}
            <input
              ref={picker}
              type="file"
              hidden
              accept="video/*,audio/*,image/*,.mkv,.m4a,.flac,.mov,.ogg"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void open(f)
                e.target.value = ''
              }}
            />
          </div>
        </div>
      </header>
      <main className="wrap">
        {media && session ? (
          <div className="workspace" key={session.id}>
            <div className="titlebar">
              <div className="identity">
                <FileIcon />
                <h1 title={media.file.name} dir="auto">
                  {media.file.name}
                </h1>
                {media.sample && (
                  <label className="select sample">
                    {t('sample')}
                    <ChevronDown />
                    <select
                      aria-label={t('samples')}
                      value={media.kind === 'video' ? 'mp4' : 'jpg'}
                      onChange={(e) => void open(e.target.value as 'jpg' | 'mp4')}
                    >
                      <option value="mp4">{t('sampleMovie')}</option>
                      <option value="jpg">{t('sampleStill')}</option>
                    </select>
                  </label>
                )}
              </div>
              <div className="file-actions">
                <button
                  className="export"
                  aria-label={t('export')}
                  title={t('export')}
                  onClick={() =>
                    download(
                      new Blob([json], { type: 'application/json' }),
                      redact ? 'MediaInspector.report.json' : media.file.name + '.report.json',
                    )
                  }
                >
                  <Download />
                  <span>{t('export')}</span>
                </button>
                <button className="icon" title={t('clear')} aria-label={t('clear')} onClick={reset}>
                  <X />
                </button>
              </div>
            </div>
            <div className="desk">
              <div className="left">
                {media.kind === 'image' ? (
                  <Photo t={t} media={media} url={session.url} notify={setNotice} />
                ) : (
                  <Player
                    t={t}
                    media={media}
                    url={session.url}
                    update={setPosition}
                    notify={setNotice}
                  />
                )}
                <button className="dropstrip" onClick={pick}>
                  <UploadCloud />
                  {t('drop')}
                </button>
              </div>
              <Inspector
                t={t}
                media={media}
                json={json}
                lang={lang}
                notify={setNotice}
                redact={redact}
                setRedact={setRedact}
              />
            </div>
          </div>
        ) : (
          <section className="empty">
            {loading ? (
              <>
                <LoaderCircle className="spinner" />
                <h1 role="status">{t('loading')}</h1>
                <button className="export" onClick={reset}>
                  {t('close')}
                </button>
              </>
            ) : (
              <>
                {error ? <FileWarning /> : <UploadCloud />}
                <h1>{error ? t('openError') : t('dropTitle')}</h1>
                <p role={error ? 'alert' : undefined}>{error ? t(error) : t('privacyInfo')}</p>
                {openButton}
                <h3>{t('samples')}</h3>
                <Samples t={t} open={open} />
              </>
            )}
          </section>
        )}
      </main>
      {help && <Help t={t} open={open} close={() => setHelp(false)} />}
      {drag && (
        <div className="overlay">
          <UploadCloud />
          {t('dropTitle')}
        </div>
      )}
      {notice && (
        <div role="status" className="toast">
          {t(notice)}
        </div>
      )}
    </>
  )
}
