import { useState } from 'react'
import { Box, ButtonBase, Paper, Stack, Typography } from '@mui/material'
import { ChevronRight, Globe } from 'lucide-react'

import { DirectoryLink } from '../EntityList/DirectoryParts'
import {
  ReadError,
  useDirectoryItems,
  type Location,
  type NamedLink,
} from '../EntityList/DirectoryRead'
import { entityIcons, entityTint } from '@/admin/entities'
import { adminColor } from '@/admin/palette'
import { adminHref } from '@/admin/routes'
import messages from '@/admin/messages/en.json'

type Relation = 'hikes' | 'track-collections'
const labels = messages.locationDirectory
const relations = {
  hikes: {
    icon: entityIcons.hike,
    color: adminColor('entity', 'hike'),
    singular: labels.hike,
    plural: labels.hikes,
  },
  'track-collections': {
    icon: entityIcons.trackCollection,
    color: adminColor('entity', 'trackCollection'),
    singular: labels.collection,
    plural: labels.collections,
  },
}
const countryNames = new Intl.DisplayNames(['en'], { type: 'region' })
const rowLink = {
  justifyContent: 'space-between',
  gap: 1,
  minWidth: 0,
  textAlign: 'left',
  borderRadius: 1,
  '@media (hover: hover)': { '&:hover': { bgcolor: 'action.hover' } },
} as const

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
          <Typography variant="body2">{messages.noRecordsYet}</Typography>
        </li>
      )}
    </Stack>
  )
}

function Relationship({
  location,
  relation,
  count,
}: {
  location: Location
  relation: Relation
  count: number
}) {
  const [open, setOpen] = useState(false)
  const { icon: Icon, color, singular, plural } = relations[relation]
  const text = `${String(count)} ${count === 1 ? singular : plural}`
  const content = (
    <>
      <Box
        component={Icon}
        size={17}
        aria-hidden
        sx={{ color: count ? color : 'text.disabled', flexShrink: 0 }}
      />
      <Typography component="span" variant="body2">
        {text}
      </Typography>
    </>
  )
  if (!count) {
    return (
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.75,
          px: 1,
          py: 0.5,
          color: 'text.secondary',
        }}
      >
        {content}
      </Box>
    )
  }
  return (
    <Box
      component="details"
      onToggle={(event) => {
        setOpen(event.currentTarget.open)
      }}
      sx={{
        minWidth: 0,
        borderRadius: 1,
        '&[open]': { bgcolor: entityTint(relation === 'hikes' ? 'hike' : 'trackCollection') },
        '&[open] > summary > svg:last-child': { transform: 'rotate(90deg)' },
      }}
    >
      <Box
        component="summary"
        aria-label={labels.relationshipLabel
          .replace('{count}', text)
          .replace('{location}', location.name || messages.entityList.untitled)}
        sx={{
          ...rowLink,
          display: 'flex',
          width: 'fit-content',
          maxWidth: '100%',
          alignItems: 'center',
          justifyContent: 'start',
          cursor: 'pointer',
          listStyle: 'none',
          '&::-webkit-details-marker': { display: 'none' },
          gap: 0.75,
          px: 1,
          py: 0.5,
        }}
      >
        {content}
        <Box
          component={ChevronRight}
          aria-hidden
          size={15}
          sx={{ color: 'text.secondary', flexShrink: 0 }}
        />
      </Box>
      {open && (
        <Box sx={{ mt: 0.5 }}>
          <NamedLinks locationId={location.id} relation={relation} />
        </Box>
      )}
    </Box>
  )
}

export function LocationRow({ location }: { location: Location }) {
  const countries = (location.country_codes ?? [])
    .map((code) => (/^[a-z]{2}$/i.test(code) ? countryNames.of(code) : code))
    .join(', ')
  return (
    <Paper
      component="li"
      elevation={1}
      sx={{
        display: 'grid',
        gridTemplateColumns: {
          xs: 'repeat(2,minmax(0,1fr))',
          md: 'minmax(0,1.3fr) repeat(2,minmax(0,1fr))',
        },
        gap: 0.5,
        alignItems: 'start',
        px: 1.25,
        py: 0.75,
      }}
    >
      <Box sx={{ minWidth: 0, gridColumn: { xs: '1 / -1', md: 'auto' } }}>
        <ButtonBase
          component="a"
          href={adminHref('locations', location.id)}
          sx={{ ...rowLink, maxWidth: '100%', px: 0.5 }}
        >
          <Typography
            component="span"
            variant="subtitle1"
            fontWeight={500}
            sx={{ overflowWrap: 'anywhere' }}
          >
            {location.name || messages.entityList.untitled}
          </Typography>
          <Box
            component={ChevronRight}
            aria-hidden
            size={15}
            sx={{ color: 'text.secondary', flexShrink: 0 }}
          />
        </ButtonBase>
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
          {countries && <Typography variant="body2">{countries}</Typography>}
          {location.regions?.map((region) => (
            <ButtonBase
              key={region.id}
              component="a"
              href={adminHref('regions', region.id)}
              sx={{ ...rowLink, gap: 0.5 }}
            >
              <Box
                component={Globe}
                aria-hidden
                size={14}
                sx={{ color: adminColor('entity', 'region') }}
              />
              <Typography variant="body2">{region.name || messages.entityList.untitled}</Typography>
              <ChevronRight aria-hidden size={13} />
            </ButtonBase>
          ))}
        </Stack>
      </Box>
      <Relationship location={location} relation="hikes" count={location.hike_count ?? 0} />
      <Relationship
        location={location}
        relation="track-collections"
        count={location.track_collection_count ?? 0}
      />
    </Paper>
  )
}
