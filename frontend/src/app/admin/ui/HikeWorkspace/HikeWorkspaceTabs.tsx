import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Box, Stack, Tab, Tabs } from '@mui/material'
import messages from '@/admin/messages/en.json'

const labels = messages.hikeEditor
const tabs = [
  ['editor', labels.editorTab],
  ['translations', labels.hikeTranslations],
  ['geographic-label-translations', labels.geoTranslations],
] as const
type WorkspaceTab = (typeof tabs)[number][0]

function currentTab(initial: WorkspaceTab): WorkspaceTab {
  const fragment = window.location.hash.slice(1)
  if (!fragment) {
    return initial
  }
  return tabs.find(([key]) => key === fragment)?.[0] ?? 'editor'
}

export function HikeWorkspaceTabs({
  initial,
  editor,
  translations,
  geography,
  header,
  onPaneReady,
}: {
  initial: WorkspaceTab
  onPaneReady: () => void
  header: ReactNode
  editor: ReactNode
  translations: ReactNode
  geography: ReactNode
}) {
  const initialTab = useRef(initial)
  const [active, setActive] = useState<WorkspaceTab>('editor')
  const [visited, setVisited] = useState<Partial<Record<WorkspaceTab, boolean>>>({ editor: true })
  useEffect(() => {
    function sync() {
      const tab = currentTab(initialTab.current)
      setActive(tab)
      setVisited((previous) => (previous[tab] ? previous : { ...previous, [tab]: true }))
    }
    sync()
    window.addEventListener('hashchange', sync)
    return () => {
      window.removeEventListener('hashchange', sync)
    }
  }, [])
  useEffect(() => {
    onPaneReady()
  }, [active, onPaneReady])
  const contents = { editor, translations, 'geographic-label-translations': geography }
  return (
    <Stack gap={1.5}>
      {header}
      <Tabs
        aria-label={labels.editorTab}
        value={active}
        variant="scrollable"
        onChange={(_, key: WorkspaceTab) => {
          window.location.hash = key === 'editor' ? 'journey' : key
        }}
      >
        {tabs.map(([key, label]) => (
          <Tab
            key={key}
            value={key}
            label={label}
            id={'tab-' + key}
            aria-controls={'pane-' + key}
          />
        ))}
      </Tabs>
      {tabs.map(([key]) => (
        <Box
          key={key}
          role="tabpanel"
          hidden={active !== key}
          id={'pane-' + key}
          aria-labelledby={'tab-' + key}
          sx={{ minWidth: 0 }}
        >
          {visited[key] && contents[key]}
        </Box>
      ))}
    </Stack>
  )
}
