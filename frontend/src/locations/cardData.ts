import 'server-only'
import type { CardData } from './presentation'
import type { Destination } from '@/api/locations'
import { hasCountryFlag } from '@/components/Flag/assets'

export function cardData({
  location,
  terrain,
  waymarking,
  cover_id,
  cover_url,
}: Destination): CardData {
  return {
    flags: location.country_codes.filter(hasCountryFlag),
    location: {
      id: location.id,
      name: location.name,
      kind: location.kind,
      published: location.published,
      hiking_months: location.hiking_months,
      country_codes: location.country_codes,
      water_sources: location.water_sources,
      water_sources_status: location.water_sources_status,
      overnight_options: location.overnight_options,
      overnight_options_status: location.overnight_options_status,
      ratings: location.ratings,
    },
    terrain,
    waymarking,
    cover_id,
    cover_url,
  }
}
