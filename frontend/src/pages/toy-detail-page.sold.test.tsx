import { screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ThemeProvider } from '../contexts/theme-provider'
import type { ToyDetail } from '../features/toy-catalog/toy-catalog-api'
import { httpClient } from '../services/http-client'
import { createTestQueryClient, renderWithProviders } from '../test/render'
import { ToyDetailPage } from './toy-detail-page'

vi.mock('../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

const get = vi.mocked(httpClient.get)

const toy = (overrides: Partial<ToyDetail> = {}): ToyDetail => ({
  id: '6b157aee4bdd1e12c60bde23',
  title: 'Xe cứu thương mini',
  description: 'Còn tốt, đầy đủ phụ kiện.',
  images: [{ url: 'https://res.cloudinary.com/x/image/upload/v1/toyflow/toys/a.png', publicId: 'toyflow/toys/a' }],
  listingType: 'sell',
  priceOrRate: 300_000,
  depositPrice: null,
  category: { id: '64b000000000000000000099', name: 'Xe & phương tiện', slug: 'xe' },
  ageRange: { minAge: 3, maxAge: 6 },
  rating: { average: null, count: 0 },
  condition: 'Tốt (70–89%)',
  location: null,
  owner: { id: 'owner-1', displayName: 'Chủ Đồ Chơi 01' },
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
})

const renderPage = (detail: ToyDetail) => {
  get.mockImplementation(async (url: string) => {
    if (url === `/toys/${detail.id}`) return { data: detail } as never
    if (url.startsWith('/toys')) return { data: { items: [], total: 0, page: 1, limit: 8, suggestions: [] } } as never
    return { data: { success: true, data: [] } } as never
  })
  renderWithProviders(
    <ThemeProvider>
      <MemoryRouter initialEntries={[`/toys/${detail.id}`]}>
        <Routes>
          <Route path="/toys/:toyId" element={<ToyDetailPage />} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
    createTestQueryClient(),
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
})

describe('Trang chi tiết món đã bán (DEF-ST-87)', () => {
  it('món đã bán: hiện "Đã bán", không có nút mua, không báo "không còn trên ToyFlow"', async () => {
    renderPage(toy({ sold: true }))

    expect(await screen.findByRole('heading', { name: 'Xe cứu thương mini' })).toBeInTheDocument()
    const soldCard = screen.getByRole('region', { name: 'Đã bán' })
    expect(within(soldCard).getByText('300.000 ₫')).toBeInTheDocument()
    expect(within(soldCard).getByText(/đã được bán qua ToyFlow/)).toBeInTheDocument()
    expect(within(soldCard).getByRole('link', { name: 'Xem đồ chơi bán lại khác' })).toHaveAttribute(
      'href',
      expect.stringContaining('type=sell'),
    )
    expect(screen.getAllByText('Đã bán').length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByRole('link', { name: /Mua món này/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Mua món này/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/không còn trên ToyFlow/)).not.toBeInTheDocument()
  })

  it('món đang bán: vẫn có nút "Mua món này", không có nhãn "Đã bán"', async () => {
    renderPage(toy({ sold: false }))

    expect(await screen.findByRole('link', { name: /Mua món này/ })).toBeInTheDocument()
    expect(screen.queryByText('Đã bán')).not.toBeInTheDocument()
  })

  it('server cũ không gửi trường sold: coi như đang bán', async () => {
    renderPage(toy())

    expect(await screen.findByRole('link', { name: /Mua món này/ })).toBeInTheDocument()
  })
})
