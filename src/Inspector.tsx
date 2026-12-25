import { useState } from 'react'
import { AudioLines, ChevronDown, Copy, File, Film, Image, Info, Tags, Volume2 } from 'lucide-react'
import { display, type Field, type Inspection } from './analysis/model.ts'
import type { Translate, Key, Lang } from './i18n.ts'

type Props = {
  t: Translate
  media: Inspection
  lang: Lang
  json: string
  notify: (key: Key) => void
  redact: boolean
  setRedact: (on: boolean) => void
}
const icons = { file: File, video: Film, audio: Volume2, image: Image, channelOne: AudioLines }
const tabs = ['overview', 'metadata', 'json'] as const
const signs = { measured: '', inferred: '≈', unavailable: '—' }
export function Inspector({ media, t, json, lang, notify, redact, setRedact }: Props) {
  const [active, setActive] = useState<(typeof tabs)[number]>('overview')
  const copy = async (event: React.MouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget
    let message: Key = 'copied'
    try {
      await navigator.clipboard.writeText(json)
    } catch {
      message = 'actionError'
    }
    // Replacing the file unmounts its inspector while clipboard permission may still be pending.
    if (button.isConnected) notify(message)
  }
  function rows(fields: Field[]) {
    return (
      <dl>
        {fields.map((f, i) => (
          <div key={f.id + i}>
            <dt>{t(f.id)}</dt>
            <dd
              dir="auto"
              data-status={f.status}
              title={t(f.status) + (f.unit === 'B' ? ' · ' + f.value + ' B' : '')}
            >
              <span className="sr">{t(f.status)} </span>
              {f.status === 'inferred' && (
                <span className="approx" aria-hidden>
                  ≈{' '}
                </span>
              )}
              {display(f, lang)}
            </dd>
          </div>
        ))}
      </dl>
    )
  }
  const noTags = media.metadata.every((f) =>
    ['mime', 'modified', 'videoTracks', 'audioTracks', 'videoId', 'audioId'].includes(f.id),
  )
  return (
    <aside>
      <div className="tabs">
        {tabs.map((id) => (
          <button key={id} aria-pressed={active === id} onClick={() => setActive(id)}>
            {t(id)}
          </button>
        ))}
        <button className="icon copy" aria-label={t('copy')} title={t('copy')} onClick={copy}>
          <Copy />
        </button>
      </div>
      <label className="report-privacy">
        <input type="checkbox" checked={redact} onChange={(e) => setRedact(e.currentTarget.checked)} />
        {t('omitTags')}
      </label>
      <div key={active} className="tabbody">
        {active === 'json' ? (
          <pre tabIndex={0}>{json}</pre>
        ) : (
          <>
            {active === 'overview' ? (
              media.groups.map((group) => {
                const Icon = icons[group.title as keyof typeof icons]
                return (
                  <details open key={group.title}>
                    <summary>
                      <Icon />
                      {t(group.title)}
                      <ChevronDown />
                    </summary>
                    {rows(group.fields)}
                  </details>
                )
              })
            ) : (
              <div className="metabody">
                {rows(media.metadata)}
                {noTags && (
                  <p>
                    <Tags />
                    {t('noTags')}
                  </p>
                )}
              </div>
            )}
            <div className="legend" title={t('sourcesInfo')}>
              {(Object.keys(signs) as (keyof typeof signs)[]).map((k) => (
                <span key={k}>
                  <b aria-hidden>{signs[k]}</b>
                  {t(k)}
                </span>
              ))}
            </div>
            {active === 'metadata' && (
              <p className="note">
                <Info />
                {t('sourcesInfo')}
              </p>
            )}
          </>
        )}
      </div>
    </aside>
  )
}
