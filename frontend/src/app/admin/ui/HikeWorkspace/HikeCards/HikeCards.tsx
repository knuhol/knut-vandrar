import { useEffect, useRef, useState } from 'react'
import { Button, Stack, Typography } from '@mui/material'
import {
  IconBackpack,
  IconFileDownload,
  IconLink,
  IconLayoutList,
  IconMap2,
  IconRoute,
  IconVideo,
  type TablerIcon,
} from '@tabler/icons-react'
import { Fields } from '../../Fields/Fields'
import { EditorFieldStack } from '../../EditorFieldRow/EditorFieldRow'
import { Panel, MasterDetail, RecordEntry, RecordList } from '../../EditorPanels/EditorPanels'
import styles from './HikeCards.module.scss'
import {
  arrayItemSchema,
  cardTypeLabel,
  initialValue,
  record,
  text,
  valuesEqual,
  type Json,
  type Schema,
} from '@/admin/resources'
import type { FieldContext } from '@/admin/fieldConditions'
import messages from '@/admin/messages/en.json'

const icons: Partial<Record<string, TablerIcon>> = {
  equipment: IconBackpack,
  gpx_collection: IconFileDownload,
  route: IconMap2,
  progress: IconRoute,
  youtube_video: IconVideo,
  social_feed: IconLink,
}

export function HikeCards({
  schema,
  baseline,
  value,
  context,
  issues,
  onChange,
}: {
  baseline?: Json
  schema: Schema
  value: Json
  context: FieldContext
  issues: Record<string, string>
  onChange: (cards: Json[]) => void
}) {
  const cards = Array.isArray(value) ? value : []
  const saved = Array.isArray(baseline) ? baseline : []
  const savedByType = new Map(saved.map((card) => [record(card).type, card]))
  const modified = (card: Json) => !valuesEqual(card, savedByType.get(record(card).type) ?? null)
  const collectionChanged = !valuesEqual(
    cards.map((card) => record(card).type),
    saved.map((card) => record(card).type),
  )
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
        <Panel dirty={collectionChanged} title={messages.hikeEditor.cardList} icon={IconLayoutList}>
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
          <RecordList>
            {cards.map((entry, index) => {
              const kind = text(record(entry).type)
              const invalid = Object.keys(issues).some((path) =>
                path.startsWith('cards.' + String(index) + '.'),
              )
              const Icon = icons[kind] ?? IconLink

              return (
                <RecordEntry
                  key={index}
                  dirty={modified(entry)}
                  selected={index === selected}
                  onClick={() => {
                    setPicked(index)
                  }}
                >
                  <Icon size={18} />
                  <Stack className={styles.title}>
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
          </RecordList>
        </Panel>
        <Panel
          dirty={selected >= 0 && modified(cards[selected])}
          formWidth="wide"
          title={messages.hikeEditor.cardSettings}
          icon={IconLink}
        >
          {issues.cards && <Typography color="error">{issues.cards}</Typography>}
          {cards.map((entry, index) => (
            <div
              key={index}
              hidden={index !== selected}
              data-card-index={index}
              data-field={'cards.' + String(index)}
            >
              <EditorFieldStack>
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
              </EditorFieldStack>
            </div>
          ))}
        </Panel>
      </MasterDetail>
    </div>
  )
}
