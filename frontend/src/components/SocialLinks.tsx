import {
  IconArrowUpRight,
  IconBrandInstagram,
  IconBrandYoutube,
  IconViewfinder,
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'

import { siteIdentity } from '@/config/site'

const profileIcons = {
  instagram: IconBrandInstagram,
  youtube: IconBrandYoutube,
  plotaroute: IconViewfinder,
}

type Profile = keyof typeof profileIcons

export function SocialLinks({
  profiles,
  stackOnMobile = false,
}: {
  profiles: readonly Profile[]
  stackOnMobile?: boolean
}) {
  const t = useTranslations('Site')

  const links = (
    <ul
      className={
        stackOnMobile
          ? 'flex flex-col items-start gap-1 content-columns:flex-row content-columns:flex-wrap content-columns:gap-x-3 content-columns:@social-spaced-row/social:gap-x-5'
          : 'flex flex-wrap items-center justify-center gap-x-3 gap-y-1'
      }
    >
      {profiles.map((profile) => {
        const Icon = profileIcons[profile]

        return (
          <li key={profile}>
            <a
              href={siteIdentity.profiles[profile]}
              className={`inline-flex min-h-touch-target items-center text-sm font-semibold text-ink ${stackOnMobile ? 'gap-0.5 @social-regular/social:gap-1 max-content-columns:@social-large-link/social:text-base content-columns:@social-spaced-row/social:gap-2 content-columns:@social-large-row/social:text-lg' : 'gap-1'}`}
            >
              <Icon
                className={`me-1 shrink-0 text-orange ${stackOnMobile ? 'size-3.5 max-content-columns:@social-regular/social:size-4 content-columns:size-5 content-columns:@social-spaced-row/social:me-0' : 'size-5'}`}
                aria-hidden="true"
              />
              {t(`social.${profile}`)}
              <IconArrowUpRight
                className={`shrink-0 ${stackOnMobile ? 'size-3 max-content-columns:@social-regular/social:size-3.5 content-columns:size-4' : 'size-4'}`}
                aria-hidden="true"
              />
            </a>
          </li>
        )
      })}
    </ul>
  )

  return stackOnMobile ? <div className="@container/social">{links}</div> : links
}
