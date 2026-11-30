import { Flag } from './Flag/Flag'

export function PublicFlag({ country }: { country: string }) {
  return (
    <span className="inline-block size-4 shrink-0">
      <Flag country={country} />
    </span>
  )
}
