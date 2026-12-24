import { useRef, useState } from 'react'
import { CornerDownLeft, X } from 'lucide-react'
import type { Key, Translate } from './i18n.ts'
import { timecode, type Inspection } from './analysis/model.ts'
import { frameLimit, jumpTarget, type JumpUnit } from './analysis/jump.ts'

type Props = {
  media: Inspection
  t: Translate
  initial: JumpUnit
  canDecode: boolean | undefined
  close: () => void
  seek: (seconds: number) => void
}

export function Jump({ media, t, initial, canDecode, close, seek }: Props) {
  const [error, setError] = useState<{ unit: JumpUnit; message: Key }>()
  const max = frameLimit(media)
  const end = timecode(media.duration)
  const hint = !max
    ? 'jumpNoRate'
    : !media.times
      ? 'jumpEstimate'
      : canDecode === false
        ? 'jumpUnverified'
        : null
  const frameRef = useRef<HTMLInputElement>(null)
  const timeRef = useRef<HTMLInputElement>(null)

  function field(unit: JumpUnit) {
    const isFrame = unit === 'frame'
    const ref = isFrame ? frameRef : timeRef
    const disabled = isFrame && !max
    const invalid = error?.unit === unit
    const label = t(isFrame ? 'jumpFrame' : 'jumpTime')
    const action = t(isFrame ? 'jumpToFrame' : 'jumpToTime')
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const input = ref.current!
          const target = jumpTarget(unit, input.value, media)
          if (typeof target === 'string') {
            setError({ unit, message: target })
            input.focus()
            input.select()
            return
          }
          seek(target)
          close()
        }}
      >
        <label htmlFor={'jump-' + unit}>{label}</label>
        <div className="jump-entry">
          <input
            ref={ref}
            id={'jump-' + unit}
            type="text"
            inputMode={isFrame ? 'numeric' : 'text'}
            enterKeyHint="go"
            autoComplete="off"
            spellCheck={false}
            autoFocus={initial === unit}
            disabled={disabled}
            aria-invalid={invalid}
            aria-describedby={invalid ? 'jump-error' : hint ? 'jump-hint' : undefined}
            placeholder={isFrame ? (max ? (media.times ? '' : '≈ ') + '1–' + max : '—') : '00:00.000'}
            onChange={() => setError(undefined)}
          />
          <button type="submit" aria-label={action} title={action} disabled={disabled}>
            <CornerDownLeft />
          </button>
        </div>
      </form>
    )
  }

  return (
    <div
      className="jump"
      id="jump"
      role="group"
      aria-label={t('jump')}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          close()
        }
      }}
    >
      {field('frame')}
      {field('time')}
      <button className="icon" aria-label={t('close')} title={t('close')} onClick={close}>
        <X />
      </button>
      {error && (
        <p id="jump-error" role="alert">
          {t(error.message).replace('{max}', String(max)).replace('{end}', end)}
        </p>
      )}
      {hint && <p id="jump-hint">{t(hint)}</p>}
    </div>
  )
}
