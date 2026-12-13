import type { Json } from './resources'
import { routeFileSizeError } from './uploads'

export async function encodeRouteFile(file: File): Promise<Record<string, Json>> {
  const sizeError = routeFileSizeError(file)
  if (sizeError) {
    throw new Error(sizeError)
  }
  const content = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener(
      'load',
      () => {
        if (typeof reader.result !== 'string') {
          reject(new Error('The selected file could not be read.'))
          return
        }
        resolve(reader.result.slice(reader.result.indexOf(',') + 1))
      },
      { once: true },
    )
    reader.addEventListener(
      'error',
      () => {
        reject(reader.error ?? new Error('The selected file could not be read.'))
      },
      { once: true },
    )
    reader.readAsDataURL(file)
  })

  return { filename: file.name, content }
}
