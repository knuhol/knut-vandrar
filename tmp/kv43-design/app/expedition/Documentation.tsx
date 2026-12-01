'use client'

import { useState } from 'react'
import {
  Box,
  Button,
  ButtonBase,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogActions,
  Stack,
  Typography,
} from '@mui/material'
import {
  Award,
  Backpack,
  Camera,
  Compass,
  ExternalLink,
  FileDown,
  Image as ImageIcon,
  Images,
  LayoutList,
  Link as LinkIcon,
  Map,
  Mountain,
  Route,
  Ruler,
  Snowflake,
  Tent,
  Trophy,
  Video,
} from 'lucide-react'
import { Panel } from '../General'
import {
  Columns,
  Field,
  PickList,
  RecordKey,
  Row,
  TextEntry,
  fieldGrid,
} from './Presentation'
import { milestones, photos } from './Sample'
import { adminColor } from '@/admin/palette'
import c from '../../admin/messages/workspace.en.json'

const cards = [
  { kind: c.equipment, Icon: Backpack, url: 'https://example.org/bergslagsleden/autumn-kit' },
  { kind: c.gpx, Icon: FileDown, url: 'https://example.org/bergslagsleden/stage-files' },
  { kind: c.routeLink, Icon: Map, url: 'https://example.org/bergslagsleden/route' },
  { kind: c.progressLink, Icon: Route, url: 'https://example.org/bergslagsleden/progress' },
  { kind: c.social, Icon: ExternalLink, url: 'https://example.org/bergslagsleden/field-notes' },
  { kind: c.video, Icon: Video, url: 'https://youtu.be/EXAMPLE2027' },
]
export function InformationCards() {
  const [index, setIndex] = useState(0)
  const card = cards[index]
  return (
    <Columns ratio="minmax(0,.8fr) minmax(0,1.2fr)">
      <Panel title={c.cardList} icon={<LayoutList size={19} />}>
        <PickList
          entries={cards.map(({ kind, Icon, url }) => ({
            name: kind,
            detail: new URL(url).pathname.split('/').pop()!,
            icon: <Icon size={18} />,
          }))}
          selected={index}
          select={setIndex}
        />
      </Panel>
      <Panel title={c.cardSettings} icon={<LinkIcon size={19} />}>
        <RecordKey.Provider value={card.kind}>
          <Box sx={fieldGrid}>
            <Row label={c.cardType}>
              <Stack direction="row" gap={1} alignItems="center">
                <card.Icon size={18} />
                {card.kind}
              </Stack>
            </Row>
            <Row label={c.destination}>
              <Field label={c.destination} initial={card.url} type="url" />
            </Row>
          </Box>
        </RecordKey.Provider>
      </Panel>
    </Columns>
  )
}
function PhotoImage({ index, height }: { index: number; height: number }) {
  const photo = photos[index]
  return (
    <Box
      component="img"
      src={'/expedition/' + photo.id + '.jpg'}
      alt={photo.caption.en}
      sx={{ display: 'block', width: '100%', height, objectFit: 'cover', borderRadius: 1 }}
    />
  )
}
export function Photos() {
  const [index, setIndex] = useState(1)
  const [lightbox, setLightbox] = useState<number | null>(null)
  const photo = photos[index]
  return (
    <Columns ratio="minmax(0,.76fr) minmax(0,1.24fr)">
      <Panel title={c.cover} icon={<ImageIcon size={19} />}>
        <Stack gap={1.5}>
          <ButtonBase
            aria-label={c.inspectPhoto + ' · ' + photos[0].name}
            onClick={() => setLightbox(0)}
            sx={{ display: 'block', width: '100%' }}
          >
            <PhotoImage index={0} height={210} />
          </ButtonBase>
          <Typography variant="listingRelationship">{photos[0].caption.en}</Typography>
          <Box sx={fieldGrid}>
            <Row label={c.filename}>{photos[0].file}</Row>
            <Row label={c.capture}>{photos[0].date}</Row>
          </Box>
        </Stack>
      </Panel>
      <Stack gap={1.5}>
        <Panel title={c.gallery} icon={<Images size={19} />}>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4,minmax(0,1fr))', gap: 1 }}>
            {photos.map((item, i) => (
              <ButtonBase
                key={item.id}
                aria-label={c.gallerySelect + ' · ' + item.name}
                aria-pressed={i === index}
                onClick={() => setIndex(i)}
                sx={{
                  display: 'block',
                  textAlign: 'start',
                  p: 0.5,
                  border: 1,
                  borderRadius: 1,
                  borderColor: i === index ? 'primary.main' : 'divider',
                  bgcolor: i === index ? 'action.selected' : undefined,
                }}
              >
                <PhotoImage index={i} height={64} />
                <Typography variant="body2" noWrap sx={{ mt: 0.5 }}>
                  {i + 1}. {item.name}
                </Typography>
              </ButtonBase>
            ))}
          </Box>
        </Panel>
        <Panel title={c.photoDetail} icon={<Camera size={19} />}>
          <RecordKey.Provider value={photo.id}>
            <Stack gap={1}>
              <Typography variant="body2" color="text.secondary">
                {photo.file} · {photo.date}
              </Typography>
              <TextEntry label={c.caption} initial={photo.caption} />
              <TextEntry label={c.description} initial={photo.description} rows={2} />
              <Box sx={fieldGrid}>
                <Row label={c.order}>
                  <Field label={c.order} initial={String(index + 1)} type="number" />
                </Row>
              </Box>
            </Stack>
          </RecordKey.Provider>
        </Panel>
      </Stack>
      <Dialog
        open={lightbox !== null}
        onClose={() => setLightbox(null)}
        fullWidth
        maxWidth="md"
        aria-labelledby="cover-view-title"
      >
        <DialogTitle id="cover-view-title">{photos[lightbox ?? 0].caption.en}</DialogTitle>
        <DialogContent>
          <Box
            component="img"
            src={'/expedition/' + photos[lightbox ?? 0].id + '.jpg'}
            alt={photos[lightbox ?? 0].caption.en}
            sx={{ width: '100%', maxHeight: '65vh', objectFit: 'contain' }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setLightbox(null)}>{c.close}</Button>
        </DialogActions>
      </Dialog>
    </Columns>
  )
}
const icons = {
  distanceIcon: Ruler,
  tent: Tent,
  trophy: Trophy,
  mountain: Mountain,
  compass: Compass,
  arctic: Snowflake,
  backpack: Backpack,
}
export function Achievements() {
  const [index, setIndex] = useState(0)
  const item = milestones[index]
  return (
    <Columns ratio="minmax(0,.8fr) minmax(0,1.2fr)">
      <Panel title={c.milestones} icon={<Award size={19} />}>
        <PickList
          entries={milestones.map(({ icon, title }, i) => ({
            name: title.en,
            detail: i + 1 + ' · ' + c[icon],
            icon: (
              <Box
                component={icons[icon]}
                size={23}
                sx={{ color: adminColor('entity', 'achievement') }}
              />
            ),
          }))}
          selected={index}
          select={setIndex}
        />
      </Panel>
      <Panel title={c.achievementDetails} icon={<Trophy size={19} />}>
        <RecordKey.Provider value={item.title.en}>
          <Stack spacing={1.25}>
            <Box sx={fieldGrid}>
              <Row label={c.icon}>
                <Field
                  label={c.icon}
                  initial={c[item.icon]}
                  options={Object.keys(icons).map((key) => c[key as keyof typeof icons])}
                />
              </Row>
              <Row label={c.order}>
                <Field label={c.order} initial={String(index + 1)} type="number" />
              </Row>
            </Box>
            <TextEntry label={c.title} initial={item.title} />
            <TextEntry label={c.description} initial={item.description} rows={3} />
          </Stack>
        </RecordKey.Provider>
      </Panel>
    </Columns>
  )
}
