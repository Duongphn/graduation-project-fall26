import { screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'
import { renderWithProviders } from '../../../test/render'
import type { PublicToy } from '../home-api'
import { ToyCard } from './toy-card'

const toy = {
  id: 't1', categoryId: 'c1', title: 'Xe cẩu', condition: 'Tốt', listingType: 'rent', priceOrRate: 20_000,
  ageRange: { minAge: 3, maxAge: 6 }, images: [], createdAt: '2026-11-01T00:00:00.000Z',
} as unknown as PublicToy

// DEF-ST-108
it.each([
  ['pending', 'Đang có yêu cầu thuê'],
  ['rented', 'Đang được thuê'],
  [undefined, null],
] as const)('home card, rentalState %s -> %s', (rentalState, label) => {
  renderWithProviders(
    <MemoryRouter>
      <ToyCard toy={{ ...toy, rentalState }} />
    </MemoryRouter>,
  )
  if (label) expect(screen.getByText(label)).toBeInTheDocument()
  else expect(screen.queryByText(/Đang (có yêu cầu|được) thuê/)).not.toBeInTheDocument()
})
