import { useRef, useState, type ReactNode } from 'react'
import { Stack } from '@mui/material'
import { PanelStack } from './EditorPanels'
import { PersistenceControls } from './PersistenceControls'
import { ApiError } from '@/admin/client'
import { saveFormShortcut } from '@/admin/shortcuts'
import messages from '@/admin/messages/en.json'

const labels = messages.persistence
export interface FieldIssue {
  path: string[]
  message: string
}

export function focusEditorIssue(target: HTMLElement) {
  const control = target.querySelector<HTMLElement>(
    'input:not([type=hidden]):not([aria-hidden=true]):not(:disabled), textarea:not(:disabled), select:not(:disabled), [role=combobox]:not([aria-disabled=true]), button:not(:disabled)',
  )
  control?.focus({ preventScroll: true })
  const destination = control ?? target
  if (typeof destination.scrollIntoView === 'function') {
    destination.scrollIntoView({ block: 'center' })
  }
}

export function revealIssues(issues: FieldIssue[], section?: string | HTMLElement) {
  const panel = typeof section === 'string' ? document.getElementById(section) : section
  const fields = [...(panel ?? document).querySelectorAll<HTMLElement>('[data-field]')].filter(
    (field) => !field.closest('[hidden]'),
  )
  const paths = issues.map((issue) => issue.path.join('.'))
  // DOM order is the KV-41 section and field order, independent of server error order.
  const target =
    fields.find((field) => paths.includes(field.dataset.field ?? '')) ??
    fields.find((field) =>
      paths.some((path) => path.startsWith((field.dataset.field ?? '') + '.')),
    ) ??
    panel
  if (target && !target.closest('[data-admin-section]')) {
    focusEditorIssue(target)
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
    invalid: Object.keys(issues).length > 0,
    validateInput(target: EventTarget) {
      const issue = fieldIssue(target)
      if (issue?.path.length) {
        assign(issue.message ? [issue] : [], false, issue.path.join('.'))
      }
    },
    assign,
    validate,
    field,
    report,
    clear: (prefix?: string) => {
      setIssues((current) => outside(current, prefix))
    },
  }
}

function fieldIssue(target: EventTarget | null) {
  if (
    !(
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement
    ) ||
    !target.willValidate
  ) {
    return
  }
  const field = target.closest<HTMLElement>('[data-field]')?.dataset.field ?? ''
  const key = field.split('.').at(-1) ?? ''
  const validity = target.validity
  const outside = validity.rangeOverflow || validity.rangeUnderflow
  const message = validity.valid
    ? ''
    : outside && key.includes('longitude')
      ? messages.validation.longitude
      : outside && key.includes('latitude')
        ? messages.validation.latitude
        : validity.valueMissing
          ? labels.required
          : target.validationMessage
  return { path: field ? field.split('.') : [], message }
}

export function invalidFields(form: HTMLElement | null) {
  const issues: FieldIssue[] = []
  for (const input of form?.querySelectorAll('input, textarea, select') ?? []) {
    if (form?.hasAttribute('data-save-scope') && input.closest('[data-save-scope]') !== form) {
      continue
    }
    const issue = fieldIssue(input)
    if (issue?.message) {
      issues.push(issue)
    }
  }
  return issues
}

export function SectionSave({
  children,
  title,
  embedded = false,
  waiting,
  reportedIssues,
  autosave,
  signature,
  busy,
  pending,
  blocked,
  isLocked,
  failure,
  contextualFailure = false,
  save,
  report,
  conflicts,
  supportingControls,
}: {
  children: ReactNode
  embedded?: boolean
  waiting?: string
  reportedIssues?: FieldIssue[]
  title: string
  autosave: boolean
  signature: string
  busy: boolean
  pending: boolean
  isLocked: () => boolean
  blocked: boolean
  failure?: string
  contextualFailure?: boolean
  save: (explicit: boolean) => Promise<void>
  report: (issues: FieldIssue[]) => void
  conflicts?: ReactNode
  supportingControls?: ReactNode
}) {
  const form = useRef<HTMLElement>(null)
  const [invalid, setInvalid] = useState<string>()
  async function attempt(explicit: boolean) {
    if (busy || blocked || isLocked()) {
      return false as const
    }
    const issues = invalidFields(form.current)
    setInvalid(issues.length > 0 ? signature : undefined)
    if (issues.length > 0 || !signature) {
      report(issues)
    }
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
      persisted={!waiting}
      waiting={waiting}
      signature={signature}
      pending={pending}
      blocked={busy || blocked}
      invalid={
        (reportedIssues ? reportedIssues.length > 0 : invalid === signature) ||
        failure === labels.invalid
      }
      reason={blocked ? failure || labels.reviewFirst : undefined}
      failed={contextualFailure}
      failure={blocked || failure === labels.invalid || contextualFailure ? undefined : failure}
      action={labels.saveSection.replace('{section}', title.toLowerCase())}
      submit={!embedded}
      onSave={attempt}
    />
  )
  if (embedded) {
    return (
      <Stack
        data-save-scope
        data-admin-save-pending={pending || undefined}
        role="group"
        aria-label={title}
        ref={(node) => {
          form.current = node
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            event.stopPropagation()
            void attempt(true)
          }
        }}
      >
        <Stack spacing={1}>
          {children}
          {conflicts}
        </Stack>
        {controls}
      </Stack>
    )
  }
  return (
    <Stack
      data-save-scope
      data-admin-save-pending={pending || undefined}
      component="form"
      ref={(node) => {
        form.current = node
      }}
      noValidate
      onBlurCapture={
        waiting
          ? (event) => {
              const issue = fieldIssue(event.target)
              if (issue?.path.length && reportedIssues) {
                const otherIssues = reportedIssues.filter(
                  (item) => item.path.join('.') !== issue.path.join('.'),
                )
                report(issue.message ? [...otherIssues, issue] : otherIssues)
              }
            }
          : undefined
      }
      onKeyDown={(event) => {
        if (
          event.target instanceof Element &&
          event.target.closest('[data-save-scope]') === event.currentTarget
        ) {
          saveFormShortcut(event)
        }
      }}
      onSubmit={(event) => {
        event.preventDefault()
        void attempt(true)
      }}
    >
      {supportingControls ? (
        <PanelStack>
          {children}
          {conflicts}
          <div data-save-scope>{supportingControls}</div>
        </PanelStack>
      ) : (
        <Stack spacing={2}>
          {children}
          {conflicts}
        </Stack>
      )}
      {controls}
    </Stack>
  )
}
