import { Container } from './Container/Container'
import { PageHeader } from './PageHeader'
import { Markdown } from './Markdown/Markdown'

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
      <Container>
        <div className="max-w-reading py-public-section-mobile tablet:py-section-block">
          <Markdown>{content.body_markdown}</Markdown>
        </div>
      </Container>
    </article>
  )
}
