import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { PATHS } from '../routes/paths'
import { httpClient } from '../services/http-client'
import { renderWithProviders } from '../test/render'
import { FavoritesPage } from './favorites-page'

// No network: the axios instance is replaced; each test decides what the server answers.
vi.mock('../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

// The account sidebar (menu, sign-out, theme) is not part of this page.
vi.mock('../layouts/account/account-layout', () => ({
  AccountLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

const get = vi.mocked(httpClient.get)
const put = vi.mocked(httpClient.put)
const del = vi.mocked(httpClient.delete)

const toy = (id: string, title: string) => ({
  id,
  categoryId: 'c1',
  title,
  condition: 'like_new',
  listingType: 'rent',
  priceOrRate: 50_000,
  depositPrice: 200_000,
  ageRange: { minAge: 3, maxAge: 6 },
  images: [],
  createdAt: '2026-11-20T00:00:00.000Z',
})

let saved: ReturnType<typeof toy>[]
let hiddenCount: number

const ok = (data: unknown) => Promise.resolve({ data: { success: true, data } })

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  localStorage.setItem('toyflow-access-token', 'access')
  localStorage.setItem('toyflow-refresh-token', 'refresh')
  saved = [toy('t1', 'Xe cứu hỏa'), toy('t2', 'Bộ xếp hình')]
  hiddenCount = 0
  get.mockImplementation((url: string) => {
    if (url === '/favorites') return ok({ items: saved, hiddenCount })
    if (url === '/favorites/ids') return ok(saved.map((item) => item.id))
    // GET /categories trả mảng trần, không bọc { success, data }
    return Promise.resolve({ data: [] })
  })
  del.mockImplementation((url: string) => {
    saved = saved.filter((item) => `/favorites/${item.id}` !== url)
    return Promise.resolve({ data: { success: true } })
  })
  put.mockResolvedValue({ data: { success: true } })
})

const renderPage = () => {
  const router = createMemoryRouter([{ path: PATHS.favorites, element: <FavoritesPage /> }], {
    initialEntries: [PATHS.favorites],
  })
  renderWithProviders(<RouterProvider router={router} />)
  return userEvent.setup()
}

describe('Trang Danh sách yêu thích', () => {
  it('hiện các món đã lưu với ♡ đã bật, bỏ ♡ thì món rời danh sách', async () => {
    const user = renderPage()

    expect(await screen.findByText('Xe cứu hỏa')).toBeInTheDocument()
    expect(screen.getByText('2 món')).toBeInTheDocument()
    const unsave = await screen.findByRole('button', { name: 'Bỏ "Xe cứu hỏa" khỏi yêu thích' })
    expect(unsave).toHaveAttribute('aria-pressed', 'true')

    await user.click(unsave)

    expect(del).toHaveBeenCalledWith('/favorites/t1')
    await waitFor(() => expect(screen.queryByText('Xe cứu hỏa')).not.toBeInTheDocument())
    expect(screen.getByText('Bộ xếp hình')).toBeInTheDocument()
  })

  it('báo số món đã ẩn và mời đi tìm đồ chơi khi danh sách trống', async () => {
    saved = []
    hiddenCount = 2
    renderPage()

    expect(await screen.findByText('Chưa có món nào trong danh sách')).toBeInTheDocument()
    expect(screen.getByText(/2 món bạn đã lưu không còn hiển thị/)).toBeInTheDocument()
    const empty = screen.getByText('Chưa có món nào trong danh sách').parentElement!
    expect(within(empty).getByRole('link', { name: /Tìm đồ chơi/ })).toHaveAttribute('href', PATHS.browseToys)
  })

  it('chuyển các món đã lưu ở trình duyệt (bản cũ) lên tài khoản rồi xoá bản cũ', async () => {
    localStorage.setItem('toyflow-favorites', JSON.stringify(['old1']))
    renderPage()

    await waitFor(() => expect(put).toHaveBeenCalledWith('/favorites/old1', undefined))
    await waitFor(() => expect(localStorage.getItem('toyflow-favorites')).toBeNull())
  })
})
