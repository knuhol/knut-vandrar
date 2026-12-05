const numberFormat = new Intl.NumberFormat('en')
const pluralRules = new Intl.PluralRules('en')

export function pluralCount(count: number, labels: { one: string; other: string }) {
  const pattern = pluralRules.select(count) === 'one' ? labels.one : labels.other
  return pattern.replace('{count}', numberFormat.format(count))
}
