import { useRef, useState, type ReactNode } from 'react'
import { Stack } from '@mui/material'
import { PersistenceControls } from './PersistenceControls'
import { ApiError } from '@/admin/client'
import { saveFormShortcut } from '@/admin/shortcuts'
import messages from '@/admin/messages/en.json'

const labels = messages.persistence
export interface FieldIssue {
  path: string[]
  message: string
}

export function revealIssues(issues: FieldIssue[], section?: string | HTMLElement) {
  const panel = typeof section === 'string' ? document.getElementById(section) : section
  const fields = [...(panel ?? document).querySelectorAll<HTMLElement>('[data-field]')]
  const paths = issues.map((issue) => issue.path.join('.'))
  // DOM order is the KV-41 section and field order, independent of server error order.
  const target =
    fields.find((field) => paths.includes(field.dataset.field ?? '')) ??
    fields.find((field) =>
      paths.some((path) => path.startsWith((field.dataset.field ?? '') + '.')),
    ) ??
    panel
  if (target && !target.closest('[data-admin-section]')) {
    target.querySelector<HTMLElement>('input, textarea, select, [role=combobox]')?.focus()
    return
  }
  target?.dispatchEvent(new CustomEvent('admin-reveal-error', { bubbles: true }))
}

/** Specialist forms use the same path-based feedback as schema-driven sections. */
export function useExplicitFieldErrors(
  section?: string,
  scope?: React.RefObject<HTMLElement | null>,
) {
  const [issues, setIssues] = useState<Record<string, string>>({})
  function outside(current: Record<string, string>, prefix?: string) {
    return prefix
      ? Object.fromEntries(
          Object.entries(current).filter(
            ([key]) => key !== prefix && !key.startsWith(prefix + '.'),
          ),
        )
      : {}
  }
  function assign(found: FieldIssue[], explicit: boolean, prefix?: string) {
    setIssues((current) => ({
      ...outside(current, prefix),
      ...Object.fromEntries(found.map((issue) => [issue.path.join('.'), issue.message])),
    }))
    if (explicit && found.length > 0) {
      requestAnimationFrame(() => {
        revealIssues(found, scope?.current ?? section)
      })
    }
  }
  function report(
    error: unknown,
    explicit = true,
    mapPath?: (path: string[]) => string[],
    prefix?: string,
  ) {
    if (
      !(error instanceof Error) ||
      !('status' in error) ||
      !(error instanceof ApiError) ||
      error.status !== 422 ||
      !error.issues.some((issue) => issue.path.length > 0)
    ) {
      return false
    }
    assign(
      error.issues.map((issue) => ({ ...issue, path: mapPath ? mapPath(issue.path) : issue.path })),
      explicit,
      prefix,
    )
    return true
  }
  function validate(form: HTMLFormElement | null, explicit: boolean) {
    const found = invalidFields(form)
    assign(found, explicit)
    return found.length === 0
  }
  function field(path: string) {
    return { 'data-field': path, error: Boolean(issues[path]), helperText: issues[path] }
  }
  return {
    issues,
    assign,
    validate,
    field,
    report,
    clear: (prefix?: string) => {
      setIssues((current) => outside(current, prefix))
    },
  }
}

function invalidFields(form: HTMLElement | null) {
  const issues: FieldIssue[] = []
  for (const input of form?.querySelectorAll<HTMLInputElement>('input, textarea, select') ?? []) {
    if (
      (!form?.hasAttribute('data-save-scope') || input.closest('[data-save-scope]') === form) &&
      input.willValidate &&
      !input.validity.valid
    ) {
      const path = input.closest<HTMLElement>('[data-field]')?.dataset.field?.split('.') ?? []
      const key = path.at(-1) ?? ''
      const outside = input.validity.rangeOverflow || input.validity.rangeUnderflow
      const message =
        outside && key.includes('longitude')
          ? messages.validation.longitude
          : outside && key.includes('latitude')
            ? messages.validation.latitude
            : input.validity.valueMissing
              ? labels.required
              : input.validationMessage
      issues.push({ path, message })
    }
  }
  return issues
}

export function SectionSave({
  children,
  title,
  embedded = false,
  autosave,
  signature,
  busy,
  pending,
  blocked,
  isLocked,
  failure,
  save,
  report,
  conflicts,
}: {
  children: ReactNode
  embedded?: boolean
  title: string
  autosave: boolean
  signature: string
  busy: boolean
  pending: boolean
  isLocked: () => boolean
  blocked: boolean
  failure?: string
  save: (explicit: boolean) => Promise<void>
  report: (issues: FieldIssue[]) => void
  conflicts?: ReactNode
}) {
  const form = useRef<HTMLElement>(null)
  const [invalid, setInvalid] = useState<string>()
  async function attempt(explicit: boolean) {
    if (busy || blocked || isLocked()) {
      return false as const
    }
    const issues = invalidFields(form.current)
    setInvalid(issues.length > 0 ? signature : undefined)
    report(issues)
    if (issues.length > 0) {
      if (explicit) {
        revealIssues(issues, form.current?.closest('[data-admin-section]')?.id)
      }
      return
    }
    if (signature) {
      await save(explicit)
    }
  }
  const controls = (
    <PersistenceControls
      automatic={autosave}
      signature={signature}
      pending={pending}
      blocked={busy || blocked}
      invalid={invalid === signature || failure === labels.invalid}
      reason={blocked ? failure || labels.reviewFirst : undefined}
      failure={blocked || failure === labels.invalid ? undefined : failure}
      action={labels.saveSection.replace('{section}', title.toLowerCase())}
      submit={!embedded}
      onSave={attempt}
    />
  )
  if (embedded) {
    return (
      <Stack
        data-save-scope
        role="group"
        aria-label={title}
        ref={(node) => {
          form.current = node
        }}
        spacing={1}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            event.stopPropagation()
            void attempt(true)
          }
        }}
      >
        {children}
        {conflicts}
        {controls}
      </Stack>
    )
  }
  return (
    <Stack
      data-save-scope
      component="form"
      ref={(node) => {
        form.current = node
      }}
      spacing={2}
      noValidate
      onKeyDown={saveFormShortcut}
      onSubmit={(event) => {
        event.preventDefault()
        void attempt(true)
      }}
    >
      {children}
      {conflicts}
      {controls}
    </Stack>
  )
}
