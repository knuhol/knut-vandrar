import { Box, Chip, Tooltip } from '@mui/material'

import { Footprints, Satellite, Waypoints, FileInput } from 'lucide-react'
import { adminColor } from '@/admin/palette'
import messages from '@/admin/messages/en.json'

type Source = 'planning' | 'recorded' | 'mapshare'

const sourcesByField: Partial<Record<string, Source[]>> = {
  title: ['planning', 'recorded'],
  location_id: ['planning'],
  track_collection_id: ['planning', 'recorded'],
  start_point: ['planning'],
  end_point: ['planning'],
  start_latitude: ['planning', 'recorded'],
  start_longitude: ['planning', 'recorded'],
  end_latitude: ['planning', 'recorded'],
  end_longitude: ['planning', 'recorded'],
  time_zone: ['planning', 'recorded', 'mapshare'],
  distance_km: ['planning', 'recorded', 'mapshare'],
  ascent_m: ['planning', 'recorded', 'mapshare'],
  actual_start_at: ['recorded', 'mapshare'],
  actual_end_at: ['recorded', 'mapshare'],
  automatic_date: ['recorded', 'mapshare'],
  stage_metric: ['planning'],
  latitude: ['recorded', 'mapshare'],
  longitude: ['recorded', 'mapshare'],
  arrival_at: ['recorded', 'mapshare'],
  departure_at: ['recorded', 'mapshare'],
  overnight_dates: ['recorded', 'mapshare'],
}

export function HikeImportBadge({ field }: { field?: string } = {}) {
  if (field) {
    const sources = sourcesByField[field]
    return (
      <Box component="span" sx={{ display: 'inline-flex', gap: 0.25, verticalAlign: 'middle' }}>
        {sources?.length ? (
          sources.map((source) => {
            const Icon = { planning: Waypoints, recorded: Footprints, mapshare: Satellite }[source]
            const label = messages.hikeEditor.derivable[source]
            return (
              <Tooltip title={label} key={source}>
                <Box
                  component="span"
                  role="img"
                  aria-label={label}
                  sx={{ display: 'inline-flex', color: adminColor('provenance', source) }}
                >
                  <Icon size={14} />
                </Box>
              </Tooltip>
            )
          })
        ) : (
          <Tooltip title={messages.hikeImport.fieldBadge}>
            <Box
              component="span"
              role="img"
              aria-label={messages.hikeImport.fieldBadge}
              sx={{ display: 'inline-flex', color: 'text.secondary' }}
            >
              <FileInput size={14} />
            </Box>
          </Tooltip>
        )}
      </Box>
    )
  }

  return (
    <Chip size="small" color="info" variant="outlined" label={messages.hikeImport.fieldBadge} />
  )
}
