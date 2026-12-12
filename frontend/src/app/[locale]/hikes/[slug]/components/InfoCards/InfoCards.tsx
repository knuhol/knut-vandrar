'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'
import {
  IconPlayerPlayFilled as Play,
  IconMap as Map,
  IconBackpack as Backpack,
  IconChartBar as ChartNoAxesColumn,
  IconCamera as Camera,
  IconRoute as Route,
} from '@tabler/icons-react'

import { InfoCard } from '../InfoCard/InfoCard'
import styles from './InfoCards.module.scss'
import { VideoModal } from '@/components/VideoModal/VideoModal'
import { youtubeId } from '@/media/youtube'

import { trackHikeInteraction } from '@/analytics/hikeEvents'
import type { Locale } from '@/i18n/routing'
import type { Hike } from '@/api/hikes'

const icons = {
  route: Map,
  gpx_collection: Route,
  progress: ChartNoAxesColumn,
  equipment: Backpack,
  social_feed: Camera,
  youtube_video: Play,
}

export function InfoCards({
  cards,
  hikeId,
  hikeTitle,
  locale,
}: {
  cards: Hike['cards']
  hikeId: string
  hikeTitle: string | null
  locale: Locale
}) {
  const t = useTranslations('Site')
  const [playing, setPlaying] = useState<string>()

  if (cards.length === 0) {
    return null
  }

  return (
    <>
      <div className={styles.cards}>
        {cards.map((card) => {
          const Icon = icons[card.type]

          if (card.type === 'youtube_video') {
            const id = youtubeId(card.url)

            return (
              <InfoCard
                key={card.type}
                icon={<Play aria-hidden="true" />}
                title={t('resourceTitles.youtube_video')}
                description={t('resourceDescriptions.youtube_video')}
                href={id ? undefined : card.url}
                onActivate={() => {
                  trackHikeInteraction({ name: 'video_open', hikeId, hikeTitle, locale })
                }}
                onClick={
                  id
                    ? () => {
                        if (playing) {
                          return
                        }
                        setPlaying(id)
                      }
                    : undefined
                }
                expanded={Boolean(playing)}
                emphasis="film"
              />
            )
          }

          return (
            <InfoCard
              key={card.type}
              icon={<Icon aria-hidden="true" />}
              title={t(`resourceTitles.${card.type}`)}
              onActivate={() => {
                trackHikeInteraction({
                  name: 'hike_resource_click',
                  hikeId,
                  hikeTitle,
                  locale,
                  resourceType: card.type,
                })
              }}
              href={card.url}
              description={t(`resourceDescriptions.${card.type}`)}
            />
          )
        })}
      </div>
      {playing && (
        <VideoModal
          videoId={playing}
          onClose={() => {
            setPlaying(undefined)
          }}
        />
      )}
    </>
  )
}
