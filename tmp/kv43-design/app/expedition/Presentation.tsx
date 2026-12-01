'use client'

import { createContext, useContext, useId, useState, type ReactNode } from 'react'
import {
  Badge,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  List,
  ListItemButton,
  MenuItem,
  Popover,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import { Footprints, Pencil, Satellite, Waypoints } from 'lucide-react'
import { LanguageIndicator } from '@/app/admin/ui/LanguageIndicator'
import { PersistenceControls } from '@/app/admin/ui/PersistenceControls'
import { EditorSection } from '@/app/admin/ui/EditorSection'
import { adminColor } from '@/admin/palette'
import messages from '@/admin/messages/en.json'
import type { Readiness } from '@/admin/editorStructure'
import c from '../../admin/messages/workspace.en.json'
import type { Copy } from './Sample'

const EditContext = createContext<{
  values: Record<string, string>
  change: (key: string, initial: string, value: string) => void
} | null>(null)
export const RecordKey = createContext('')
export function useSample(key: string, initial: string) {
  const scope = useContext(EditContext)!
  const path = useContext(RecordKey) + '/' + key
  return [
    scope.values[path] ?? initial,
    (value: string) => scope.change(path, initial, value),
  ] as const
}
export function SampleSection({
  id,
  title,
  progress,
  children,
}: {
  id: string
  title: string
  progress: Readiness
  children: ReactNode
}) {
  const [values, setValues] = useState<Record<string, string>>({})
  const dirty = Object.keys(values).length > 0
  function change(key: string, initial: string, value: string) {
    setValues((previous) => {
      const next = { ...previous }
      if (initial === value) delete next[key]
      else next[key] = value
      return next
    })
  }
  return (
    <EditorSection sectionId={id} title={title} progress={progress} dirty={dirty || undefined}>
      <EditContext.Provider value={{ values, change }}>
        <Stack spacing={1.5}>
          {children}
          <PersistenceControls
            automatic
            signature={dirty ? 'preview' : ''}
            blocked={dirty}
            reason={dirty ? c.previewEdit : undefined}
            onSave={() => {}}
          />
        </Stack>
      </EditContext.Provider>
    </EditorSection>
  )
}
export function Columns({ children, ratio = '1fr 1fr' }: { children: ReactNode; ratio?: string }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: 'minmax(0,1fr)', md: ratio },
        alignItems: 'stretch',
        gap: 1.5,
        '& > *': { minWidth: 0 },
      }}
    >
      {children}
    </Box>
  )
}
export const fieldGrid = {
  display: 'grid',
  gridTemplateColumns: 'minmax(6rem, 27%) minmax(0,1fr)',
  alignItems: 'center',
  columnGap: 1.25,
  rowGap: 1,
}
export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <Typography color="text.secondary" fontWeight={500}>
        {label}
      </Typography>
      <Box sx={{ minWidth: 0 }}>{children}</Box>
    </>
  )
}
export function Field({
  label,
  initial,
  options,
  rows,
  type,
}: {
  label: string
  initial: string
  options?: readonly string[]
  rows?: number
  type?: string
}) {
  const [value, setValue] = useSample(label, initial)
  return (
    <TextField
      size="small"
      type={type}
      select={Boolean(options)}
      multiline={Boolean(rows)}
      rows={rows}
      value={value}
      onChange={(event) => setValue(event.target.value)}
      slotProps={{
        htmlInput: { 'aria-label': label },
        select: { SelectDisplayProps: { 'aria-label': label } },
      }}
    >
      {options?.map((option) => (
        <MenuItem key={option} value={option}>
          {option}
        </MenuItem>
      ))}
    </TextField>
  )
}
export type Source = 'inReach' | 'template' | 'recorded' | 'manual'
const sourceIcons = { template: Waypoints, recorded: Footprints, inReach: Satellite }
const sourceRole = { template: 'planning', recorded: 'recorded', inReach: 'mapshare' } as const
export function SourceMark({ source }: { source: Source }) {
  if (source === 'manual') return null
  return (
    <Tooltip title={c[source]}>
      <Box
        component={sourceIcons[source]}
        role="img"
        aria-label={c[source]}
        size={17}
        sx={{ flexShrink: 0, color: adminColor('provenance', sourceRole[source]) }}
      />
    </Tooltip>
  )
}
export function Value({
  source,
  children,
  future = false,
}: {
  source?: Source
  children: ReactNode
  future?: boolean
}) {
  return (
    <Stack
      direction="row"
      alignItems="center"
      gap={1}
      sx={{
        minHeight: 36,
        px: 1.25,
        border: future ? '1px dashed' : '1px solid',
        borderRadius: 1,
        borderColor: 'divider',
        background: 'color-mix(in srgb,var(--mui-palette-background-default) 62%,transparent)',
      }}
    >
      {source && <SourceMark source={source} />}
      <Typography
        variant={future ? 'body2' : 'body1'}
        color={future ? 'text.secondary' : 'text.primary'}
      >
        {children}
      </Typography>
    </Stack>
  )
}
export function Metric({ label, initial }: { label: string; initial: string }) {
  const [correcting, setCorrecting] = useState(false)
  const [value, setValue] = useSample(label, initial)
  return (
    <Row label={label}>
      <Stack direction="row" gap={0.75} alignItems="center">
        <Box flex={1}>
          {correcting ? (
            <Field label={label} initial={initial} />
          ) : (
            <Value source={value === initial ? 'template' : 'manual'}>{value}</Value>
          )}
        </Box>
        {correcting ? (
          <Button
            size="small"
            onClick={() => {
              setValue(initial)
              setCorrecting(false)
            }}
          >
            {c.reset}
          </Button>
        ) : (
          <Tooltip title={c.correct.replace('{field}', label)}>
            <IconButton
              size="small"
              aria-label={c.correct.replace('{field}', label)}
              onClick={() => setCorrecting(true)}
            >
              <Pencil size={15} />
            </IconButton>
          </Tooltip>
        )}
      </Stack>
    </Row>
  )
}
export function PickList({
  entries,
  selected,
  select,
}: {
  entries: { name: string; detail: string; icon?: ReactNode }[]
  selected: number
  select: (index: number) => void
}) {
  return (
    <List disablePadding>
      {entries.map(({ name, detail, icon }, i) => (
        <ListItemButton
          key={name}
          selected={i === selected}
          aria-pressed={i === selected}
          onClick={() => select(i)}
          sx={{ gap: 1.5, px: 1.25, py: 1, borderRadius: 1, mb: 0.5 }}
        >
          {icon}
          <Box>
            <Typography variant="listingRelationship">{name}</Typography>
            <Typography variant="body2" color="text.secondary">
              {detail}
            </Typography>
          </Box>
        </ListItemButton>
      ))}
    </List>
  )
}
export function Translations({
  label,
  initial,
  long = false,
}: {
  label: string
  initial: Copy
  long?: boolean
}) {
  const [open, setOpen] = useState<{ language: 'sv' | 'cs'; anchor: HTMLButtonElement } | null>(
    null,
  )
  const [english] = useSample(label, initial.en)
  const heading = useId()
  const name = (language: 'sv' | 'cs') =>
    c.translation
      .replace('{language}', messages.entityList.languages[language])
      .replace('{field}', label)
  const title = open ? name(open.language) : ''
  const content = open && (
    <RecordKey.Consumer>
      {(prefix) => (
        <RecordKey.Provider value={prefix + '/translation/' + open.language}>
          <Field label={label} initial={initial[open.language]} rows={long ? 9 : undefined} />
        </RecordKey.Provider>
      )}
    </RecordKey.Consumer>
  )
  return (
    <Stack direction="row" gap={0.25} alignItems="center">
      {(['sv', 'cs'] as const).map((language) => (
        <Tooltip title={name(language)} key={language}>
          <IconButton
            size="small"
            aria-label={name(language)}
            aria-haspopup="dialog"
            onClick={(event) => setOpen({ language, anchor: event.currentTarget })}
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
      {long ? (
        <Dialog
          open={Boolean(open)}
          onClose={() => setOpen(null)}
          aria-labelledby={heading}
          maxWidth="md"
          fullWidth
        >
          <DialogTitle id={heading}>{title}</DialogTitle>
          <DialogContent>
            <Columns>
              <Stack gap={1}>
                <Typography color="text.secondary">{c.source}</Typography>
                <TextField
                  size="small"
                  multiline
                  rows={9}
                  value={english}
                  slotProps={{ input: { readOnly: true }, htmlInput: { 'aria-label': c.source } }}
                />
              </Stack>
              <Stack gap={1}>
                <Typography color="text.secondary">
                  {open && messages.entityList.languages[open.language]}
                </Typography>
                {content}
              </Stack>
            </Columns>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setOpen(null)}>{c.close}</Button>
          </DialogActions>
        </Dialog>
      ) : (
        <Popover
          open={Boolean(open)}
          anchorEl={open?.anchor}
          onClose={() => setOpen(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
          slotProps={{ paper: { role: 'dialog', 'aria-labelledby': heading } }}
        >
          <Stack spacing={1.5} sx={{ p: 2, width: 350, maxWidth: '90vw' }}>
            <Typography id={heading} variant="subtitle1">
              {title}
            </Typography>
            {content}
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography variant="body2" sx={{ color: adminColor('readiness', 'ready') }}>
                {messages.translationReviewLabels.approved}
              </Typography>
              <Button size="small" onClick={() => setOpen(null)}>
                {c.close}
              </Button>
            </Stack>
          </Stack>
        </Popover>
      )}
    </Stack>
  )
}
export function TextEntry({
  label,
  initial,
  rows,
}: {
  label: string
  initial: Copy
  rows?: number
}) {
  return (
    <Stack gap={0.5}>
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Typography color="text.secondary" fontWeight={500}>
          {label}
        </Typography>
        <Translations label={label} initial={initial} long={Boolean(rows)} />
      </Stack>
      <Field label={label} initial={initial.en} rows={rows} />
    </Stack>
  )
}
