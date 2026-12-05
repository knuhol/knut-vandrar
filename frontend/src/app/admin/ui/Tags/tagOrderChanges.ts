export function changedOrderIds(
  saved: readonly { id: string }[],
  current: readonly { id: string }[],
) {
  return new Set(current.filter(({ id }, index) => id !== saved[index]?.id).map(({ id }) => id))
}
