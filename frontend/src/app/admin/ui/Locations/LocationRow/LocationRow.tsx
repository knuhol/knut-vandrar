import { useCallback } from 'react'
import { Box, Stack, Typography } from '@mui/material'

import { DraftBadge } from '../../DraftBadge/DraftBadge'
import {
  DirectoryLink,
  DirectoryRelationship,
  DirectoryRow,
} from '../../EntityList/DirectoryParts/DirectoryParts'
import type { NamedLink } from '../../EntityList/DirectoryRead'
import {
  RelationshipCollection,
  type RelationshipPageRequest,
} from '../../EntityList/RelationshipCollection/RelationshipCollection'
import { formatCountries, RelationshipDisclosure } from '../../EntityList/Relations/Relations'
import { RelationLink, type NamedRelation } from '../../EntityList/RelationshipLink'
import styles from './LocationRow.module.scss'
import { api } from '@/admin/client'
import type { AdminLocationRow } from '@/admin/listings'
import messages from '@/admin/messages/en.json'

type Relation = 'hikes' | 'track-collections'

function NamedLinks({
  locationId,
  relation,
  count,
}: {
  locationId: string
  relation: Relation
  count: number
}) {
  const entity: NamedRelation['entity'] = relation === 'hikes' ? 'hike' : 'trackCollection'
  const load = useCallback(
    async ({ query, offset, limit }: RelationshipPageRequest, signal: AbortSignal) => {
      const params = new URLSearchParams({ query, offset: String(offset), limit: String(limit) })
      const data = (await api(
        `admin-listings/locations/${locationId}/${relation}?${params}`,
        'GET',
        undefined,
        signal,
      )) as { items: NamedLink[]; total: number }

      return { ...data, items: data.items.map((item) => ({ ...item, entity })) }
    },
    [entity, locationId, relation],
  )

  return <RelationshipCollection count={count} load={load} inset={false} />
}

export function LocationDisclosures({
  location,
  padded,
}: {
  location: AdminLocationRow
  padded?: boolean
}) {
  const owner = location.name || messages.entityList.untitled
  const hikes = (!padded || Boolean(location.hike_count)) && (
    <RelationshipDisclosure
      entity="hike"
      count={location.hike_count ?? 0}
      owner={owner}
      padded={padded}
      single={
        location.single_hike && <RelationLink link={{ ...location.single_hike, entity: 'hike' }} />
      }
    >
      <NamedLinks locationId={location.id} relation="hikes" count={location.hike_count ?? 0} />
    </RelationshipDisclosure>
  )
  const templates = (!padded || Boolean(location.track_collection_count)) && (
    <RelationshipDisclosure
      entity="trackCollection"
      count={location.track_collection_count ?? 0}
      owner={owner}
      padded={padded}
      single={
        location.single_track_collection && (
          <RelationLink link={{ ...location.single_track_collection, entity: 'trackCollection' }} />
        )
      }
    >
      <NamedLinks
        locationId={location.id}
        relation="track-collections"
        count={location.track_collection_count ?? 0}
      />
    </RelationshipDisclosure>
  )

  return padded ? (
    <>
      {hikes}
      {templates}
    </>
  ) : (
    <>
      <DirectoryRelationship column="first">{hikes}</DirectoryRelationship>
      <DirectoryRelationship column="second">{templates}</DirectoryRelationship>
    </>
  )
}

export function LocationRow({ location, href }: { location: AdminLocationRow; href: string }) {
  const countries = formatCountries(location.country_codes ?? [])
  const owner = location.name || messages.entityList.untitled

  return (
    <DirectoryRow relationshipColumns>
      <Box>
        <Stack direction="row" className={styles.identity}>
          {!location.published && <DraftBadge />}
          <DirectoryLink primary href={href}>
            {owner}
          </DirectoryLink>
        </Stack>
        <Stack direction="row" className={styles.metadata}>
          {countries && <Typography variant="listingMetadata">{countries}</Typography>}
        </Stack>
      </Box>
      <LocationDisclosures location={location} />
    </DirectoryRow>
  )
}
