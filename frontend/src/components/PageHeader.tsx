import { Container } from './Container'
import { Heading } from './Heading'
import type { UIComponentProps } from './uiComponentProps'

export function PageHeader({
  eyebrow,
  title,
  introduction,
  entrance = false,
}: UIComponentProps<{
  eyebrow: string
  title: string
  introduction: string
  entrance?: boolean
}>) {
  return (
    <header
      className="photo-collage-backdrop border-b border-beige [--photo-collage-size:max(100%,var(--container-page))_auto]"
      data-header-backdrop
    >
      <Container>
        <div className={`py-section-block ${entrance ? 'content-enter' : ''}`}>
          <Heading tone="brand" eyebrow={eyebrow}>
            {title}
          </Heading>
          <p className="page-lead text-forest">{introduction}</p>
        </div>
      </Container>
    </header>
  )
}
