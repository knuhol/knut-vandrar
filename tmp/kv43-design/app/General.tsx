'use client'

import { useState, type ReactNode } from 'react'
import {
  Badge,
  Box,
  Button,
  IconButton,
  InputAdornment,
  MenuItem,
  Paper,
  Popover,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import { CalendarClock, Calculator, Fingerprint, Satellite } from 'lucide-react'
import { EntityIcon } from '@/app/admin/ui/EntityList/DirectoryParts'
import { EditorSection } from '@/app/admin/ui/EditorSection'
import { LanguageIndicator } from '@/app/admin/ui/LanguageIndicator'
import { PersistenceControls } from '@/app/admin/ui/PersistenceControls'
import { adminColor } from '@/admin/palette'
import messages from '@/admin/messages/en.json'
import labels from '../admin/messages/en.json'

export const plannedHike = {
  title: 'Kungsleden 2027',
  location: 'Kungsleden',
  zone: 'Europe/Stockholm',
  start: '2027-07-01',
  end: '2027-07-28',
  days: 28,
  titles: { sv: 'Kungsleden 2027', cs: 'Kungsleden 2027' },
}
export type HikeSample = typeof plannedHike & { actualStart?: string }
type Language = keyof HikeSample['titles']
const columnHead = { color: 'text.secondary', fontWeight: 500 }
const controlSurface = 'color-mix(in srgb, var(--mui-palette-background-default) 62%, transparent)'
const panelTone = 'color-mix(in srgb, slategray 16%, var(--mui-palette-background-paper))'

export function Panel({
  title,
  icon,
  children,
}: {
  title: string
  icon: ReactNode
  children: ReactNode
}) {
  return (
    <Paper
      component="section"
      aria-label={title}
      variant="outlined"
      sx={{
        p: { xs: 1.5, lg: 2 },
        minWidth: 0,
        bgcolor: panelTone,
        borderInlineStart: '3px solid slategray',
        '& .MuiOutlinedInput-root': { bgcolor: controlSurface },
      }}
    >
      <Stack direction="row" gap={1} alignItems="center" sx={{ mb: 1.75, color: 'text.secondary' }}>
        {icon}
        <Typography component="h2" variant="subtitle1" fontWeight={600}>
          {title}
        </Typography>
      </Stack>
      {children}
    </Paper>
  )
}

function TitleTranslations({ hike }: { hike: HikeSample }) {
  const [active, setActive] = useState<{ language: Language; anchor: HTMLButtonElement } | null>(
    null,
  )
  const titleLabel = (language: Language) =>
    labels.translation.replace('{language}', messages.entityList.languages[language])
  return (
    <Stack direction="row" gap={0.25}>
      {(['sv', 'cs'] as const).map((language) => (
        <Tooltip key={language} title={titleLabel(language)}>
          <IconButton
            size="small"
            aria-label={titleLabel(language)}
            aria-haspopup="dialog"
            onClick={(event) => setActive({ language, anchor: event.currentTarget })}
          >
            <Badge
              variant="dot"
              overlap="circular"
              anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
              sx={{ '& .MuiBadge-badge': { bgcolor: adminColor('readiness', 'ready') } }}
            >
              <LanguageIndicator locale={language} />
            </Badge>
          </IconButton>
        </Tooltip>
      ))}
      <Popover
        open={Boolean(active)}
        anchorEl={active?.anchor}
        onClose={() => setActive(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { role: 'dialog', 'aria-labelledby': 'translation-heading' } }}
      >
        {active && (
          <Stack spacing={1.5} sx={{ p: 2, minWidth: 260 }}>
            <Typography id="translation-heading" variant="subtitle1">
              {titleLabel(active.language)}
            </Typography>
            <TextField
              size="small"
              value={hike.titles[active.language]}
              slotProps={{
                input: { readOnly: true },
                htmlInput: { 'aria-label': titleLabel(active.language), lang: active.language },
              }}
            />
            <Stack direction="row" alignItems="center" justifyContent="space-between">
              <Typography variant="body2" sx={{ color: adminColor('readiness', 'ready') }}>
                {messages.translationReviewLabels.approved}
              </Typography>
              <Button size="small" onClick={() => setActive(null)}>
                {messages.globalSearch.close}
              </Button>
            </Stack>
          </Stack>
        )}
      </Popover>
    </Stack>
  )
}

function Identity({ hike }: { hike: HikeSample }) {
  return (
    <Panel title={labels.identity} icon={<Fingerprint size={19} aria-hidden />}>
      <Box
        sx={{
          display: 'grid',
          alignItems: 'center',
          gridTemplateColumns: 'max-content minmax(0,1fr) auto',
          gap: 1.25,
        }}
      >
        <Typography component="label" htmlFor="hike-title" sx={columnHead}>
          {labels.title}
        </Typography>
        <TextField
          id="hike-title"
          size="small"
          value={hike.title}
          slotProps={{ input: { readOnly: true } }}
        />
        <TitleTranslations hike={hike} />
        <Typography id="location-label" sx={columnHead}>
          {labels.location}
        </Typography>
        <TextField
          select
          size="small"
          defaultValue={hike.location}
          slotProps={{
            select: { labelId: 'location-label' },
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <EntityIcon entity="trail" />
                </InputAdornment>
              ),
            },
          }}
        >
          <MenuItem value={hike.location}>{hike.location}</MenuItem>
        </TextField>
        <Typography component="label" htmlFor="time-zone" sx={{ ...columnHead, gridColumn: 1 }}>
          {labels.timeZone}
        </Typography>
        <TextField
          id="time-zone"
          size="small"
          value={hike.zone}
          slotProps={{ input: { readOnly: true } }}
        />
      </Box>
    </Panel>
  )
}

function Timeline({ hike }: { hike: HikeSample }) {
  return (
    <Panel title={labels.timeline} icon={<CalendarClock size={19} aria-hidden />}>
      <Box
        sx={{
          display: 'grid',
          alignItems: 'center',
          gridTemplateColumns: 'auto minmax(0,1fr) minmax(0,1.15fr)',
          columnGap: 1.25,
          rowGap: 1,
        }}
      >
        <Typography variant="body2" sx={{ ...columnHead, gridColumn: 2 }}>
          {messages.editor.planned}
        </Typography>
        <Typography variant="body2" sx={columnHead}>
          {messages.editor.actual}
        </Typography>
        {(['start', 'end'] as const).map((key) => (
          <Box key={key} sx={{ display: 'contents' }}>
            <Typography component="label" htmlFor={key} sx={columnHead}>
              {messages.editor[key]}
            </Typography>
            <TextField
              id={key}
              size="small"
              value={hike[key]}
              slotProps={{
                input: { readOnly: true },
                htmlInput: {
                  'aria-label':
                    messages.editor.fieldNames[
                      key === 'start' ? 'planned_start_at' : 'planned_end_at'
                    ],
                },
              }}
            />
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                px: 1.5,
                minHeight: 40,
                bgcolor: controlSurface,
                border: key === 'start' && hike.actualStart ? '1px solid' : '1px dashed',
                borderColor: 'divider',
                borderRadius: 1,
              }}
            >
              <Tooltip title={labels.inReach}>
                <Box
                  component={Satellite}
                  size={17}
                  role="img"
                  aria-label={labels.inReach}
                  sx={{ color: adminColor('provenance', 'mapshare'), flexShrink: 0 }}
                />
              </Tooltip>
              <Typography variant="body2" color="text.secondary">
                {key === 'start' ? (hike.actualStart ?? labels.atStart) : labels.atFinish}
              </Typography>
            </Box>
          </Box>
        ))}
        <Typography sx={columnHead}>{labels.duration}</Typography>
        <Stack direction="row" alignItems="center" gap={0.75} sx={{ px: 1.5 }}>
          <Tooltip title={labels.fromDates}>
            <Calculator size={15} role="img" aria-label={labels.fromDates} />
          </Tooltip>
          <Typography fontWeight={600}>
            {labels.days.replace('{count}', String(hike.days))}
          </Typography>
        </Stack>
        <Typography variant="body2" color="text.secondary" sx={{ px: 1.5 }}>
          {labels.futureDuration}
        </Typography>
      </Box>
    </Panel>
  )
}

export function General({ hike }: { hike: HikeSample }) {
  return (
    <EditorSection sectionId="general" title={labels.general} progress="ready">
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', md: 'minmax(0,0.96fr) minmax(0,1.04fr)' },
          gap: 1.5,
          mb: 1.5,
        }}
      >
        <Identity hike={hike} />
        <Timeline hike={hike} />
      </Box>
      <PersistenceControls automatic signature="" onSave={() => {}} />
    </EditorSection>
  )
}
