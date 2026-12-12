import { render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import type { Hike } from '@/api/hikes'
import { HikeJourney } from '@/app/[locale]/hikes/[slug]/components/HikeJourney/HikeJourney'
import { hikePresentation } from '@/hiking/presentation'
import { messages } from '@/i18n/messages'

test.each([
  ['en', 'Stages'],
  ['sv', 'Etapper'],
  ['cs', 'Etapy'],
] as const)(
  'shows official stage identifiers and hides incomplete ranges in %s',
  (locale, label) => {
    function journey(start: string | null, end: string | null) {
      const hike: Partial<Hike> = {
        first_stage_number: start,
        last_stage_number: end,
        achievements: [],
      }
      return (
        <NextIntlClientProvider
          locale={locale}
          messages={messages[locale]}
          timeZone="Europe/Stockholm"
        >
          <HikeJourney details={hikePresentation(hike as Hike).details} status="completed" />
        </NextIntlClientProvider>
      )
    }
    const result = render(journey('27A', '30:2'))
    expect(screen.getByText(`${label} 27A–30:2`)).toBeVisible()
    result.rerender(journey('30:1', '27B'))
    expect(screen.getByText(`${label} 30:1–27B`)).toBeVisible()
    result.rerender(journey(null, '30:2'))
    expect(screen.queryByText(new RegExp(`^${label} `))).not.toBeInTheDocument()
    result.rerender(journey(null, null))
    expect(screen.queryByText(new RegExp(`^${label} `))).not.toBeInTheDocument()
  },
)
