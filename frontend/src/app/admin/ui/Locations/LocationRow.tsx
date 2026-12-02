import { Box, ButtonBase, Stack, Typography } from '@mui/material'
import { ChevronRight, Globe } from 'lucide-react'
import { ReadError } from '../ReadError'

import { DirectoryLink, DirectoryRow } from '../EntityList/DirectoryParts'
import { useDirectoryItems, type Location, type NamedLink } from '../EntityList/DirectoryRead'
import { formatCountries, RelationshipDisclosure } from '../EntityList/Relations'
import { adminColor } from '@/admin/palette'
import { adminHref } from '@/admin/routes'
import messages from '@/admin/messages/en.json'

type Relation = 'hikes' | 'track-collections'

function NamedLinks({ locationId, relation }: { locationId: string; relation: Relation }) {
  const { items, pending, error, retry } = useDirectoryItems<NamedLink>(
    `admin-listings/locations/${locationId}/${relation}`,
  )
  return (
    <Stack component="ul" aria-busy={pending} sx={{ listStyle: 'none', p: 0, m: 0, gap: 0.25 }}>
      {items.map((item) => (
        <Box component="li" key={item.id}>
          <DirectoryLink href={adminHref(relation, item.id)}>
            {item.name || messages.entityList.untitled}
          </DirectoryLink>
        </Box>
      ))}
      {error && (
        <li>
          <ReadError message={error.message} retry={retry} />
        </li>
      )}
      {!pending && !error && items.length === 0 && (
        <li>
          <Typography variant="listingMetadata">{messages.noRecordsYet}</Typography>
        </li>
      )}
    </Stack>
  )
}

export function LocationRegions({ location }: { location: Location }) {
  return (
    <>
      {location.regions?.map((region) => (
        <ButtonBase
          key={region.id}
          component="a"
          href={adminHref('regions', region.id)}
          sx={{
            gap: 0.5,
            minWidth: 0,
            maxWidth: '100%',
            textAlign: 'left',
            borderRadius: 1,
            '@media (hover: hover)': { '&:hover': { bgcolor: 'action.hover' } },
          }}
        >
          <Box
            component={Globe}
            aria-hidden
            size={14}
            sx={{ color: adminColor('entity', 'region') }}
          />
          <Typography noWrap variant="listingRelationship">
            {region.name || messages.entityList.untitled}
          </Typography>
          <Box component={ChevronRight} aria-hidden size={13} sx={{ flexShrink: 0 }} />
        </ButtonBase>
      ))}
    </>
  )
}

export function LocationDisclosures({
  location,
  padded,
}: {
  location: Location
  padded?: boolean
}) {
  const owner = location.name || messages.entityList.untitled
  return (
    <>
      {(!padded || Boolean(location.hike_count)) && (
        <RelationshipDisclosure
          entity="hike"
          count={location.hike_count ?? 0}
          owner={owner}
          padded={padded}
        >
          <NamedLinks locationId={location.id} relation="hikes" />
        </RelationshipDisclosure>
      )}
      {(!padded || Boolean(location.track_collection_count)) && (
        <RelationshipDisclosure
          entity="trackCollection"
          count={location.track_collection_count ?? 0}
          owner={owner}
          padded={padded}
        >
          <NamedLinks locationId={location.id} relation="track-collections" />
        </RelationshipDisclosure>
      )}
    </>
  )
}

export function LocationRow({ location }: { location: Location }) {
  const countries = formatCountries(location.country_codes ?? [])
  const owner = location.name || messages.entityList.untitled
  return (
    <DirectoryRow relationshipColumns>
      <Box>
        <DirectoryLink primary href={adminHref('locations', location.id)}>
          {owner}
        </DirectoryLink>
        <Stack
          direction="row"
          sx={{
            alignItems: 'center',
            flexWrap: 'wrap',
            columnGap: 1,
            px: 0.5,
            color: 'text.secondary',
          }}
        >
          {countries && <Typography variant="listingMetadata">{countries}</Typography>}
          <LocationRegions location={location} />
        </Stack>
      </Box>
      <LocationDisclosures location={location} />
    </DirectoryRow>
  )
}
