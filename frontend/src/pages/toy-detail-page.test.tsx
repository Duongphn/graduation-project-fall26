import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError, AxiosHeaders } from 'axios'
import type { ReactNode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { profileQuery } from '../features/profile/profile-queries'
import type { ToyDetail } from '../features/toy-catalog/toy-catalog-api'
import { PATHS } from '../routes/paths'
import { httpClient } from '../services/http-client'
import { createTestQueryClient, renderWithProviders } from '../test/render'
import { ToyDetailPage } from './toy-detail-page'

// UC05 – Toy detail page: images, price, availability calendar and owner info, for a rent, a
// resale and a donation listing, plus the not-found / error states and the owner's own view.

vi.mock('../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))
vi.mock('../layouts/site/site-layout', () => ({
  SiteLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
let signedIn = false
vi.mock('../hooks/use-is-signed-in', () => ({ useIsSignedIn: () => signedIn }))

const get = vi.mocked(httpClient.get)

const TOY_ID = '64c000000000000000000001'
const OWNER_ID = '64a000000000000000000001'
const VIEWER_ID = '64a000000000000000000009'

const rentToy: ToyDetail = {
  id: TOY_ID,
  title: 'Xe cẩu điều khiển',
  description: 'Xe cẩu chạy pin, còn đủ phụ kiện và hộp.',
  listingType: 'rent',
  priceOrRate: 45_000,
  depositPrice: 300_000,
  category: { id: '64b000000000000000000001', name: 'Xe & điều khiển', slug: 'xe-dieu-khien' },
  ageRange: { minAge: 3, maxAge: 6 },
  condition: 'Như mới (90–99%)',
  images: [
    { url: 'https://img.test/1.jpg', publicId: 'toys/1' },
    { url: 'https://img.test/2.jpg', publicId: 'toys/2' },
    { url: 'https://img.test/3.jpg', publicId: 'toys/3' },
  ],
  owner: { id: OWNER_ID, displayName: 'Mẹ Bảo Anh' },
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
}

const apiError = (status: number, code: string, message: string) =>
  new AxiosError(message, 'ERR_BAD_REQUEST', undefined, undefined, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { success: false, error: { code, message } },
  })

/** GET /toys/:id answers `detail`; availability, similar toys and reviews answer empty lists */
const answer = (detail: ToyDetail | Error, booked: { startDate: string; endDate: string }[] = []) =>
  get.mockImplementation(async (url) => {
    if (url === `/toys/${TOY_ID}`) {
      if (detail instanceof Error) throw detail
      return { data: detail }
    }
    if (url === `/toys/${TOY_ID}/availability`) return { data: { periods: booked } }
    if (url === '/toys') return { data: { items: [], total: 0, page: 1, limit: 8, suggestions: [] } }
    if (String(url).endsWith('/reviews')) {
      return { data: { success: true, data: { items: [], page: 1, limit: 5, total: 0 } } }
    }
    throw new Error(`not mocked: ${String(url)}`)
  })

const renderPage = ({ viewerId }: { viewerId?: string } = {}) => {
  signedIn = Boolean(viewerId)
  const queryClient = createTestQueryClient()
  if (viewerId) queryClient.setQueryData(profileQuery.queryKey, { id: viewerId, verificationStatus: 'verified' } as never)
  const router = createMemoryRouter([{ path: PATHS.toyDetail, element: <ToyDetailPage /> }], {
    initialEntries: [`/toys/${TOY_ID}`],
  })
  renderWithProviders(<RouterProvider router={router} />, queryClient)
  return { router, user: userEvent.setup() }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T03:00:00Z'))
  get.mockReset()
  signedIn = false
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => vi.useRealTimers())

describe('UC05 toy detail – rent listing', () => {
  it('shows a loading state while the toy is fetched', () => {
    get.mockReturnValue(new Promise(() => undefined))
    renderPage()
    expect(screen.getByLabelText('Đang tải món đồ chơi')).toHaveAttribute('aria-busy', 'true')
  })

  it('shows the title, breadcrumb to its category and the page title', async () => {
    answer(rentToy)
    renderPage()

    expect(await screen.findByRole('heading', { level: 1, name: 'Xe cẩu điều khiển' })).toBeInTheDocument()
    expect(document.title).toBe('Xe cẩu điều khiển | ToyFlow')
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(within(crumbs).getByRole('link', { name: 'Xe & điều khiển' }).getAttribute('href')).toContain(
      'categoryId=64b000000000000000000001',
    )
    expect(within(crumbs).getByText('Xe cẩu điều khiển')).toHaveAttribute('aria-current', 'page')
  })

  it('shows every photo with numbered alt texts, arrows and thumbnails', async () => {
    answer(rentToy)
    renderPage()

    const gallery = await screen.findByRole('region', { name: 'Ảnh của Xe cẩu điều khiển' })
    const photos = within(gallery).getAllByRole('img')
    expect(photos.map((img) => img.getAttribute('alt'))).toEqual([
      'Xe cẩu điều khiển, ảnh 1 trên 3',
      'Xe cẩu điều khiển, ảnh 2 trên 3',
      'Xe cẩu điều khiển, ảnh 3 trên 3',
    ])
    expect(photos[0]).toHaveAttribute('src', 'https://img.test/1.jpg')
    // On the first photo the "previous" arrow is disabled
    expect(screen.getByRole('button', { name: 'Ảnh trước' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Ảnh sau' })).toBeEnabled()
    expect(screen.getAllByRole('button', { name: /^Xem ảnh \d$/ })).toHaveLength(3)
  })

  it('hides the arrows and thumbnails when there is a single photo', async () => {
    answer({ ...rentToy, images: [rentToy.images[0]!] })
    renderPage()

    await screen.findByRole('region', { name: 'Ảnh của Xe cẩu điều khiển' })
    expect(screen.queryByRole('button', { name: 'Ảnh sau' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Xem ảnh/ })).not.toBeInTheDocument()
  })

  it('shows the daily rate and the refundable deposit, and the specs', async () => {
    answer(rentToy)
    renderPage()

    const ticket = (await screen.findByRole('heading', { name: 'Lịch còn trống' })).closest('section')!
    expect(ticket).toHaveTextContent('45.000 ₫/ ngày')
    expect(ticket).toHaveTextContent('Tiền cọc (hoàn lại khi trả đồ)300.000 ₫')

    const specs = screen.getByRole('heading', { name: 'Thông số' }).closest('section')!
    expect(within(specs).getByText('Cho thuê theo ngày')).toBeInTheDocument()
    expect(within(specs).getByText('Xe & điều khiển')).toBeInTheDocument()
    expect(within(specs).getByText('Như mới (90–99%)')).toBeInTheDocument()
    expect(within(specs).getByText('Tiền cọc').nextElementSibling).toHaveTextContent('300.000 ₫')
  })

  it('shows the availability calendar with booked and past days disabled', async () => {
    answer(rentToy, [{ startDate: '2026-11-25', endDate: '2026-11-26' }])
    renderPage({ viewerId: VIEWER_ID })

    expect(await screen.findByText(/Tháng 11/)).toBeInTheDocument()
    const booked = await screen.findAllByRole('button', { name: /: đã có người thuê$/ })
    expect(booked.map((day) => day.textContent)).toEqual(['25', '26'])
    booked.forEach((day) => expect(day).toBeDisabled())
    const past = screen.getAllByRole('button', { name: /: đã qua$/ })
    expect(past[0]).toHaveTextContent('1')
    past.forEach((day) => expect(day).toBeDisabled())
    expect(screen.getByRole('button', { name: 'Tháng trước' })).toBeDisabled()

    const availabilityCall = get.mock.calls.find(([url]) => url === `/toys/${TOY_ID}/availability`)
    expect(availabilityCall?.[1]).toMatchObject({ params: { from: '2026-11-20' } })
  })

  it('shows the owner with initials and a "Nhắn tin" button to other users', async () => {
    answer(rentToy)
    renderPage({ viewerId: VIEWER_ID })

    const owner = await screen.findByRole('region', { name: 'Chủ đồ chơi' })
    expect(within(owner).getByText('Mẹ Bảo Anh')).toBeInTheDocument()
    expect(within(owner).getByText('BA')).toBeInTheDocument()
    expect(within(owner).getByRole('button', { name: 'Nhắn tin' })).toBeInTheDocument()
  })

  it('does not offer "Nhắn tin" to the owner viewing their own listing', async () => {
    answer(rentToy)
    renderPage({ viewerId: OWNER_ID })

    const owner = await screen.findByRole('region', { name: 'Chủ đồ chơi' })
    expect(within(owner).queryByRole('button', { name: 'Nhắn tin' })).not.toBeInTheDocument()
    expect(await screen.findByText('Lịch đặt thuê món đồ của bạn')).toBeInTheDocument()
  })

  it('shows the description, and a reviews tab for a rent listing', async () => {
    answer(rentToy)
    renderPage()

    expect(await screen.findByText('Xe cẩu chạy pin, còn đủ phụ kiện và hộp.')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Mô tả' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: /Đánh giá/ })).toBeInTheDocument()
  })
})

describe('UC05 toy detail – resale and donation listings', () => {
  const sellToy: ToyDetail = { ...rentToy, listingType: 'sell', priceOrRate: 350_000, depositPrice: null }

  it('shows the sale price and a "Mua món này" link, without calendar or deposit', async () => {
    answer(sellToy)
    renderPage({ viewerId: VIEWER_ID })

    const buy = await screen.findByRole('region', { name: 'Mua lại' })
    expect(buy).toHaveTextContent('350.000 ₫')
    expect(within(buy).getByRole('link', { name: /Mua món này/ })).toHaveAttribute('href', `/toys/${TOY_ID}/buy`)
    expect(screen.queryByRole('heading', { name: 'Lịch còn trống' })).not.toBeInTheDocument()
    expect(screen.queryByText('Tiền cọc')).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: /Đánh giá/ })).not.toBeInTheDocument()
    expect(within(screen.getByRole('heading', { name: 'Thông số' }).closest('section')!).getByText('Bán lại')).toBeInTheDocument()
  })

  it('does not let the seller buy their own listing', async () => {
    // services/token-storage.ts keeps the signed-in user under this key
    localStorage.setItem('toyflow-user', JSON.stringify({ id: OWNER_ID, fullName: 'Mẹ Bảo Anh' }))
    answer(sellToy)
    renderPage({ viewerId: OWNER_ID })

    const buy = await screen.findByRole('region', { name: 'Mua lại' })
    expect(within(buy).getByRole('button', { name: /Mua món này/ })).toBeDisabled()
    expect(within(buy).queryByRole('link', { name: /Mua món này/ })).not.toBeInTheDocument()
    expect(buy).toHaveTextContent('Đây là tin của bạn.')
  })

  it('shows a donation as free with the request form instead of a price', async () => {
    answer({ ...rentToy, listingType: 'donate', priceOrRate: 0, depositPrice: null })
    renderPage({ viewerId: VIEWER_ID })

    expect(await screen.findByRole('heading', { name: 'Xin nhận đồ chơi này' })).toBeInTheDocument()
    expect(within(screen.getByRole('heading', { name: 'Thông số' }).closest('section')!).getByText('Tặng miễn phí')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Mua lại' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Lịch còn trống' })).not.toBeInTheDocument()
  })
})

describe('UC05 toy detail – errors', () => {
  it('says the toy is no longer on ToyFlow when the server answers NOT_FOUND', async () => {
    answer(apiError(404, 'NOT_FOUND', 'Listing not found'))
    renderPage()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Món đồ chơi này không còn trên ToyFlow.')
    expect(within(alert).getByRole('link', { name: 'Xem các món khác' })).toHaveAttribute('href', PATHS.toys)
    expect(document.title).toBe('Đồ chơi | ToyFlow')
  })

  it('treats an invalid id as not found too', async () => {
    answer(apiError(400, 'INVALID_TOY_ID', 'Invalid toy id'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('Món đồ chơi này không còn trên ToyFlow.')
  })

  it('offers a retry for any other error and loads the toy on retry', async () => {
    answer(apiError(500, 'INTERNAL_SERVER_ERROR', 'Đã có lỗi xảy ra.'))
    const { user } = renderPage()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Chưa tải được món đồ chơi.')
    answer(rentToy)
    await user.click(within(alert).getByRole('button', { name: 'Thử lại' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Xe cẩu điều khiển' })).toBeInTheDocument()
  })
})
