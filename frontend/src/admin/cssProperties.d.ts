import 'react'

declare module 'react' {
  interface CSSProperties {
    [property: `--admin-${string}`]: string | number | undefined
  }
}
