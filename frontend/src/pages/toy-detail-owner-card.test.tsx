import { screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ToyDetail } from '../features/toy-catalog/toy-catalog-api'
import { httpClient } from '../services/http-client'
import { renderWithProviders } from '../test/render'
import { OwnerCard } from './toy-detail-page'

vi.mock('../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

const renderCard = (owner: Partial<ToyDetail['owner']>) =>
  renderWithProviders(
    <MemoryRouter>
      <OwnerCard toy={{ id: 't1', owner: { id: 'o1', displayName: 'Mẹ Bảo Anh', ...owner } } as unknown as ToyDetail} />
    </MemoryRouter>,
  )

beforeEach(() => {
  localStorage.clear()
  vi.mocked(httpClient.get).mockResolvedValue({ data: { success: true, data: null } } as never)
})

// DEF-UT-12, R03 III.2.2.1 (4)
describe('OwnerCard figures', () => {
  it('shows the photo, the rating and the response time', () => {
    const { container } = renderCard({ avatar: 'https://x/a.jpg', rating: { average: 4.5, count: 12 }, responseMinutes: 45 })
    expect(container.querySelector('img.owner-card__avatar')).toHaveAttribute('src', 'https://x/a.jpg')
    expect(screen.getByText('4,5')).toBeInTheDocument()
    expect(screen.getByText('Thường trả lời trong 45 phút')).toBeInTheDocument()
  })

  it.each([
    [59, '59 phút'],
    [60, '1 giờ'],
    [1400, '23 giờ'],
    [1430, '1 ngày'],
    [4320, '3 ngày'],
  ])('%i minutes reads %s', (responseMinutes, text) => {
    renderCard({ responseMinutes })
    expect(screen.getByText(`Thường trả lời trong ${text}`)).toBeInTheDocument()
  })

  it('falls back to initials and hides unknown figures', () => {
    renderCard({ responseMinutes: null, rating: { average: null, count: 0 } })
    expect(screen.getByText('BA')).toBeInTheDocument()
    expect(screen.getByText('Chưa có đánh giá')).toBeInTheDocument()
    expect(screen.queryByText(/Thường trả lời/)).not.toBeInTheDocument()
  })
})
