import { render, screen } from '@testing-library/react'

import headingStyles from '@/components/Heading/Heading.module.scss'
import { Heading } from '@/components/Heading/Heading'

describe('Heading', () => {
  test('preserves semantic level when its visual size changes', () => {
    render(
      <Heading as="h2" variant="page" id="ratings">
        My ratings
      </Heading>,
    )

    const heading = screen.getByRole('heading', { level: 2, name: 'My ratings' })
    expect(heading).toHaveAttribute('id', 'ratings')
    expect(heading).toHaveClass(headingStyles.page)
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument()
  })

  test('uses its own styles even when JavaScript callers spread visual props', () => {
    // @ts-expect-error Visual overrides are also rejected by the public TypeScript contract.
    render(<Heading {...{ className: 'external', style: { color: 'red' } }}>Trail</Heading>)
    const heading = screen.getByRole('heading', { name: 'Trail', level: 1 })
    expect(heading).not.toHaveClass('external')
    expect(heading).not.toHaveAttribute('style')
  })
})
