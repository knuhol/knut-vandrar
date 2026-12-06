import { render, screen } from '@testing-library/react'

import { Signature } from '@/components/Signature/Signature'

test.each([
  ['firstName', '12 10 443 241', 1],
  ['surname', '31 10 675 337', 5],
  ['fullName', '11 9 744 243', 6],
] as const)(
  'renders the approved %s vector with its fitted viewport',
  (variant, viewBox, pathCount) => {
    render(<Signature variant={variant} label="A signature" />)

    const signature = screen.getByRole('img', { name: 'A signature' })
    expect(signature).toHaveAttribute('viewBox', viewBox)
    expect(signature.querySelectorAll('path')).toHaveLength(pathCount)
  },
)

test('places the surname in its approved viewport and applies each ink independently', () => {
  const { container, rerender } = render(<Signature variant="fullName" />)
  const signature = container.querySelector('svg')
  if (!signature) {
    throw new Error('Missing signature SVG')
  }
  const firstName = signature.querySelector(':scope > path')
  const surname = signature.querySelector('g')

  expect(screen.queryByRole('img')).not.toBeInTheDocument()
  expect(signature).toHaveAttribute('aria-hidden', 'true')
  expect(signature.querySelector('svg')).toHaveAttribute(
    'viewBox',
    '-386.32352941176464 -8.088235294117647 1094.1176470588234 357.35294117647055',
  )
  expect(firstName).toHaveAttribute('fill', 'currentColor')
  expect(surname).toHaveAttribute('fill', 'currentColor')

  rerender(<Signature variant="fullName" firstNameColor="#222222" />)
  expect(firstName).toHaveAttribute('fill', '#222222')
  expect(surname).toHaveAttribute('fill', 'currentColor')

  rerender(<Signature variant="fullName" surnameColor="#2f4f3e" />)
  expect(firstName).toHaveAttribute('fill', 'currentColor')
  expect(surname).toHaveAttribute('fill', '#2f4f3e')
})
