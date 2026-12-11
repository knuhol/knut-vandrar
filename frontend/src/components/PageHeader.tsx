import { Container } from './Container/Container'
import { Heading } from './Heading/Heading'
import type { UIComponentProps } from './uiComponentProps'
import { CollageArtwork } from '@/components/CollageHero/CollageArtwork'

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
    <header className="relative isolate bg-cream border-b border-beige" data-header-backdrop>
      <CollageArtwork tone="light" beneathHeader />
      <Container>
        <div
          className={`py-public-section-mobile tablet:py-section-block ${entrance ? 'content-enter' : ''}`}
        >
          <Heading tone="brand" eyebrow={eyebrow}>
            {title}
          </Heading>
          <p className="page-lead text-forest">{introduction}</p>
        </div>
      </Container>
    </header>
  )
}
