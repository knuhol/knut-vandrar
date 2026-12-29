import { Container } from '../Container/Container'
import { PageHeader } from '../PageHeader/PageHeader'
import { Markdown } from '../Markdown/Markdown'
import styles from './StaticPage.module.scss'

import type { StandardPageContent } from '@/api/pages'

export function StaticPage({ content }: { content: StandardPageContent }) {
  return (
    <article>
      <PageHeader
        entrance
        eyebrow={content.eyebrow}
        title={content.title}
        introduction={content.introduction}
      />
      <div className={styles.body}>
        <Container>
          <div className={styles.article}>
            <Markdown>{content.body_markdown}</Markdown>
          </div>
        </Container>
      </div>
    </article>
  )
}
