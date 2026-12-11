import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { render, screen } from '@testing-library/react'

import { MenuItem } from '@/components/MenuItem/MenuItem'
import styles from '@/components/MenuItem/MenuItem.module.scss'

test('keeps its own styles when a JavaScript caller spreads props onto the slotted item', () => {
  const visual = { className: 'external', style: { color: 'red' } }
  render(
    <DropdownMenu.Root open modal={false}>
      <DropdownMenu.Content>
        {/* @ts-expect-error Visual overrides are also rejected by the TypeScript contract. */}
        <MenuItem asChild active level={2} {...visual}>
          <a href="/hikes">Hikes</a>
        </MenuItem>
      </DropdownMenu.Content>
    </DropdownMenu.Root>,
  )

  const item = screen.getByRole('menuitem', { name: 'Hikes' })
  expect(item).toHaveClass(styles.item)
  expect(item).not.toHaveClass('external')
  expect(item).not.toHaveAttribute('style')
  expect(item).toHaveAttribute('href', '/hikes')
  expect(item).toHaveAttribute('data-active', 'true')
  expect(item).toHaveAttribute('data-level', '2')
})
