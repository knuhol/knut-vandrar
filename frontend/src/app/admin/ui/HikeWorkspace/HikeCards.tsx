import { useEffect, useRef, useState } from 'react'
import { Button, Stack, Typography } from '@mui/material'
import { Backpack, FileDown, Link as LinkIcon, LayoutList, Map, Route, Video } from 'lucide-react'
import { Fields } from '../Fields'
import { Panel, MasterDetail, RecordEntry, listingScrollSx } from './Panels'
import {
  arrayItemSchema,
  cardTypeLabel,
  initialValue,
  record,
  text,
  type Json,
  type Schema,
} from '@/admin/resources'
import type { FieldContext } from '@/admin/fieldConditions'
import messages from '@/admin/messages/en.json'

const icons: Partial<Record<string, typeof LinkIcon>> = {
  equipment: Backpack,
  gpx_collection: FileDown,
  route: Map,
  progress: Route,
  youtube_video: Video,
  social_feed: LinkIcon,
}

export function HikeCards({
  schema,
  value,
  context,
  issues,
  onChange,
}: {
  schema: Schema
  value: Json
  context: FieldContext
  issues: Record<string, string>
  onChange: (cards: Json[]) => void
}) {
  const cards = Array.isArray(value) ? value : []
  const [picked, setPicked] = useState(0)
  const selected = Math.min(picked, cards.length - 1)
  const container = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = container.current
    function reveal(event: Event) {
      if (event.target instanceof HTMLElement) {
        const row = event.target.closest<HTMLElement>('[data-card-index]')
        if (row) {
          setPicked(Number(row.dataset.cardIndex))
        }
      }
    }
    root?.addEventListener('admin-reveal-error', reveal)
    return () => root?.removeEventListener('admin-reveal-error', reveal)
  }, [])
  const addition = arrayItemSchema(schema, cards)
  return (
    <div ref={container} data-field="cards">
      <MasterDetail>
        <Panel title={messages.hikeEditor.cardList} icon={LayoutList}>
          <Button
            variant="outlined"
            disabled={!addition.oneOf?.length}
            onClick={() => {
              onChange([...cards, initialValue(addition)])
              setPicked(cards.length)
            }}
          >
            {messages.hikeEditor.addCard}
          </Button>
          {!addition.oneOf?.length && (
            <Typography variant="caption">{messages.persistence.addLimit}</Typography>
          )}
          <Stack sx={listingScrollSx}>
            {cards.map((entry, index) => {
              const kind = text(record(entry).type)
              const invalid = Object.keys(issues).some((path) =>
                path.startsWith('cards.' + String(index) + '.'),
              )
              const Icon = icons[kind] ?? LinkIcon
              return (
                <RecordEntry
                  key={index}
                  selected={index === selected}
                  onClick={() => {
                    setPicked(index)
                  }}
                >
                  <Icon size={18} />
                  <Stack minWidth={0}>
                    <Typography>{cardTypeLabel(kind)}</Typography>
                    {invalid && (
                      <Typography color="error" variant="body2">
                        {messages.persistence.invalid}
                      </Typography>
                    )}
                    <Typography noWrap color="text.secondary" variant="body2">
                      {text(record(entry).url)}
                    </Typography>
                  </Stack>
                </RecordEntry>
              )
            })}
          </Stack>
        </Panel>
        <Panel rows title={messages.hikeEditor.cardSettings} icon={LinkIcon}>
          {issues.cards && <Typography color="error">{issues.cards}</Typography>}
          {cards.map((entry, index) => (
            <div
              key={index}
              hidden={index !== selected}
              data-card-index={index}
              data-field={'cards.' + String(index)}
            >
              <Stack gap={1}>
                <Fields
                  bare
                  schema={arrayItemSchema(schema, cards, index)}
                  value={entry}
                  context={context}
                  path={'cards.' + String(index)}
                  issues={issues}
                  label={messages.hikeEditor.cardSettings}
                  required
                  onChange={(next) => {
                    onChange(cards.map((card, pos) => (pos === index ? next : card)))
                  }}
                />
                <Button
                  color="error"
                  variant="outlined"
                  onClick={() => {
                    onChange(cards.filter((_, pos) => pos !== index))
                    setPicked(Math.max(0, index - 1))
                  }}
                >
                  {messages.hikeEditor.deleteCard}
                </Button>
              </Stack>
            </div>
          ))}
        </Panel>
      </MasterDetail>
    </div>
  )
}
