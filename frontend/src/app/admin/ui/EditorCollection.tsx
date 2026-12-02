import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Box, Button, IconButton, Stack, Tooltip, Typography } from '@mui/material'
import { List, Pencil, X } from 'lucide-react'

import { EditorFieldRow, EditorFieldStack, sharedInputWidth } from './EditorFieldRow'
import { CollectionList, MasterDetail, Panel, RecordEntry, RecordText } from './EditorPanels'
import { recordEntrySx } from './listingPresentation'
import messages from '@/admin/messages/en.json'

type Entry = {
  index: number
  name: string
  dirty: boolean
  invalid: boolean
  fields: ReactNode
}

export function EditorCollection({
  path,
  title,
  addLabel,
  canAdd,
  entries,
  complex,
  onAdd,
  onRemove,
}: {
  path: string
  title: string
  addLabel: string
  canAdd: boolean
  entries: Entry[]
  complex: boolean
  onAdd: () => number
  onRemove: (index: number) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const [picked, setPicked] = useState<number>()
  const selection = entries.find(({ index }) => index === picked) ?? entries.at(0)
  useEffect(() => {
    const node = root.current
    function reveal(event: Event) {
      if (!(event.target instanceof HTMLElement)) {
        return
      }
      const entry = event.target.closest<HTMLElement>('[data-collection-entry]')
      if (entry?.closest('[data-editor-collection]') === node) {
        setPicked(Number(entry.dataset.collectionEntry))
      }
    }
    node?.addEventListener('admin-reveal-error', reveal)
    return () => node?.removeEventListener('admin-reveal-error', reveal)
  }, [])

  const add = (
    <Button
      variant="outlined"
      disabled={!canAdd}
      onClick={() => {
        const index = onAdd()
        if (complex) {
          setPicked(index)
        }
      }}
    >
      {addLabel}
    </Button>
  )
  const limit = !canAdd && (
    <Typography variant="caption" color="text.secondary">
      {messages.persistence.addLimit}
    </Typography>
  )
  function remove(entry: Entry) {
    onRemove(entry.index)
    setPicked(entry.index)
  }
  return (
    <Box
      ref={root}
      data-editor-collection
      onInvalid={(event) => {
        const input = event.target
        if (!(
          input instanceof HTMLInputElement ||
          input instanceof HTMLTextAreaElement ||
          input instanceof HTMLSelectElement
        )) {
          return
        }
        const entry = input.closest<HTMLElement>('[data-collection-entry]')
        if (!entry || entry.closest('[data-editor-collection]') !== root.current || !entry.hidden) {
          return
        }
        const first = [...(input.form?.elements ?? [])].find(
          (element) =>
            (element instanceof HTMLInputElement ||
              element instanceof HTMLTextAreaElement ||
              element instanceof HTMLSelectElement) &&
            element.willValidate &&
            !element.validity.valid,
        )
        if (input === first) {
          event.preventDefault()
          setPicked(Number(entry.dataset.collectionEntry))
          requestAnimationFrame(() => {
            input.focus()
          })
        }
      }}
    >
      {complex ? (
        <MasterDetail>
          <CollectionList title={title} icon={List} action={add}>
            {entries.map((entry) => (
              <RecordEntry
                key={entry.index}
                selected={selection?.index === entry.index}
                dirty={entry.dirty}
                onClick={() => {
                  setPicked(entry.index)
                }}
              >
                <RecordText primary={entry.name} invalid={entry.invalid} />
              </RecordEntry>
            ))}
            {limit}
          </CollectionList>
          {selection && (
            <Panel title={selection.name} icon={Pencil} dirty={selection.dirty}>
              {entries.map((entry) => (
                <Stack
                  key={entry.index}
                  data-field={path + '.' + String(entry.index)}
                  data-collection-entry={entry.index}
                  hidden={entry.index !== selection.index}
                  gap={1}
                  sx={{ '&[hidden]': { display: 'none' } }}
                >
                  {entry.fields}
                  <Button
                    variant="outlined"
                    color="error"
                    onClick={() => {
                      remove(entry)
                    }}
                  >
                    {messages.remove}
                  </Button>
                </Stack>
              ))}
            </Panel>
          )}
        </MasterDetail>
      ) : (
        <EditorFieldStack>
          {add}
          <Stack component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
            {entries.map((entry) => {
              const removeLabel = messages.collection.removeValue.replace('{value}', entry.name)
              return (
                <Stack
                  key={entry.index}
                  component="li"
                  direction="row"
                  alignItems="center"
                  gap={1}
                  data-field={path + '.' + String(entry.index)}
                  data-collection-entry={entry.index}
                  sx={{
                    ...recordEntrySx(false),
                    width: 'fit-content',
                    maxWidth: '100%',
                    '& > [data-editor-field-row]': {
                      flex: '1 1 auto',
                      width: sharedInputWidth,
                      minWidth: 0,
                    },
                  }}
                >
                  <EditorFieldRow labelHidden>{entry.fields}</EditorFieldRow>
                  <Tooltip title={removeLabel}>
                    <IconButton
                      color="error"
                      aria-label={removeLabel}
                      sx={{ flexShrink: 0 }}
                      onClick={() => {
                        remove(entry)
                      }}
                    >
                      <X size={18} aria-hidden />
                    </IconButton>
                  </Tooltip>
                </Stack>
              )
            })}
          </Stack>
          {limit}
        </EditorFieldStack>
      )}
    </Box>
  )
}
