import 'server-only'

import { readFile } from 'node:fs/promises'
import path from 'node:path'

import styles from './HomeContent.module.scss'

const layers = [
  'wide-hills',
  'narrow-hills',
  'west',
  'east',
  'wide-foreground',
  'narrow-foreground',
]

export async function TrailFooter() {
  const artwork = await Promise.all(
    layers.map((name) =>
      readFile(path.join(process.cwd(), 'public', 'trail', name + '.svg'), 'utf8'),
    ),
  )

  return (
    <div className={styles.trailFooter} data-trail-footer="" aria-hidden="true">
      {layers.map((layer, index) => (
        <div
          key={layer}
          data-footer-layer={layer}
          dangerouslySetInnerHTML={{ __html: artwork[index] }}
        />
      ))}
    </div>
  )
}
