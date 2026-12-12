import { IconMapOff } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'

import styles from './MapUnavailable.module.scss'
import { MapFrame } from '@/components/MapControls/MapFrame'
import { Alert } from '@/components/Alert/Alert'
import { imageUrl } from '@/api/images'

export function MapUnavailable({
  draft = false,
  hikeId,
  trackingUnavailable,
}: {
  draft?: boolean
  hikeId?: string
  trackingUnavailable?: boolean
}) {
  const t = useTranslations('Site.map')

  return (
    <MapFrame>
      <div className={styles.placeholder}>
        <Alert
          tone="warning"
          title={t(trackingUnavailable ? 'trackingUnavailable' : 'mapLoadFailed')}
          announcement="polite"
        >
          {!trackingUnavailable && <p className={styles.message}>{t('mapLoadRefresh')}</p>}
          {hikeId && (
            <a
              className={styles.externalLink}
              href={imageUrl(`/api/hikes/${hikeId}/route.gpx`, draft)}
            >
              {t('downloadRoute')}
            </a>
          )}
        </Alert>
        <div aria-hidden="true" className={styles.illustration}>
          <IconMapOff className={styles.icon} stroke={1.5} />
        </div>
      </div>
    </MapFrame>
  )
}
