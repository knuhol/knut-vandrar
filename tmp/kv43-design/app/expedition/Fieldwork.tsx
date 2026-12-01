'use client'

import { useState } from 'react'
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material'
import {
  Check,
  CircleDot,
  Clock,
  FileInput,
  ListChecks,
  MapPin,
  Radio,
  Tent,
  Waypoints,
} from 'lucide-react'
import { Panel } from '../General'
import common from '@/admin/messages/en.json'
import {
  Columns,
  Field,
  PickList,
  RecordKey,
  Row,
  SourceMark,
  Value,
  fieldGrid,
  useSample,
} from './Presentation'
import { stages, stays } from './Sample'
import c from '../../admin/messages/workspace.en.json'

const insetTable = {
  '& th': { color: 'text.secondary', fontWeight: 500 },
  '& td,& th': { px: 1, py: 0.875 },
  '& tr:last-child td': { borderBottom: 0 },
}
const feed = [
  { time: '14 Sep · 12:40', event: 'Position received south of Sixtorp', source: 'inReach' },
  { time: '14 Sep · 08:25', event: 'Departure from Svartå detected', source: 'inReach' },
  { time: '13 Sep · 20:05', event: 'Recorded track added for stages 17–16', source: 'recorded' },
] as const
const files = {
  GPX: { name: 'tiveden-stages-17-16.gpx', points: '2,486', range: '10–11 Sep' },
  KML: { name: 'mapshare-10-13-sep.kml', points: '152', range: '10–13 Sep' },
}
export function Tracking() {
  const [dialog, setDialog] = useState(false)
  const [format, setFormat] = useState<'GPX' | 'KML'>('GPX')
  const file = files[format]
  return (
    <Stack gap={1.5}>
      <Columns>
        <Panel title={c.liveFeed} icon={<Radio size={19} />}>
          <Box sx={fieldGrid}>
            <Row label={c.device}>
              <Value source="inReach">Garmin inReach Mini 2</Value>
            </Row>
            <Row label={c.lastFix}>
              <Value source="inReach">14 Sep · 12:40</Value>
            </Row>
            <Row label={c.interval}>
              <Field label={c.interval} initial="10 min" options={['5 min', '10 min', '30 min']} />
            </Row>
          </Box>
        </Panel>
        <Panel title={c.historical} icon={<FileInput size={19} />}>
          <Stack gap={1.25}>
            <Box sx={fieldGrid}>
              <Row label={c.file}>
                <Value source="recorded">{files.GPX.name}</Value>
              </Row>
              <Row label={c.coverage}>
                {files.GPX.range} · {files.GPX.points} {c.pointCount.toLowerCase()}
              </Row>
            </Box>
            <Button
              size="small"
              startIcon={<FileInput size={16} />}
              onClick={() => setDialog(true)}
            >
              {c.importPreview}
            </Button>
          </Stack>
        </Panel>
      </Columns>
      <Panel title={c.history} icon={<Clock size={19} />}>
        <TableContainer>
          <Table size="small" aria-label={c.history} sx={insetTable}>
            <TableHead>
              <TableRow>
                {[c.time, c.event, c.origin].map((s) => (
                  <TableCell key={s}>{s}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {feed.map((item) => (
                <TableRow key={item.time}>
                  <TableCell>{item.time}</TableCell>
                  <TableCell>{item.event}</TableCell>
                  <TableCell>
                    <Stack direction="row" gap={1} alignItems="center">
                      <SourceMark source={item.source} />
                      {c[item.source]}
                    </Stack>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Panel>
      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        aria-labelledby="sample-import"
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle id="sample-import">{c.importTitle}</DialogTitle>
        <DialogContent>
          <Stack gap={2}>
            <Typography color="text.secondary">{c.importHint}</Typography>
            <Stack direction="row" gap={1}>
              {(['GPX', 'KML'] as const).map((f) => (
                <Button
                  key={f}
                  variant={f === format ? 'contained' : 'outlined'}
                  aria-pressed={f === format}
                  onClick={() => setFormat(f)}
                >
                  {f}
                </Button>
              ))}
            </Stack>
            <Box sx={fieldGrid}>
              <Row label={c.file}>
                <Value source={format === 'GPX' ? 'recorded' : 'inReach'}>{file.name}</Value>
              </Row>
              <Row label={c.coverage}>{file.range}</Row>
              <Row label={c.pointCount}>{file.points}</Row>
            </Box>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog(false)}>{c.close}</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  )
}
function StayDetail({ index }: { index: number }) {
  const stay = stays[index]
  const [dialog, setDialog] = useState(false)
  const [decision, setDecision] = useSample(c.review, stay.reviewed ? c.confirmed : c.presumed)
  return (
    <Panel title={c.stayDetail} icon={<MapPin size={19} />}>
      <Stack gap={1.25}>
        <Box sx={fieldGrid}>
          <Row label={c.name}>
            <Field label={c.name} initial={stay.name} />
          </Row>
          <Row label={c.type}>
            <Field
              label={c.type}
              initial={common.overnightTypes[stay.kind]}
              options={Object.values(common.overnightTypes)}
            />
          </Row>
          <Row label={c.arrived}>
            <Value source={stay.source}>{stay.arrival}</Value>
          </Row>
          <Row label={c.departed}>
            <Value source={stay.source}>{stay.departure}</Value>
          </Row>
          <Row label={c.detect}>
            <Stack direction="row" alignItems="center" gap={1}>
              <SourceMark source={stay.source} />
              {c[stay.source]} · {decision}
            </Stack>
          </Row>
        </Box>
        {!stay.reviewed && (
          <Button variant="contained" size="small" onClick={() => setDialog(true)}>
            {c.review}
          </Button>
        )}
      </Stack>
      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        aria-labelledby="stay-match"
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle id="stay-match">{c.matching}</DialogTitle>
        <DialogContent>
          <Box sx={fieldGrid}>
            <Row label={c.candidate}>Bäckelids vindskydd</Row>
            <Row label={c.distanceFromFix}>24 m</Row>
            <Row label={c.arrived}>{stay.arrival}</Row>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button
            variant="contained"
            onClick={() => {
              setDecision(c.matched)
              setDialog(false)
            }}
          >
            {c.match}
          </Button>
          <Button onClick={() => setDialog(false)}>{c.close}</Button>
        </DialogActions>
      </Dialog>
    </Panel>
  )
}
export function OvernightStays() {
  const [index, setIndex] = useState(1)
  return (
    <Columns ratio="minmax(0,.84fr) minmax(0,1.16fr)">
      <Panel title={c.stayList} icon={<Tent size={19} />}>
        <PickList
          entries={stays.map((stay) => ({
            name: stay.name,
            detail:
              stay.date +
              ' · ' +
              common.overnightTypes[stay.kind] +
              ' · ' +
              (stay.reviewed ? c.confirmed : c.presumed),
            icon:
              stay.source === 'manual' ? <Tent size={17} /> : <SourceMark source={stay.source} />,
          }))}
          selected={index}
          select={setIndex}
        />
      </Panel>
      <RecordKey.Provider value={stays[index].name}>
        <StayDetail index={index} />
      </RecordKey.Provider>
    </Columns>
  )
}
function StageDetail({ index }: { index: number }) {
  const stage = stages[index]
  const [choice] = useSample(c.correction, c.autoResult)
  return (
    <Panel title={c.stageDetail} icon={<ListChecks size={19} />}>
      <Stack gap={1.25}>
        <Typography fontWeight={500}>
          {stage.n}. {stage.from} → {stage.to}
        </Typography>
        <Box sx={fieldGrid}>
          <Row label={c.distance}>
            <Value source="template">{stage.km} km</Value>
          </Row>
          <Row label={c.observed}>
            <Value source={stage.source} future={!stage.finish}>
              {stage.finish || c.waiting}
            </Value>
          </Row>
          <Row label={c.correction}>
            <Field
              label={c.correction}
              initial={c.autoResult}
              options={[c.autoResult, c.complete, c.skip]}
            />
          </Row>
          {choice === c.complete && (
            <Row label={c.finishDate}>
              <Field label={c.finishDate} type="date" initial={'2027-09-' + String(10 + index)} />
            </Row>
          )}
        </Box>
      </Stack>
    </Panel>
  )
}
export function Stages() {
  const [index, setIndex] = useState(3)
  return (
    <Columns ratio="minmax(0,1.4fr) minmax(0,1fr)">
      <Panel title={c.itinerary} icon={<Waypoints size={19} />}>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          {c.stagesCaption}
        </Typography>
        <TableContainer>
          <Table aria-label={c.itinerary} size="small" sx={insetTable}>
            <TableHead>
              <TableRow>
                {[c.stage, c.segment, c.plan, c.result].map((label) => (
                  <TableCell key={label}>{label}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {stages.map((s, i) => (
                <TableRow selected={i === index} key={s.n}>
                  <TableCell>
                    <Button
                      aria-label={c.stage + ' ' + s.n}
                      aria-pressed={i === index}
                      variant={i === index ? 'contained' : 'outlined'}
                      size="small"
                      sx={{ minWidth: 36 }}
                      onClick={() => setIndex(i)}
                    >
                      {s.n}
                    </Button>
                  </TableCell>
                  <TableCell>
                    {s.from} → {s.to}
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{s.date}</TableCell>
                  <TableCell>
                    <Stack direction="row" alignItems="center" gap={0.5}>
                      {s.status === 'complete' ? (
                        <Check size={15} />
                      ) : s.status === 'underway' ? (
                        <CircleDot size={15} />
                      ) : (
                        <Clock size={15} />
                      )}
                      <span>{c[s.status]}</span>
                    </Stack>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Panel>
      <RecordKey.Provider value={String(stages[index].n)}>
        <StageDetail index={index} />
      </RecordKey.Provider>
    </Columns>
  )
}
