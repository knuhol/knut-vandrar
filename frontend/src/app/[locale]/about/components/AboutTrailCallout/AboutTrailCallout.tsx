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
    <div className="mb-public-section-mobile tablet:mb-section-block">
      <CollagePromotion
        title={title}
        description={description}
        action={<ButtonLink href="/hikes">{action}</ButtonLink>}
      />
    </div>
  )
}
