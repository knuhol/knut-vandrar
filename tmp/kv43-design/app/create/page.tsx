'use client'

import { useState } from 'react'
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  MenuItem,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material'
import { CalendarClock, Fingerprint, Footprints, Waypoints } from 'lucide-react'
import { Panel, Panels } from '@/app/admin/ui/HikeWorkspace/Panels'
import { EntityIcon } from '@/app/admin/ui/EntityList/DirectoryParts'
import { adminColor } from '@/admin/palette'
import c from '../../admin/messages/creation.en.json'

export default function CreatePrototype() {
  const [mode, setMode] = useState('managed')
  const [range, setRange] = useState(false)
  const [generate, setGenerate] = useState(false)
  const [preview, setPreview] = useState(false)
  const [title, setTitle] = useState('Kungsleden 2027')
  const [status, setStatus] = useState(c.completed)
  const managed = mode === 'managed'
  return (
    <Box
      component="main"
      sx={{
        width: '100%',
        boxSizing: 'border-box',
        maxWidth: '86rem',
        mx: 'auto',
        p: { xs: 2, lg: 4 },
      }}
    >
      <Stack
        component="form"
        gap={2}
        onSubmit={(event) => {
          event.preventDefault()
          setPreview(true)
        }}
      >
        <Stack direction="row" gap={1.5} alignItems="center">
          <EntityIcon entity="hike" size={26} />
          <Typography component="h1" variant="h4">
            {c.title}
          </Typography>
          <Chip label={c.prototype} size="small" variant="outlined" />
        </Stack>
        <Stack gap={0.75} alignItems="flex-start">
          <ToggleButtonGroup
            exclusive
            size="small"
            value={mode}
            aria-label={c.mode}
            onChange={(_, v: string | null) => {
              if (v) {
                setMode(v)
                if (title === 'Kungsleden 2027' || title === 'Kungsleden 2025') {
                  setTitle(v === 'managed' ? 'Kungsleden 2027' : 'Kungsleden 2025')
                }
              }
            }}
          >
            <ToggleButton value="managed">{c.managed}</ToggleButton>
            <ToggleButton value="retrospective">{c.retrospective}</ToggleButton>
          </ToggleButtonGroup>
          <Typography variant="body2" color="text.secondary">
            {c.modeHelp}
          </Typography>
        </Stack>
        <Panels minWidth="60rem">
          <Panel rows title={c.identity} icon={Fingerprint}>
            <TextField size="small" select label={c.location} defaultValue="Kungsleden">
              <MenuItem value="Kungsleden">Kungsleden</MenuItem>
            </TextField>
            <TextField
              size="small"
              required
              label={c.name}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
            <TextField size="small" label={c.zone} defaultValue="Europe/Stockholm" />
          </Panel>
          <Panel rows title={c.timeline} icon={CalendarClock}>
            <Stack key={mode} gap={1}>
              {managed ? (
                <Typography variant="body2">
                  {c.status} · {c.planning}
                </Typography>
              ) : (
                <TextField
                  size="small"
                  select
                  value={status}
                  label={c.status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  {[c.completed, c.aborted].map((v) => (
                    <MenuItem key={v} value={v}>
                      {v}
                    </MenuItem>
                  ))}
                </TextField>
              )}
              <TextField
                size="small"
                required
                type="date"
                label={managed ? c.plannedStart : c.actualStart}
                defaultValue={managed ? '2027-07-01' : '2025-07-01'}
              />
              <TextField
                size="small"
                required
                type="date"
                label={managed ? c.plannedEnd : c.actualEnd}
                defaultValue={managed ? '2027-07-28' : '2025-07-28'}
              />
            </Stack>
          </Panel>
        </Panels>
        <Panels minWidth="60rem">
          <Panel rows title={c.route} icon={Waypoints}>
            {!managed && (
              <TextField
                size="small"
                select
                value={generate ? 'gpx' : 'template'}
                label={c.source}
                onChange={(e) => setGenerate(e.target.value === 'gpx')}
              >
                <MenuItem value="template">{c.existing}</MenuItem>
                <MenuItem value="gpx">{c.generate}</MenuItem>
              </TextField>
            )}
            {!managed && generate ? (
              <TextField
                required
                size="small"
                label={c.templateName}
                defaultValue="Kungsleden northbound"
              />
            ) : (
              <>
                <TextField
                  size="small"
                  select
                  label={c.route}
                  defaultValue="Kungsleden · Hemavan – Abisko"
                >
                  <MenuItem value="Kungsleden · Hemavan – Abisko">
                    Kungsleden · Hemavan – Abisko
                  </MenuItem>
                </TextField>
                <TextField
                  size="small"
                  select
                  label={c.coverage}
                  value={range ? 'range' : 'entire'}
                  onChange={(e) => setRange(e.target.value === 'range')}
                >
                  <MenuItem value="entire">{c.entire}</MenuItem>
                  <MenuItem value="range">{c.range}</MenuItem>
                </TextField>
                {range &&
                  [c.first, c.last].map((label, i) => (
                    <TextField
                      select
                      size="small"
                      key={label}
                      label={label}
                      defaultValue={i ? 8 : 1}
                    >
                      {Array.from({ length: 28 }, (_, k) => (
                        <MenuItem key={k} value={k + 1}>
                          {k + 1}
                        </MenuItem>
                      ))}
                    </TextField>
                  ))}
              </>
            )}
          </Panel>
          {!managed && (
            <Panel rows title={c.history} icon={Footprints}>
              <TextField
                required={generate}
                size="small"
                type="file"
                label={c.gpx}
                sx={{
                  '& .MuiInputLabel-root': {
                    color: adminColor('provenance', 'recorded'),
                  },
                }}
                slotProps={{
                  inputLabel: { shrink: true },
                  htmlInput: { accept: '.gpx' },
                }}
              />
              {!generate && (
                <TextField
                  size="small"
                  type="file"
                  label={c.kml}
                  sx={{ '& .MuiInputLabel-root': { color: adminColor('provenance', 'mapshare') } }}
                  slotProps={{ inputLabel: { shrink: true }, htmlInput: { accept: '.kml' } }}
                />
              )}
            </Panel>
          )}
        </Panels>
        <Button variant="contained" type="submit">
          {c.review}
        </Button>
      </Stack>
      <Dialog open={preview} onClose={() => setPreview(false)}>
        <DialogTitle>{c.draft}</DialogTitle>
        <DialogContent>
          <Typography>{title}</Typography>
          <Typography color="text.secondary">
            {managed ? c.managed : c.retrospective} · {managed ? c.planning : status}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPreview(false)}>{c.back}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
