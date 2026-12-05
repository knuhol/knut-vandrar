import { useTranslations } from 'next-intl'

import { FactTag } from './FactTag'
import { SupportedIcon } from '@/icons/SupportedIcon'
import type { Location } from '@/hiking/presentation'

export function TrailTags({ tags }: { tags: NonNullable<Location['tags']> }) {
  const t = useTranslations('Site.trailTags')

  return (
    <ul className="flex flex-wrap gap-2" aria-label={t('label')}>
      {tags.map((tag) => (
        <li key={tag.id} className="max-w-full">
          <FactTag kind="characteristic">
            <SupportedIcon icon={tag.icon} className="size-4 shrink-0" />
            <span>{tag.name}</span>
          </FactTag>
        </li>
      ))}
    </ul>
  )
}
