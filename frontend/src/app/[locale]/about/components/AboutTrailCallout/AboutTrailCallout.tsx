import styles from './AboutTrailCallout.module.scss'

import { ButtonLink } from '@/components/Button/Button'
import { CollagePromotion } from '@/components/CollageHero/CollagePromotion'

export function AboutTrailCallout({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action: string
}) {
  return (
    <div className={styles.callout}>
      <CollagePromotion
        title={title}
        description={description}
        action={<ButtonLink href="/hikes">{action}</ButtonLink>}
      />
    </div>
  )
}
