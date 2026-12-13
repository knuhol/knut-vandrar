import { headers } from 'next/headers'
import { notFound } from 'next/navigation'

import styles from './Preview.module.scss'

import { Button } from '@/components/Button/Button'
import { Heading } from '@/components/Heading/Heading'
import { Logo } from '@/components/Logo/Logo'
import { messages } from '@/i18n/messages'
import { serverConfig } from '@/config/server'
import { previewConfig, previewDestination, previewHost } from '@/preview/config'

export default async function PreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; error?: string | string[] }>
}) {
  const localPreview = serverConfig.deploymentEnvironment === 'local'
  if (!localPreview && !previewHost((await headers()).get('host'))) {
    notFound()
  }
  const t = messages.en.Site.previewAccess
  const query = await searchParams

  let error
  if ((!localPreview && !previewConfig.passwordHash) || query.error === 'unavailable') {
    error = t.unavailable
  } else if (query.error === 'limited') {
    error = t.limited
  } else if (query.error) {
    error = t.invalid
  }

  return (
    <main className={styles.page}>
      <div aria-hidden="true" className={styles.landscape} />
      <section className={`content-enter ${styles.panel}`} aria-labelledby="preview-title">
        <div className={styles.brand}>
          <Logo size="compact" />
        </div>
        <Heading variant="section" id="preview-title" tone="brand" eyebrow={t.eyebrow}>
          {t.title}
        </Heading>
        <p className={styles.description}>{t.description}</p>
        <form
          action="/api/preview/login"
          method="post"
          className={styles.form}
          inert={localPreview}
        >
          <input
            type="hidden"
            name="next"
            value={previewDestination(typeof query.next === 'string' ? query.next : null)}
          />
          <div>
            <label htmlFor="preview-password" className={styles.label}>
              {t.password}
            </label>
            <input
              id="preview-password"
              name="password"
              type="password"
              autoComplete="current-password"
              maxLength={256}
              required
              className={styles.password}
              aria-describedby={error ? 'preview-error' : undefined}
            />
          </div>
          {error && (
            <p id="preview-error" role="alert" className={styles.error}>
              {error}
            </p>
          )}
          <div>
            <Button type="submit" disabled={!localPreview && !previewConfig.passwordHash}>
              {t.submit}
            </Button>
          </div>
        </form>
      </section>
    </main>
  )
}
