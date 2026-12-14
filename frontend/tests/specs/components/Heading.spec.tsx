import { render, screen } from '@testing-library/react'

import { Heading } from '@/components/Heading/Heading'

test('uses its own styles even when JavaScript callers spread visual props', () => {
  // @ts-expect-error Visual overrides are also rejected by the public TypeScript contract.
  render(<Heading {...{ className: 'external', style: { color: 'red' } }}>Trail</Heading>)
  const heading = screen.getByRole('heading', { name: 'Trail', level: 1 })
  expect(heading).not.toHaveClass('external')
  expect(heading).not.toHaveAttribute('style')
})
