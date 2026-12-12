import { Box } from '@mui/material'
import Image from 'next/image'
import styles from './ImagePreview.module.scss'

export function ImagePreview({
  src,
  alt,
  width,
  height,
  onError,
  fitPanel = false,
}: {
  src: string
  alt: string
  width: number
  height: number
  onError?: () => void
  fitPanel?: boolean
}) {
  return (
    <Box className={styles.preview} data-fit-panel={fitPanel || undefined}>
      <Image src={src} alt={alt} width={width} height={height} unoptimized onError={onError} />
    </Box>
  )
}
