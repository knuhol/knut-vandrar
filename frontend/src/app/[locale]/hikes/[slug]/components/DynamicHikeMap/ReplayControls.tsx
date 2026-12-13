import { useFormatter, useTranslations } from 'next-intl'

import styles from './ReplayControls.module.scss'
import { replayIcons, replaySpeeds, type ReplayAction, type ReplayState } from '@/hiking/replay'

export function ReplayControls({
  operational,
  enabled,
  speed,
  status,
  time,
  timeZone,
  pending,
  error,
  onAction,
  onToggle,
}: {
  operational?: boolean
  enabled: boolean
  speed: number
  status: ReplayState['status']
  time?: number
  timeZone: string
  pending?: boolean
  error?: string
  onAction: (action: ReplayAction) => void
  onToggle?: () => void
}) {
  const t = useTranslations('Site.map')
  const format = useFormatter()
  const toggle = status === 'running' ? 'pause' : 'resume'
  if (!enabled) {
    return (
      <button data-developer type="button" className={styles.inactive} onClick={onToggle}>
        <replayIcons.developer size={18} aria-hidden />
        {t('toggleLabels.replay')}
      </button>
    )
  }

  return (
    <div
      data-developer
      role="group"
      aria-label={operational ? t('replay.operational') : t('startReplay')}
      className={styles.panel}
    >
      <div className={styles.info}>
        <replayIcons.developer size={17} aria-hidden />
        <span>
          {t('toggleLabels.replay')} · {t(`replay.${status}`)}
        </span>
        {time !== undefined && (
          <time className={styles.readout} dateTime={new Date(time).toISOString()}>
            {format.dateTime(new Date(time), {
              timeZone,
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            })}
          </time>
        )}
      </div>
      <div className={styles.actions}>
        {(['slower', toggle, 'faster'] as const).map((action) => {
          const Icon = replayIcons[action]
          const disabled =
            pending ||
            (action === 'resume' && status === 'exhausted') ||
            (action === 'slower' && speed === replaySpeeds.at(0)) ||
            (action === 'faster' && speed === replaySpeeds.at(-1))

          return (
            <button
              key={action}
              type="button"
              disabled={disabled}
              aria-label={t(`replay.${action}`)}
              title={t(`replay.${action}`)}
              onClick={() => {
                onAction(action)
              }}
            >
              <Icon size={18} aria-hidden />
            </button>
          )
        })}
        {onToggle && (
          <button
            type="button"
            aria-label={t('replay.stop')}
            title={t('replay.stop')}
            onClick={onToggle}
          >
            <replayIcons.stop size={18} aria-hidden />
          </button>
        )}
        <span className={styles.readout}>{t('replay.speed', { speed })}</span>
      </div>
      {error && <span role="alert">{error}</span>}
    </div>
  )
}
