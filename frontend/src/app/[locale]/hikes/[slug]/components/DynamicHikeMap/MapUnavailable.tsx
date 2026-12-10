import { IconMapOff } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'

import { MapFrame } from '@/components/MapControls/MapFrame'
import { Alert } from '@/components/Alert'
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
      <div className="absolute inset-0 flex flex-col gap-4 overflow-auto bg-beige p-4 tablet:gap-6 tablet:p-6">
        <Alert
          tone="warning"
          title={t(trackingUnavailable ? 'trackingUnavailable' : 'mapLoadFailed')}
          announcement="polite"
        >
          {!trackingUnavailable && <p className="text-sm">{t('mapLoadRefresh')}</p>}
          {hikeId && (
            <a
              className="w-fit text-sm font-semibold underline"
              href={imageUrl(`/api/hikes/${hikeId}/route.gpx`, draft)}
            >
              {t('downloadRoute')}
            </a>
          )}
        </Alert>
        <div aria-hidden="true" className="grid min-h-20 flex-1 place-items-center text-forest">
          <IconMapOff className="size-10" stroke={1.5} />
        </div>
      </div>
    </MapFrame>
  )
}
