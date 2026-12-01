import { Alert, Button, Stack } from '@mui/material'
import messages from '@/admin/messages/en.json'
import { fieldAt, type EditState } from '@/admin/persistence'

export function FieldConflicts({
  state,
  paths = state.conflicts,
  resolve,
}: {
  state: EditState
  paths?: string[][]
  resolve: (path: string[], useSaved: boolean) => void
}) {
  const labels = messages.persistence
  return paths.map((path) => (
    <Stack key={JSON.stringify(path)} spacing={1}>
      <Alert severity="warning">
        {labels.conflict} · {path.join('.')}
        {path.at(-1) !== 'password' && (
          <>
            <br />
            {labels.localValue} · {JSON.stringify(fieldAt(state.value, path))}
            <br />
            {labels.savedValue} · {JSON.stringify(fieldAt(state.baseline, path))}
          </>
        )}
      </Alert>
      <Stack direction="row">
        <Button
          onClick={() => {
            resolve(path, false)
          }}
        >
          {labels.keepMine}
        </Button>
        <Button
          onClick={() => {
            resolve(path, true)
          }}
        >
          {labels.useSaved}
        </Button>
      </Stack>
    </Stack>
  ))
}
