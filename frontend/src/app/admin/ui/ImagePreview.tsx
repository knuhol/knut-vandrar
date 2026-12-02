import { Box } from '@mui/material'
import Image from 'next/image'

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
    <Box
      sx={{
        width: '100%',
        maxWidth: fitPanel ? undefined : 320,
        '& img': {
          display: 'block',
          width: fitPanel ? '100%' : 'auto',
          height: 'auto',
          maxWidth: '100%',
          maxHeight: fitPanel ? 360 : 192,
          objectFit: 'contain',
        },
      }}
    >
      <Image src={src} alt={alt} width={width} height={height} unoptimized onError={onError} />
    </Box>
  )
}
