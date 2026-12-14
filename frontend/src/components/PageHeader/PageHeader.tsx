import { Container } from '../Container/Container'
import { Heading } from '../Heading/Heading'
import type { UIComponentProps } from '../uiComponentProps'
import styles from './PageHeader.module.scss'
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
    <header className={styles.header} data-header-backdrop>
      <CollageArtwork tone="light" beneathHeader />
      <Container>
        <div className={`${styles.content} ${entrance ? 'content-enter' : ''}`}>
          <Heading tone="brand" eyebrow={eyebrow}>
            {title}
          </Heading>
          <p className={styles.lead}>{introduction}</p>
        </div>
      </Container>
    </header>
  )
}
